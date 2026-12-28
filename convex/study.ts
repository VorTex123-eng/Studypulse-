import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guestAuthArgs, publicUser, requireMembership, requireUser } from "./lib/auth";
import { sha256Hex } from "./lib/sha256";
import { boundedInt, boundedNumber, cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { diagnosticQuestionValidator, diagnosticReportValidator, planValidator } from "./schema";
import { addActivity, circleByCode, notifyCircleMembers } from "./circles";

const EMPTY_SHA256 = sha256Hex("");

function requireInt(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConvexError(`${label} must be a whole number between ${min} and ${max}`);
  }
  return value;
}

function wordCountOf(text: string): number {
  const clean = text.trim();
  return clean ? clean.split(/\s+/).length : 0;
}

// Material metadata must agree with the material itself. When the
// full text is sent, its SHA-256, character count and word count are
// verified against the claimed values. Text longer than the sync cap
// arrives truncated to 60,000 characters with the full counts and
// full-text hash, which cannot be re-hashed from the prefix, so only
// the truncation shape is checked there.
function validateMaterial(material: any) {
  const contentHash = cleanText(material.contentHash, 128, "Material hash", true).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(contentHash)) throw new ConvexError("Material hash is invalid");
  const wordCount = requireInt(material.wordCount, 0, 200_000, "Material words");
  const charCount = requireInt(material.charCount, 0, 2_000_000, "Material characters");
  const text = material.text !== undefined ? cleanLongText(material.text, 60_000, "Material") : undefined;
  if (material.source === "none" || charCount === 0) {
    if (material.source !== "none" || charCount !== 0 || wordCount !== 0) {
      throw new ConvexError("Empty material must have no words or characters");
    }
    if (contentHash !== EMPTY_SHA256) throw new ConvexError("Material hash does not match the material");
    if (text) throw new ConvexError("Empty material cannot carry text");
    return { contentHash, wordCount, charCount, text: undefined, empty: true };
  }
  if (wordCount === 0) throw new ConvexError("Material words do not match the material");
  if (text !== undefined) {
    if (!text) throw new ConvexError("Material text is empty");
    if (text.length === charCount) {
      if (sha256Hex(text) !== contentHash) {
        throw new ConvexError("Material hash does not match the material");
      }
      if (wordCountOf(text) !== wordCount) {
        throw new ConvexError("Material words do not match the material");
      }
    } else if (!(text.length === 60_000 && charCount > 60_000)) {
      throw new ConvexError("Material characters do not match the material");
    }
  }
  return { contentHash, wordCount, charCount, text, empty: false };
}

// Material quota: at most 20 metadata rows per student. The current
// material is always kept; oldest rows go first.
async function pruneMaterialRows(ctx: any, userId: string, keepId: string) {
  const rows = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", userId)).collect();
  if (rows.length <= 20) return;
  const others = rows
    .filter((row: any) => row._id !== keepId)
    .sort((a: any, b: any) => b.updatedAt - a.updatedAt);
  for (const row of others.slice(19)) {
    if (row.storageId) {
      try { await ctx.storage.delete(row.storageId); } catch {}
    }
    await ctx.db.delete(row._id);
  }
}

async function clearOtherMaterialText(ctx: any, userId: string, keepId?: string) {
  const rows = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", userId)).collect();
  for (const row of rows) {
    if (row._id !== keepId && row.text) {
      await ctx.db.patch(row._id, { text: undefined, updatedAt: Date.now() });
    }
  }
}

export const saveDiagnostic = mutation({
  args: {
    ...guestAuthArgs,
    course: v.string(),
    topic: v.string(),
    customTopic: v.string(),
    style: v.string(),
    confidence: v.number(),
    energy: v.number(),
    sleep: v.number(),
    stress: v.number(),
    timeAvailable: v.number(),
    calendar: v.string(),
    answers: v.record(v.string(), v.number()),
    scoreBefore: v.optional(v.number()),
    plan: v.optional(planValidator),
    aiQuestions: v.optional(v.array(diagnosticQuestionValidator)),
    diagReport: v.optional(diagnosticReportValidator),
    diagSubmittedAt: v.optional(v.number()),
    intensityChoice: v.optional(v.string()),
    // When the student saved on their device. A queued retry or a
    // second phone carrying an older save must not overwrite a newer
    // diagnostic.
    clientSavedAt: v.optional(v.number()),
    material: v.object({
      name: v.string(),
      source: v.union(v.literal("paste"), v.literal("upload"), v.literal("none")),
      wordCount: v.number(),
      charCount: v.number(),
      contentHash: v.string(),
      text: v.optional(v.string()),
    }),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const now = Date.now();
    const existing = await ctx.db.query("diagnostics").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique();
    if (args.clientSavedAt !== undefined) {
      boundedNumber(args.clientSavedAt, 0, now + 300_000, "Diagnostic saved time");
      if (existing) {
        const threshold = existing.clientSavedAt ?? existing.savedAt;
        if (args.clientSavedAt < threshold) {
          const materials = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
          materials.sort((a: any, b: any) => b.updatedAt - a.updatedAt);
          return {
            diagnosticId: existing._id,
            materialId: materials[0]?._id ?? null,
            savedAt: existing.savedAt,
            stale: true,
          };
        }
        if (existing.clientSavedAt !== undefined && args.clientSavedAt === existing.clientSavedAt) {
          const materials = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
          materials.sort((a: any, b: any) => b.updatedAt - a.updatedAt);
          return {
            diagnosticId: existing._id,
            materialId: materials[0]?._id ?? null,
            savedAt: existing.savedAt,
            stale: false,
            duplicate: true,
          };
        }
      }
    }

    const confidence = boundedInt(args.confidence, 1, 5, "Confidence");
    const answers: Record<string, number> = {};
    for (const [key, value] of Object.entries(args.answers).slice(0, 50)) {
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(key)) throw new ConvexError("Diagnostic answer key is invalid");
      answers[key] = requireInt(value as number, 0, 20, "Diagnostic answer");
    }
    if (Object.keys(args.answers).length > 50) throw new ConvexError("Too many diagnostic answers");

    // Questions, when sent, are the full set of 10 with a real answer
    // index inside the options. A partial or impossible set is
    // rejected instead of being silently dropped.
    let aiQuestions: any = undefined;
    if (args.aiQuestions !== undefined) {
      if (args.aiQuestions.length !== 10) {
        throw new ConvexError("Diagnostic questions must be the full set of 10");
      }
      aiQuestions = args.aiQuestions.map((q: any) => {
        const question = cleanLongText(q.q, 600, "Diagnostic question");
        if (!question) throw new ConvexError("Diagnostic question is required");
        if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) {
          throw new ConvexError("Diagnostic question needs between 2 and 6 options");
        }
        const options = q.options.map((o: string) => {
          const option = cleanLongText(o, 300, "Diagnostic option");
          if (!option) throw new ConvexError("Diagnostic option is required");
          return option;
        });
        return {
          q: question,
          options,
          answer: requireInt(q.answer, 0, options.length - 1, "Diagnostic answer index"),
          ...(q.why ? { why: cleanLongText(q.why, 600, "Diagnostic explanation") } : {}),
          ...(q.focus ? { focus: cleanText(q.focus, 120, "Diagnostic focus") } : {}),
          ...(q.topic ? { topic: cleanText(q.topic, 120, "Diagnostic question topic") } : {}),
        };
      });
      for (const [key, value] of Object.entries(answers)) {
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || index >= aiQuestions.length) {
          throw new ConvexError("Diagnostic answer key is invalid");
        }
        if (value >= aiQuestions[index].options.length) {
          throw new ConvexError("Diagnostic answer is outside the options");
        }
      }
    }

    // The report must agree with itself, and with the questions and
    // answers when those are sent: total, correct, score and the
    // weak/strong topics are all derived, never taken on trust.
    let diagReport: any = undefined;
    if (args.diagReport !== undefined) {
      const total = requireInt(args.diagReport.total, 1, 50, "Report total");
      const correct = requireInt(args.diagReport.correct, 0, total, "Report correct");
      const score = requireInt(args.diagReport.score, 0, 100, "Report score");
      if (score !== Math.round((correct / total) * 100)) {
        throw new ConvexError("Report score does not match the answers");
      }
      const recommendation = cleanText(args.diagReport.recommendation, 40, "Recommendation", true);
      if (!["gentle", "standard", "deep"].includes(recommendation)) {
        throw new ConvexError("Report recommendation is invalid");
      }
      const advice = cleanLongText(args.diagReport.advice, 400, "Report advice");
      if (!advice) throw new ConvexError("Report advice is required");
      const cleanTopics = (topics: string[], label: string) => {
        if (!Array.isArray(topics) || topics.length > 10) throw new ConvexError(`${label} are invalid`);
        const cleaned = topics.map((t: string) => cleanText(t, 120, label, true));
        return [...new Set(cleaned)];
      };
      const weakTopics = cleanTopics(args.diagReport.weakTopics, "Weak topic");
      const strongTopics = cleanTopics(args.diagReport.strongTopics, "Strong topic");
      if (correct === total && weakTopics.length) throw new ConvexError("Report weak topics do not match the answers");
      if (correct === 0 && strongTopics.length) throw new ConvexError("Report strong topics do not match the answers");
      if (aiQuestions) {
        if (total !== aiQuestions.length) throw new ConvexError("Report total does not match the questions");
        const answeredAll = aiQuestions.every((_: any, i: number) => answers[String(i)] !== undefined);
        if (!answeredAll) throw new ConvexError("Report needs an answer for every question");
        const rows = aiQuestions.map((q: any, i: number) => ({
          focus: q.focus || q.topic || "Material understanding",
          correct: answers[String(i)] === q.answer,
        }));
        const derivedCorrect = rows.filter((row: any) => row.correct).length;
        if (derivedCorrect !== correct) throw new ConvexError("Report correct does not match the answers");
        const derivedWeak: string[] = [...new Set<string>(rows.filter((row: any) => !row.correct).map((row: any) => row.focus))];
        const derivedStrong: string[] = [...new Set<string>(rows.filter((row: any) => row.correct).map((row: any) => row.focus))];
        const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));
        if (!sameSet(weakTopics, derivedWeak) || !sameSet(strongTopics, derivedStrong)) {
          throw new ConvexError("Report topics do not match the answers");
        }
      }
      diagReport = { total, correct, score, weakTopics, strongTopics, recommendation, advice };
    }
    const diagSubmittedAt = diagReport
      ? boundedNumber(args.diagSubmittedAt ?? now, 0, now + 300_000, "Diagnostic submitted time")
      : undefined;

    const plan = args.plan ? {
      minutes: boundedInt(args.plan.minutes, 1, 480, "Plan minutes"),
      intensity: cleanText(args.plan.intensity, 40, "Plan intensity", true),
      gapFocus: cleanText(args.plan.gapFocus, 40, "Plan gap focus", true),
      recovery: args.plan.recovery ? {
        minutes: boundedInt(args.plan.recovery.minutes, 0, 120, "Recovery minutes"),
        suggestion: cleanText(args.plan.recovery.suggestion, 220, "Recovery suggestion"),
      } : null,
      why: args.plan.why.slice(0, 8).map((reason: string) => cleanText(reason, 220, "Plan reason")),
      topic: cleanText(args.plan.topic, 100, "Plan topic"),
      style: cleanText(args.plan.style, 60, "Plan style"),
      difficultyStart: boundedInt(args.plan.difficultyStart, 1, 5, "Plan difficulty"),
      burnoutRisk: cleanText(args.plan.burnoutRisk, 40, "Burnout risk", true),
    } : undefined;

    const material = validateMaterial(args.material);
    // scoreBefore is derived the same way the client derives it: the
    // report score when there is a report, confidence otherwise.
    const scoreBefore = diagReport ? diagReport.score : confidence * 20;
    if (args.scoreBefore !== undefined) requireInt(args.scoreBefore, 0, 100, "Score");

    const values: any = {
      userId: user._id,
      course: cleanText(args.course, 80, "Course"),
      topic: cleanText(args.topic, 100, "Topic"),
      customTopic: cleanText(args.customTopic, 100, "Custom topic"),
      style: cleanText(args.style, 60, "Explanation style") || "worked-example",
      confidence,
      energy: boundedInt(args.energy, 1, 5, "Energy"),
      sleep: boundedNumber(args.sleep, 0, 24, "Sleep"),
      stress: boundedInt(args.stress, 1, 5, "Stress"),
      timeAvailable: boundedInt(args.timeAvailable, 1, 720, "Time available"),
      calendar: cleanText(args.calendar, 180, "Calendar constraint"),
      answers,
      scoreBefore,
      // Explicit clears: a save without questions/report/plan replaces
      // the old ones instead of leaving a stale report paired with a
      // new diagnostic on the next device.
      plan,
      aiQuestions,
      diagReport,
      diagSubmittedAt,
      intensityChoice: args.intensityChoice !== undefined
        ? cleanText(args.intensityChoice, 40, "Intensity choice")
        : undefined,
      clientSavedAt: args.clientSavedAt ?? now,
      savedAt: now,
      updatedAt: now,
    };
    let diagnosticId: string;
    if (existing) {
      diagnosticId = existing._id;
      await ctx.db.patch(existing._id, values);
    } else {
      const insertValues = { ...values };
      for (const key of Object.keys(insertValues)) {
        if (insertValues[key] === undefined) delete insertValues[key];
      }
      diagnosticId = await ctx.db.insert("diagnostics", insertValues);
    }

    // Material deletion is a real deletion: saving with no material
    // removes the synced rows, so deleted notes cannot come back on
    // the next sign-in.
    if (material.empty) {
      const rows = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
      for (const row of rows) {
        if (row.storageId) {
          try { await ctx.storage.delete(row.storageId); } catch {}
        }
        await ctx.db.delete(row._id);
      }
      return { diagnosticId, materialId: null, savedAt: now, stale: false };
    }

    const syncText = Boolean(user.passwordHash && user.materialSync && material.text);
    const materialValues: any = {
      userId: user._id,
      diagnosticId,
      name: cleanText(args.material.name, 180, "Material name"),
      source: args.material.source,
      wordCount: material.wordCount,
      charCount: material.charCount,
      contentHash: material.contentHash,
      updatedAt: now,
    };
    const existingMaterial = await ctx.db
      .query("materials")
      .withIndex("by_userId_and_contentHash", (q: any) => q.eq("userId", user._id).eq("contentHash", material.contentHash))
      .unique();
    let materialId: string;
    if (existingMaterial) {
      materialId = existingMaterial._id;
      await ctx.db.patch(existingMaterial._id, {
        ...materialValues,
        // Text syncs only for a real account that opted in. With sync
        // on but no text in this save, the copy already synced for
        // this exact hash stays; with sync off it is removed.
        ...(syncText ? { text: material.text } : user.passwordHash && user.materialSync ? {} : { text: undefined }),
      });
    } else {
      materialId = await ctx.db.insert("materials", {
        ...materialValues,
        ...(syncText ? { text: material.text } : {}),
        createdAt: now,
      });
    }
    // One current material: older rows keep metadata only, so a
    // replaced material's text cannot resurface.
    await clearOtherMaterialText(ctx, user._id, materialId);
    await pruneMaterialRows(ctx, user._id, materialId);
    return { diagnosticId, materialId, savedAt: now, stale: false };
  },
});

async function allFinishedForCircle(ctx: any, circleId: string) {
  const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
  if (!members.length) return false;
  const rows = await ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
  const byUser = new Map<string, any>(rows.map((row: any) => [row.userId, row]));
  return members.every((member: any) => byUser.get(member.userId)?.status === "finished");
}

export const completeSession = mutation({
  args: {
    ...guestAuthArgs,
    code: v.optional(v.string()),
    clientSessionId: v.string(),
    course: v.string(),
    topic: v.string(),
    minutes: v.number(),
    correct: v.number(),
    answered: v.number(),
    score: v.optional(v.number()),
    energy: v.number(),
    stress: v.number(),
    fuzzy: v.string(),
    reflection: v.string(),
    completedAt: v.number(),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const clientSessionId = cleanText(args.clientSessionId, 100, "Session id", true);
    const existing = await ctx.db
      .query("sessions")
      .withIndex("by_userId_and_clientSessionId", (q: any) => q.eq("userId", user._id).eq("clientSessionId", clientSessionId))
      .unique();
    if (existing) {
      const progress = await ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique();
      // A retry reports the same allFinished truth as the first call,
      // not a blanket false.
      let allFinished = false;
      if (existing.circleId) {
        const circle = await ctx.db.get(existing.circleId);
        if (circle && !circle.archivedAt) allFinished = await allFinishedForCircle(ctx, existing.circleId);
      }
      return { id: existing._id, duplicate: true, allFinished, circleSessionEnded: false, progress: progress ? {
        totalSessions: progress.totalSessions, totalMinutes: progress.totalMinutes,
        totalCorrect: progress.totalCorrect, totalAnswered: progress.totalAnswered,
        lastSessionAt: progress.lastSessionAt ?? null, updatedAt: progress.updatedAt,
      } : null };
    }

    let circleId;
    let circle: any = null;
    if (args.code) {
      try {
        circle = await circleByCode(ctx, cleanCode(args.code));
        await requireMembership(ctx, circle._id, user._id);
        circleId = circle._id;
      } catch (error: any) {
        const message = String(error?.message || error || "");
        if (!/join this circle first|circle code was not found/i.test(message)) throw error;
        // The sitting still counts if the circle was deleted or membership
        // went stale while the student was focusing.
        circle = null;
        circleId = undefined;
      }
    }
    const answered = requireInt(args.answered, 0, 500, "Answered questions");
    const correct = requireInt(args.correct, 0, 500, "Correct questions");
    if (correct > answered) throw new ConvexError("Correct questions cannot exceed answered questions");
    if (args.score !== undefined) requireInt(args.score, 0, 100, "Score");
    // Score is derived from correct/answered on the server. A client
    // score that disagrees is never stored.
    const score = answered > 0 ? Math.round((correct / answered) * 100) : undefined;
    const now = Date.now();
    const completedAt = boundedNumber(args.completedAt, now - 7 * 86_400_000, now + 300_000, "Completion time");
    const minutes = boundedInt(args.minutes, 1, 720, "Session minutes");
    // Rate limit on server insertion time, so backdating completedAt
    // cannot inflate progress with a burst of sessions. Retries of an
    // already saved session returned above and never count here.
    const recentSessions = await ctx.db
      .query("sessions")
      .withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id).gt("createdAt", now - 3_600_000))
      .take(20);
    if (recentSessions.length >= 20) {
      throw new ConvexError("Too many sessions saved in the last hour. Wait a moment.");
    }
    const id = await ctx.db.insert("sessions", {
      userId: user._id,
      ...(circleId ? { circleId } : {}),
      clientSessionId,
      course: cleanText(args.course, 80, "Course"),
      topic: cleanText(args.topic, 100, "Topic"),
      minutes,
      correct,
      answered,
      ...(score !== undefined ? { score } : {}),
      energy: boundedInt(args.energy, 1, 5, "Energy"),
      stress: boundedInt(args.stress, 1, 5, "Stress"),
      fuzzy: cleanLongText(args.fuzzy, 500, "Fuzzy point"),
      reflection: cleanLongText(args.reflection, 1000, "Reflection"),
      completedAt,
      createdAt: now,
    });

    let allFinished = false;
    if (circleId && circle) {
      const presence = await ctx.db.query("presence")
        .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circleId).eq("userId", user._id))
        .unique();
      const presenceValues = {
        status: "finished", topic: cleanText(args.topic, 100, "Topic"), progress: 100,
        checkin: presence?.checkin ?? "", lastSeenAt: now, updatedAt: now,
      };
      if (presence) await ctx.db.patch(presence._id, presenceValues);
      else await ctx.db.insert("presence", { circleId, userId: user._id, ...presenceValues });
      const text = `${user.name || "A student"} finished their session.`;
      await ctx.db.insert("messages", { circleId, userId: user._id, kind: "done", text, createdAt: now });
      // Muted members do not get a finished notification.
      await notifyCircleMembers(ctx, circle, user, "session-finished", text, true);
      await addActivity(ctx, circleId, user._id, "finished", text);
      allFinished = await allFinishedForCircle(ctx, circleId);
      // Finishing is personal. Even when everyone is done, members remain
      // in the workspace with finished status until admin ends the sitting
      // or each person leaves. Admin end and delete stay distinct actions.
    }
    const progress = await ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique();
    // Totals are recomputed from the session rows themselves, so
    // they cannot drift from history through retries or old bugs.
    const allSessions = await ctx.db.query("sessions").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
    const progressValues = {
      totalSessions: allSessions.length,
      totalMinutes: allSessions.reduce((sum: number, row: any) => sum + row.minutes, 0),
      totalCorrect: allSessions.reduce((sum: number, row: any) => sum + row.correct, 0),
      totalAnswered: allSessions.reduce((sum: number, row: any) => sum + row.answered, 0),
      lastSessionAt: allSessions.reduce((max: number, row: any) => Math.max(max, row.completedAt), 0) || completedAt,
      updatedAt: now,
    };
    if (progress) await ctx.db.patch(progress._id, progressValues);
    else await ctx.db.insert("progress", { userId: user._id, ...progressValues });
    return { id, duplicate: false, progress: progressValues, allFinished, circleSessionEnded: false };
  },
});

export const getMyState = query({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const [diagnostic, progress, sessions, materials, memberships, ownResources] = await Promise.all([
      ctx.db.query("diagnostics").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique(),
      ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique(),
      ctx.db.query("sessions").withIndex("by_userId_and_completedAt", (q: any) => q.eq("userId", user._id)).order("desc").take(100),
      ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect(),
      ctx.db.query("circleMembers").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect(),
      ctx.db.query("resources").withIndex("by_ownerId", (q: any) => q.eq("ownerId", user._id)).collect(),
    ]);
    const circles = [];
    for (const member of memberships) {
      const circle = await ctx.db.get(member.circleId);
      if (!circle || circle.archivedAt) continue;
      circles.push({
        code: circle.code,
        name: circle.name ?? "",
        course: circle.course,
        topic: circle.topic,
        capacity: circle.capacity ?? 12,
        role: member.role,
        isAdmin: circle.ownerId === user._id,
        personal: {
          minutes: member.personalMinutes ?? null,
          energy: member.personalEnergy ?? null,
          intensity: member.personalIntensity ?? null,
          materialChoice: member.materialChoice ?? null,
        },
        joinedAt: member.joinedAt,
      });
    }
    // Private board posts (no circle) come back with the account, so
    // they are never orphaned on the server. Helpful counts are
    // derived from marks, same as the circle board.
    const privateAll = ownResources
      .filter((row: any) => !row.circleId)
      .sort((a: any, b: any) => b.createdAt - a.createdAt);
    const privateRows = privateAll.slice(0, 50);
    const privateResources = [];
    for (const row of privateRows) {
      const helpfulMarks = await ctx.db.query("resourceMarks")
        .withIndex("by_resourceId_and_kind", (q: any) => q.eq("resourceId", row._id).eq("kind", "helpful"))
        .collect();
      const voters = new Set(helpfulMarks.map((mark: any) => mark.userId));
      privateResources.push({
        id: row._id,
        kind: row.kind,
        title: row.title,
        topic: row.topic,
        body: row.body ?? "",
        by: user.name,
        ownerId: row.ownerId,
        helpfulCount: voters.size,
        helpful: voters.has(user._id),
        resolved: row.resolved,
        createdAt: row.createdAt,
      });
    }
    const sortedMaterials = [...materials].sort((a: any, b: any) => b.updatedAt - a.updatedAt).slice(0, 20);
    return {
      user: publicUser(user),
      diagnostic: diagnostic ? { ...diagnostic, id: diagnostic._id, _id: undefined, _creationTime: undefined, userId: undefined } : null,
      progress: progress ? {
        totalSessions: progress.totalSessions,
        totalMinutes: progress.totalMinutes,
        totalCorrect: progress.totalCorrect,
        totalAnswered: progress.totalAnswered,
        lastSessionAt: progress.lastSessionAt ?? null,
        updatedAt: progress.updatedAt,
      } : null,
      sessions: [...sessions].reverse().map((row: any) => ({
        id: row.clientSessionId,
        serverId: row._id,
        at: row.completedAt,
        course: row.course,
        topic: row.topic,
        minutes: row.minutes,
        correct: row.correct,
        answered: row.answered,
        score: row.score ?? null,
        energy: row.energy,
        stress: row.stress,
        fuzzy: row.fuzzy,
        reflection: row.reflection,
      })),
      // Only the current material carries text, and only for an
      // account that opted into material sync.
      materials: sortedMaterials.map((row: any, index: number) => ({
        id: row._id,
        name: row.name,
        source: row.source,
        wordCount: row.wordCount,
        charCount: row.charCount,
        contentHash: row.contentHash,
        ...(index === 0 && user.passwordHash && user.materialSync && row.text ? { text: row.text } : {}),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      circles,
      privateResources,
      resources: privateResources,
      truncated: {
        sessions: sessions.length >= 100,
        materials: materials.length > 20,
        privateResources: privateAll.length > 50,
      },
    };
  },
});

export const syncMaterialText = mutation({
  args: {
    ...guestAuthArgs,
    name: v.string(),
    source: v.union(v.literal("paste"), v.literal("upload"), v.literal("none")),
    text: v.string(),
    contentHash: v.string(),
    wordCount: v.number(),
    charCount: v.number(),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    if (!user.passwordHash || !user.materialSync) {
      throw new ConvexError("Turn on material sync in your account first");
    }
    const material = validateMaterial(args);
    if (material.empty || !material.text) throw new ConvexError("Material is empty");
    const now = Date.now();
    const values = {
      userId: user._id,
      name: cleanText(args.name, 180, "Material name"),
      source: args.source,
      wordCount: material.wordCount,
      charCount: material.charCount,
      contentHash: material.contentHash,
      text: material.text,
      updatedAt: now,
    };
    const existing = await ctx.db
      .query("materials")
      .withIndex("by_userId_and_contentHash", (q: any) => q.eq("userId", user._id).eq("contentHash", material.contentHash))
      .unique();
    let materialId: string;
    if (existing) {
      materialId = existing._id;
      await ctx.db.patch(existing._id, values);
    } else {
      materialId = await ctx.db.insert("materials", { ...values, createdAt: now });
    }
    await clearOtherMaterialText(ctx, user._id, materialId);
    await pruneMaterialRows(ctx, user._id, materialId);
    return { synced: true, updatedAt: now };
  },
});

// Explicit material deletion: one row by id or hash, or every synced
// material when neither is given. Only the owner's rows are touched.
export const deleteMaterial = mutation({
  args: {
    ...guestAuthArgs,
    materialId: v.optional(v.id("materials")),
    contentHash: v.optional(v.string()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    let rows: any[];
    if (args.materialId) {
      const row = await ctx.db.get(args.materialId);
      rows = row && row.userId === user._id ? [row] : [];
    } else if (args.contentHash) {
      const contentHash = cleanText(args.contentHash, 128, "Material hash", true).toLowerCase();
      rows = await ctx.db.query("materials")
        .withIndex("by_userId_and_contentHash", (q: any) => q.eq("userId", user._id).eq("contentHash", contentHash))
        .collect();
    } else {
      rows = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
    }
    for (const row of rows) {
      if (row.storageId) {
        try { await ctx.storage.delete(row.storageId); } catch {}
      }
      await ctx.db.delete(row._id);
    }
    return { deleted: rows.length };
  },
});
