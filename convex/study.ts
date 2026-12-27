import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guestAuthArgs, publicUser, requireMembership, requireUser } from "./lib/auth";
import { boundedInt, boundedNumber, cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { diagnosticQuestionValidator, diagnosticReportValidator, planValidator } from "./schema";
import { addActivity, notifyCircleMembers } from "./circles";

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
    const answers: Record<string, number> = {};
    for (const [key, value] of Object.entries(args.answers).slice(0, 50)) {
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(key)) throw new ConvexError("Diagnostic answer key is invalid");
      answers[key] = boundedInt(value as number, 0, 20, "Diagnostic answer");
    }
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
    const values = {
      userId: user._id,
      course: cleanText(args.course, 80, "Course"),
      topic: cleanText(args.topic, 100, "Topic"),
      customTopic: cleanText(args.customTopic, 100, "Custom topic"),
      style: cleanText(args.style, 60, "Explanation style") || "worked-example",
      confidence: boundedInt(args.confidence, 1, 5, "Confidence"),
      energy: boundedInt(args.energy, 1, 5, "Energy"),
      sleep: boundedNumber(args.sleep, 0, 24, "Sleep"),
      stress: boundedInt(args.stress, 1, 5, "Stress"),
      timeAvailable: boundedInt(args.timeAvailable, 1, 720, "Time available"),
      calendar: cleanText(args.calendar, 180, "Calendar constraint"),
      answers,
      ...(args.scoreBefore !== undefined ? { scoreBefore: boundedInt(args.scoreBefore, 0, 100, "Score") } : {}),
      ...(plan ? { plan } : {}),
      ...(args.aiQuestions?.length === 10 ? {
        aiQuestions: args.aiQuestions.map((q: any) => ({
          q: cleanLongText(q.q, 600, "Diagnostic question"),
          options: q.options.slice(0, 6).map((o: string) => cleanLongText(o, 300, "Diagnostic option")),
          answer: boundedInt(q.answer, 0, 5, "Diagnostic answer index"),
          ...(q.why ? { why: cleanLongText(q.why, 600, "Diagnostic explanation") } : {}),
          ...(q.focus ? { focus: cleanText(q.focus, 120, "Diagnostic focus") } : {}),
          ...(q.topic ? { topic: cleanText(q.topic, 120, "Diagnostic question topic") } : {}),
        })),
      } : {}),
      ...(args.diagReport ? {
        diagReport: {
          total: boundedInt(args.diagReport.total, 0, 50, "Report total"),
          correct: boundedInt(args.diagReport.correct, 0, 50, "Report correct"),
          score: boundedInt(args.diagReport.score, 0, 100, "Report score"),
          weakTopics: args.diagReport.weakTopics.slice(0, 10).map((t: string) => cleanText(t, 120, "Weak topic")),
          strongTopics: args.diagReport.strongTopics.slice(0, 10).map((t: string) => cleanText(t, 120, "Strong topic")),
          recommendation: cleanText(args.diagReport.recommendation, 40, "Recommendation"),
          advice: cleanLongText(args.diagReport.advice, 400, "Report advice"),
        },
      } : {}),
      ...(args.diagSubmittedAt !== undefined ? { diagSubmittedAt: boundedNumber(args.diagSubmittedAt, 0, now + 300_000, "Diagnostic submitted time") } : {}),
      ...(args.intensityChoice !== undefined ? { intensityChoice: cleanText(args.intensityChoice, 40, "Intensity choice") } : {}),
      savedAt: now,
      updatedAt: now,
    };
    const existing = await ctx.db.query("diagnostics").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique();
    const diagnosticId = existing ? existing._id : await ctx.db.insert("diagnostics", values);
    if (existing) await ctx.db.patch(existing._id, values);

    const contentHash = cleanText(args.material.contentHash, 128, "Material hash", true);
    if (!/^[a-f0-9]{64}$/i.test(contentHash)) throw new ConvexError("Material hash is invalid");
    const materialValues = {
      userId: user._id,
      diagnosticId,
      name: cleanText(args.material.name, 180, "Material name"),
      source: args.material.source,
      wordCount: boundedInt(args.material.wordCount, 0, 200_000, "Material words"),
      charCount: boundedInt(args.material.charCount, 0, 2_000_000, "Material characters"),
      contentHash: contentHash.toLowerCase(),
      // Material text syncs only for a real account that opted in.
      // Guests and accounts without material sync keep text on device.
      ...(user.passwordHash && user.materialSync && args.material.text
        ? { text: cleanLongText(args.material.text, 60_000, "Material") }
        : {}),
      updatedAt: now,
    };
    const existingMaterial = await ctx.db
      .query("materials")
      .withIndex("by_userId_and_contentHash", (q: any) => q.eq("userId", user._id).eq("contentHash", materialValues.contentHash))
      .unique();
    const materialId = existingMaterial ? existingMaterial._id : await ctx.db.insert("materials", { ...materialValues, createdAt: now });
    if (existingMaterial) {
      await ctx.db.patch(existingMaterial._id, {
        ...materialValues,
        ...(materialValues.text ? {} : { text: undefined }),
      });
    }
    return { diagnosticId, materialId, savedAt: now };
  },
});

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
      return { id: existing._id, duplicate: true, allFinished: false, circleSessionEnded: false, progress: progress ? {
        totalSessions: progress.totalSessions, totalMinutes: progress.totalMinutes,
        totalCorrect: progress.totalCorrect, totalAnswered: progress.totalAnswered,
        lastSessionAt: progress.lastSessionAt ?? null, updatedAt: progress.updatedAt,
      } : null };
    }

    let circleId;
    let circle: any = null;
    if (args.code) {
      try {
        circle = await ctx.db.query("circles").withIndex("by_code", (q: any) => q.eq("code", cleanCode(args.code))).unique();
        if (!circle) {
          circle = await ctx.db.query("circles").withIndex("by_previousCode", (q: any) => q.eq("previousCode", cleanCode(args.code))).unique();
        }
        if (!circle || circle.archivedAt) throw new ConvexError("Circle code was not found");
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
    const answered = boundedInt(args.answered, 0, 500, "Answered questions");
    const correct = boundedInt(args.correct, 0, 500, "Correct questions");
    if (correct > answered) throw new ConvexError("Correct questions cannot exceed answered questions");
    const now = Date.now();
    const completedAt = boundedNumber(args.completedAt, now - 7 * 86_400_000, now + 300_000, "Completion time");
    const minutes = boundedInt(args.minutes, 1, 720, "Session minutes");
    const id = await ctx.db.insert("sessions", {
      userId: user._id,
      ...(circleId ? { circleId } : {}),
      clientSessionId,
      course: cleanText(args.course, 80, "Course"),
      topic: cleanText(args.topic, 100, "Topic"),
      minutes,
      correct,
      answered,
      ...(args.score !== undefined ? { score: boundedInt(args.score, 0, 100, "Score") } : {}),
      energy: boundedInt(args.energy, 1, 5, "Energy"),
      stress: boundedInt(args.stress, 1, 5, "Stress"),
      fuzzy: cleanLongText(args.fuzzy, 500, "Fuzzy point"),
      reflection: cleanLongText(args.reflection, 1000, "Reflection"),
      completedAt,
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
      await notifyCircleMembers(ctx, circle, user, "session-finished", text, false);
      await addActivity(ctx, circleId, user._id, "finished", text);
      const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
      const rows = await ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
      const byUser = new Map<string, any>(rows.map((row: any) => [row.userId, row]));
      allFinished = members.length > 0 && members.every((member: any) => byUser.get(member.userId)?.status === "finished");
      // Finishing is personal. Even when everyone is done, members remain
      // in the workspace with finished status until admin ends the sitting
      // or each person leaves. Admin end and delete stay distinct actions.
    }
    const progress = await ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique();
    const progressValues = {
      totalSessions: (progress?.totalSessions ?? 0) + 1,
      totalMinutes: (progress?.totalMinutes ?? 0) + minutes,
      totalCorrect: (progress?.totalCorrect ?? 0) + correct,
      totalAnswered: (progress?.totalAnswered ?? 0) + answered,
      lastSessionAt: Math.max(progress?.lastSessionAt ?? 0, completedAt),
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
    const [diagnostic, progress, sessions, materials, memberships] = await Promise.all([
      ctx.db.query("diagnostics").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique(),
      ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).unique(),
      ctx.db.query("sessions").withIndex("by_userId_and_completedAt", (q: any) => q.eq("userId", user._id)).order("desc").take(100),
      ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).order("desc").take(20),
      ctx.db.query("circleMembers").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect(),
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
      materials: materials.map((row: any) => ({
        id: row._id,
        name: row.name,
        source: row.source,
        wordCount: row.wordCount,
        charCount: row.charCount,
        contentHash: row.contentHash,
        ...(user.passwordHash && user.materialSync && row.text ? { text: row.text } : {}),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })),
      circles,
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
    const text = cleanLongText(args.text, 60_000, "Material");
    if (!text) throw new ConvexError("Material is empty");
    const contentHash = cleanText(args.contentHash, 128, "Material hash", true).toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(contentHash)) throw new ConvexError("Material hash is invalid");
    const now = Date.now();
    const values = {
      userId: user._id,
      name: cleanText(args.name, 180, "Material name"),
      source: args.source,
      wordCount: boundedInt(args.wordCount, 0, 200_000, "Material words"),
      charCount: boundedInt(args.charCount, 0, 2_000_000, "Material characters"),
      contentHash,
      text,
      updatedAt: now,
    };
    const existing = await ctx.db
      .query("materials")
      .withIndex("by_userId_and_contentHash", (q: any) => q.eq("userId", user._id).eq("contentHash", contentHash))
      .unique();
    if (existing) await ctx.db.patch(existing._id, values);
    else await ctx.db.insert("materials", { ...values, createdAt: now });
    return { synced: true, updatedAt: now };
  },
});
