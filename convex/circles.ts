import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guestAuthArgs, requireMembership, requireUser } from "./lib/auth";
import { boundedInt, cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { presenceStatus } from "./schema";

// Codes are not unique in storage: an archived circle keeps its old
// code (and previousCode) after the code is reused, and two circles
// can carry the same previousCode over time. Never .unique() these
// indexes, that crashes on collision. An active circle always wins
// over an archived one, and a current code always wins over another
// circle's previousCode.
function pickCircle(rows: any[]) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a: any, b: any) =>
    Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt))
    || (b.updatedAt || 0) - (a.updatedAt || 0)
    || (b.createdAt || 0) - (a.createdAt || 0));
  return sorted[0];
}

export const PREVIOUS_CODE_GRACE_MS = 10 * 60 * 1000;

export async function findCircleByCode(ctx: any, code: string, allowPrevious = true, allowExpiredPrevious = false) {
  const byCode = await ctx.db
    .query("circles")
    .withIndex("by_code", (q: any) => q.eq("code", code))
    .collect();
  const current = pickCircle(byCode);
  if (current && !current.archivedAt) return current;
  if (allowPrevious) {
    const byPrevious = await ctx.db
      .query("circles")
      .withIndex("by_previousCode", (q: any) => q.eq("previousCode", code))
      .collect();
    // The old code is revoked after a short grace window: existing
    // members get minutes to pick up the new code, then the old one
    // stops working for everyone, members included. Legacy rows with
    // no expiry are treated as already revoked. Terminal lookups
    // (deleted/removed notices) may still resolve an expired code.
    const now = Date.now();
    const usable = byPrevious.filter((row: any) =>
      allowExpiredPrevious || (row.previousCodeExpiresAt && row.previousCodeExpiresAt > now));
    const previous = pickCircle(usable);
    if (previous && !previous.archivedAt) return previous;
    if (!current && previous) return previous;
  }
  return current;
}

export async function circleByCode(ctx: any, code: string, allowPrevious = true, allowArchived = false) {
  const circle = await findCircleByCode(ctx, code, allowPrevious, allowArchived);
  if (!circle || (circle.archivedAt && !allowArchived)) throw new ConvexError("Circle code was not found");
  return circle;
}

// A code is free to take only when no active circle uses it as its
// current code or still answers to it as its previous code. Archived
// collisions are allowed; findCircleByCode resolves them safely.
async function assertCodeAvailable(ctx: any, code: string, selfId?: string) {
  const [byCode, byPrevious] = await Promise.all([
    ctx.db.query("circles").withIndex("by_code", (q: any) => q.eq("code", code)).collect(),
    ctx.db.query("circles").withIndex("by_previousCode", (q: any) => q.eq("previousCode", code)).collect(),
  ]);
  const now = Date.now();
  const taken = byCode.some((row: any) => !row.archivedAt && row._id !== selfId)
    || byPrevious.some((row: any) =>
      !row.archivedAt && row._id !== selfId
      && row.previousCodeExpiresAt && row.previousCodeExpiresAt > now);
  if (taken) throw new ConvexError("That room code is already in use. Try again.");
}

export function effectiveCircleSessionState(circle: any, now = Date.now()) {
  if (!circle?.startTogetherAt || circle.circleSessionState === "idle" || circle.circleSessionState === "ended") return "idle";
  if (circle.startTogetherAt > now) return "countdown";
  // A forgotten sitting must not stay active forever.
  if (now - circle.startTogetherAt > 4 * 60 * 60 * 1000) return "idle";
  return "active";
}

export async function notifyCircleMembers(ctx: any, circle: any, fromUser: any, kind: string, text: string, respectMute = true) {
  const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
  const now = Date.now();
  for (const member of members) {
    if (member.userId === fromUser._id) continue;
    if (respectMute && member.muted) continue;
    await ctx.db.insert("notifications", {
      circleId: circle._id, fromUserId: fromUser._id, toUserId: member.userId,
      kind, text: cleanText(text, 220, "Notification"), createdAt: now,
    });
  }
  return members;
}

export async function endCircleSessionInternal(ctx: any, circle: any, actor: any, reason = "ended") {
  const now = Date.now();
  await ctx.db.patch(circle._id, {
    startTogetherAt: null, startTogetherBy: null, circleSessionId: null,
    circleSessionState: "ended", circleSessionEndedAt: now, circleSessionEndedBy: actor._id,
    updatedAt: now,
  });
  const presenceRows = await ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
  for (const row of presenceRows) {
    await ctx.db.patch(row._id, { status: "ready", progress: 0, updatedAt: now, lastSeenAt: row.lastSeenAt });
  }
  const text = reason === "all-finished"
    ? "Everyone finished. The circle session has ended."
    : `${actor.name || "The admin"} ended the circle session.`;
  await ctx.db.insert("messages", { circleId: circle._id, userId: actor._id, kind: "system", text, createdAt: now });
  await notifyCircleMembers(ctx, circle, actor, "session-ended", text, false);
  await addActivity(ctx, circle._id, actor._id, "session-ended", text);
  return { ended: true, endedAt: now };
}

async function upsertPresence(ctx: any, circle: any, user: any, patch: any = {}) {
  const now = Date.now();
  const existing = await ctx.db
    .query("presence")
    .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
    .unique();
  const values = {
    status: patch.status ?? existing?.status ?? "ready",
    topic: cleanText(patch.topic ?? existing?.topic ?? circle.topic ?? "", 100, "Topic"),
    progress: boundedInt(patch.progress ?? existing?.progress ?? 0, 0, 100, "Progress"),
    checkin: cleanText(patch.checkin ?? existing?.checkin ?? "", 180, "Check-in"),
    ...(patch.version !== undefined ? { version: patch.version } : existing?.version !== undefined ? { version: existing.version } : {}),
    lastSeenAt: now,
    updatedAt: now,
  };
  if (existing) await ctx.db.patch(existing._id, values);
  else await ctx.db.insert("presence", { circleId: circle._id, userId: user._id, ...values });
  return values;
}

export async function addActivity(ctx:any,circleId:any,userId:any,kind:string,text:string){await ctx.db.insert("activity",{circleId,userId,kind,text:cleanText(text,220,"Activity"),createdAt:Date.now()});}
async function requireAdmin(ctx:any,circle:any,user:any){const m=await requireMembership(ctx,circle._id,user._id);if(circle.ownerId!==user._id&&m.role!=="owner")throw new ConvexError("Only the circle admin can do that");return m;}

// Blocks are per circle; legacy rows without a circleId apply in
// every circle until unblocked.
export async function isBlockedInCircle(ctx: any, blockerId: string, blockedUserId: string, circleId: string) {
  const rows = await ctx.db.query("blocks")
    .withIndex("by_blockerId_and_blockedUserId", (q: any) => q.eq("blockerId", blockerId).eq("blockedUserId", blockedUserId))
    .collect();
  return rows.some((row: any) => !row.circleId || row.circleId === circleId);
}
async function joinInternal(ctx: any, circle: any, user: any, role: "owner" | "member") {
  const now = Date.now();
  const existing = await ctx.db
    .query("circleMembers")
    .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
    .unique();
  if (existing) {
    await ctx.db.patch(existing._id, { lastSeenAt: now });
  } else {
    // Sybil quotas per identity: memberships and join rate are
    // capped, so one guest row cannot flood circles. Rejoining a
    // circle you already belong to never counts.
    const myMemberships = await ctx.db.query("circleMembers")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
    if (myMemberships.length >= 20) throw new ConvexError("You are already in 20 circles. Leave one before joining another");
    if (myMemberships.filter((row: any) => row.joinedAt > now - 3_600_000).length >= 10) {
      throw new ConvexError("Too many circle joins in the last hour. Wait a moment.");
    }
    const members=await ctx.db.query("circleMembers").withIndex("by_circleId",(q:any)=>q.eq("circleId",circle._id)).collect();
    if(members.length>=(circle.capacity??12))throw new ConvexError("This circle is full");
    await ctx.db.insert("circleMembers", {
      circleId: circle._id,
      userId: user._id,
      role,
      joinedAt: now,
      lastSeenAt: now,
    });
    const joinedText = `${user.name || "A student"} joined the circle.`;
    await ctx.db.insert("messages", {circleId:circle._id,userId:user._id,kind:"system",text:joinedText,createdAt:now});
    await addActivity(ctx,circle._id,user._id,"joined",joinedText);
    await notifyCircleMembers(ctx, circle, user, "member-joined", joinedText, false);
  }
  const priorPresence = await ctx.db
    .query("presence")
    .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
    .unique();
  await upsertPresence(ctx, circle, user, {
    status: priorPresence?.status === "focusing" ? "focusing" : "ready",
    progress: priorPresence?.status === "focusing" ? priorPresence.progress : 0,
  });
  return { circleId: circle._id, code: circle.code, role: existing?.role ?? role };
}

export const createCircle = mutation({
  args: {
    ...guestAuthArgs,
    code: v.string(),
    course: v.string(),
    topic: v.string(),
    sharedTargetMinutes: v.number(),
    intensity: v.string(),
    name: v.optional(v.string()),
    capacity: v.optional(v.number()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const code = cleanCode(args.code);
    await assertCodeAvailable(ctx, code);
    const now = Date.now();
    // Create quotas per identity: active owned circles and creation
    // rate, archived circles included in the rate.
    const owned = await ctx.db.query("circles")
      .withIndex("by_ownerId", (q: any) => q.eq("ownerId", user._id)).collect();
    if (owned.filter((row: any) => !row.archivedAt).length >= 10) {
      throw new ConvexError("You already admin 10 circles. Delete one before creating another");
    }
    const recentCreates = await ctx.db.query("circles")
      .withIndex("by_ownerId_and_createdAt", (q: any) => q.eq("ownerId", user._id).gt("createdAt", now - 3_600_000))
      .take(5);
    if (recentCreates.length >= 5) {
      throw new ConvexError("Too many circles created in the last hour. Wait a moment.");
    }
    const circleId = await ctx.db.insert("circles", {
      code,
      ownerId: user._id,
      course: cleanText(args.course, 80, "Course"),
      topic: cleanText(args.topic, 100, "Topic"),
      sharedTargetMinutes: boundedInt(args.sharedTargetMinutes, 1, 480, "Shared target"),
      intensity: cleanText(args.intensity, 40, "Intensity") || "steady",
      name: cleanText(args.name||"",80,"Circle name"),
      capacity: boundedInt(args.capacity??12,2,50,"Circle capacity"),
      createdAt: now,
      updatedAt: now,
    });
    const circle = await ctx.db.get(circleId);
    return joinInternal(ctx, circle, user, "owner");
  },
});

export const joinCircle = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code), false);
    return joinInternal(ctx, circle, user, circle.ownerId === user._id ? "owner" : "member");
  },
});

export const heartbeat = mutation({
  args: {
    ...guestAuthArgs,
    code: v.string(),
    status: presenceStatus,
    topic: v.string(),
    progress: v.number(),
    checkin: v.string(),
    // Monotonic client version (counter or timestamp). A heartbeat
    // with an older version than the stored presence is a stale tab
    // and does not overwrite newer status or progress.
    version: v.optional(v.number()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    let circle;
    try {
      circle = await circleByCode(ctx, cleanCode(args.code));
      await requireMembership(ctx, circle._id, user._id);
    } catch (error: any) {
      const message = String(error?.message || error || "");
      if (/join this circle first|circle code was not found/i.test(message)) {
        return { stale: true, reason: "not-a-member" };
      }
      throw error;
    }
    const now = Date.now();
    const existingPresence = await ctx.db
      .query("presence")
      .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
      .unique();
    if (args.version !== undefined) {
      if (!Number.isInteger(args.version) || args.version < 0) {
        throw new ConvexError("Heartbeat version is invalid");
      }
      if (existingPresence?.version !== undefined && args.version <= existingPresence.version) {
        return {
          status: existingPresence.status, topic: existingPresence.topic,
          progress: existingPresence.progress, checkin: existingPresence.checkin,
          version: existingPresence.version,
          lastSeenAt: existingPresence.lastSeenAt, updatedAt: existingPresence.updatedAt,
          stale: false, staleVersion: true, code: circle.code,
          circleSessionState: effectiveCircleSessionState(circle, now),
          startTogetherAt: circle.startTogetherAt ?? null,
          circleSessionEndedAt: circle.circleSessionEndedAt ?? null,
        };
      }
    }
    // "finished" cannot be forged by heartbeat. It sticks only when a
    // circle session is genuinely active, or presence is already
    // finished (completeSession set it, for example a personal circle
    // sitting with no admin countdown). Otherwise it is downgraded to
    // ready instead of erroring, so a stale client keeps syncing.
    let status = args.status;
    let progress = args.progress;
    if (status === "finished" && effectiveCircleSessionState(circle, now) !== "active") {
      if (existingPresence?.status === "finished") {
        progress = 100;
      } else {
        status = "ready";
        progress = Math.min(progress, 99);
      }
    }
    if (status === "finished") progress = 100;
    // Paused is a real state, not finished and not idle: progress is
    // kept where it was and capped below complete.
    if (status === "paused") progress = Math.min(progress, 99);
    await ctx.db.patch(user._id, { lastSeenAt: now, updatedAt: now });
    const presence = await upsertPresence(ctx, circle, user, { ...args, status, progress });
    return { ...presence, stale: false, code: circle.code, circleSessionState: effectiveCircleSessionState(circle, now), startTogetherAt: circle.startTogetherAt ?? null, circleSessionEndedAt: circle.circleSessionEndedAt ?? null };
  },
});

// Clients may only send these kinds. system, checkin and done are
// written by the server itself (joins, countdowns, completions), so a
// client cannot forge a system or finished message.
export const clientMessageKind = v.union(
  v.literal("chat"),
  v.literal("stuck"),
  v.literal("nudge"),
  v.literal("encourage"),
);

export const sendMessage = mutation({
  args: { ...guestAuthArgs, code: v.string(), kind: clientMessageKind, text: v.string(), targetUserId: v.optional(v.id("users")) },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireMembership(ctx, circle._id, user._id);
    const text = cleanLongText(args.text, 500, "Message");
    if (!text) throw new ConvexError("Message is required");
    const targeted = args.kind === "nudge" || args.kind === "encourage";
    if (args.targetUserId && !targeted) {
      throw new ConvexError("Only a nudge or encouragement can target one member");
    }
    if (args.targetUserId && args.targetUserId === user._id) {
      throw new ConvexError("You cannot nudge or encourage yourself");
    }
    const now = Date.now();
    const recent = await ctx.db
      .query("messages")
      .withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id).gt("createdAt", now - 60_000))
      .take(21);
    if (recent.length >= 20) throw new ConvexError("Too many messages. Wait a moment.");
    let targetMember = null;
    if (args.targetUserId) {
      targetMember = await requireMembership(ctx, circle._id, args.targetUserId);
      if (await isBlockedInCircle(ctx, args.targetUserId, user._id, circle._id)) {
        throw new ConvexError("That member is not receiving nudges from you");
      }
      // Rate limit on the messages themselves, not only on the
      // notifications they create: a muted target creates no
      // notification, and that must not make nudges unlimited.
      const recentTargeted = await ctx.db.query("messages")
        .withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id).gt("createdAt", now - 300_000))
        .take(101);
      if (recentTargeted.filter((m: any) => m.targetUserId === args.targetUserId && m.kind === args.kind).length >= 3) {
        throw new ConvexError("Give them a moment before sending another one");
      }
    }
    const id = await ctx.db.insert("messages", { circleId: circle._id, userId: user._id, kind: args.kind, text, ...(args.targetUserId ? { targetUserId: args.targetUserId } : {}), createdAt: now });
    if (args.targetUserId && targeted && !targetMember?.muted) {
      await ctx.db.insert("notifications", { circleId: circle._id, fromUserId: user._id, toUserId: args.targetUserId, kind: args.kind, text, createdAt: now });
    }
    // Targeted nudge/encourage is private between sender and target:
    // no public activity row carrying its text. Broadcast messages
    // still appear in activity.
    if (!args.targetUserId) await addActivity(ctx, circle._id, user._id, args.kind, text);
    await upsertPresence(ctx, circle, user);
    return { id, createdAt: now };
  },
});

export const getCircle = query({
  args: { ...guestAuthArgs, code: v.string(), timeZone: v.optional(v.string()) },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code), true, true);
    const membership = await ctx.db.query("circleMembers")
      .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
      .unique();
    if (!membership || circle.archivedAt) {
      // Per-circle index: notifications from other circles must not
      // crowd this circle's terminal notice out of the window.
      const terminalRows = await ctx.db.query("notifications")
        .withIndex("by_toUserId_and_circleId_and_createdAt", (q: any) => q.eq("toUserId", user._id).eq("circleId", circle._id))
        .order("desc").take(50);
      const terminal = terminalRows.filter((n: any) => ["circle-deleted", "member-removed"].includes(n.kind));
      if (terminal.length) {
        const notifications = [];
        for (const row of terminal) {
          const from = await ctx.db.get(row.fromUserId);
          notifications.push({ id: row._id, from: from?.name ?? "Admin", fromUserId: row.fromUserId, kind: row.kind, text: row.text, at: row.createdAt, readAt: row.readAt ?? null });
        }
        return {
          deleted: terminal[0].kind === "circle-deleted",
          removed: terminal[0].kind === "member-removed",
          circle: { id: circle._id, code: circle.code, course: circle.course, topic: circle.topic, sharedTargetMinutes: circle.sharedTargetMinutes, intensity: circle.intensity, ownerId: circle.ownerId, createdAt: circle.createdAt, name: circle.name || "", capacity: circle.capacity ?? 12, pinnedAnnouncement: "", startTogetherAt: null, startTogetherBy: null, circleSessionId: null, circleSessionState: "idle", circleSessionEndedAt: circle.circleSessionEndedAt ?? null, circleSessionEndedBy: circle.circleSessionEndedBy ?? null, sharedMaterialText: "", sharedMaterialName: "", sharedMaterialBy: null, sharedMaterialAt: null, sharedMaterialState: "off", updatedAt: circle.updatedAt, streak: 0 },
          me: { id: user._id, isAdmin: false, muted: false, setup: null },
          members: [], messages: [], resources: [], activity: [], notifications, reactionCounts: [], blockedIds: [],
        };
      }
      await requireMembership(ctx, circle._id, user._id);
      throw new ConvexError("Circle code was not found");
    }

    const [memberRows, presenceRows, messageRows, resourceRows, activityRows, notificationRows, reactionRows, blockRows, sessionRows] = await Promise.all([
      ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect(),
      ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect(),
      ctx.db.query("messages").withIndex("by_circleId_and_createdAt", (q: any) => q.eq("circleId", circle._id)).order("desc").take(200),
      ctx.db.query("resources").withIndex("by_circleId_and_createdAt", (q: any) => q.eq("circleId", circle._id)).order("desc").take(200),
      ctx.db.query("activity").withIndex("by_circleId_and_createdAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(200),
      ctx.db.query("notifications").withIndex("by_toUserId_and_circleId_and_createdAt",(q:any)=>q.eq("toUserId",user._id).eq("circleId",circle._id)).order("desc").take(100),
      ctx.db.query("reactions").withIndex("by_circleId_and_createdAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(500),
      ctx.db.query("blocks").withIndex("by_blockerId",(q:any)=>q.eq("blockerId",user._id)).collect(),
      ctx.db.query("sessions").withIndex("by_circleId_and_completedAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(500),
    ]);
    const users = new Map<string, any>();
    for (const row of memberRows) {
      const memberUser = await ctx.db.get(row.userId);
      if (memberUser) users.set(row.userId, memberUser);
    }
    const presenceByUser = new Map<string, any>(presenceRows.map((row: any) => [row.userId, row]));
    const members = memberRows
      .filter((row: any) => users.has(row.userId))
      .map((row: any) => {
        const memberUser = users.get(row.userId);
        const presence = presenceByUser.get(row.userId);
        return {
          id: row.userId,
          name: memberUser.name,
          role: row.role,
          isAdmin: circle.ownerId===row.userId || row.role==="owner",
          muted: Boolean(row.muted),
          joinedAt: row.joinedAt,
          status: !presence ? "away"
            : presence.status === "paused" ? (Date.now()-presence.lastSeenAt>300000 ? "away" : "paused")
            : Date.now()-presence.lastSeenAt>300000 && presence.status!=="finished" ? "away"
            : Date.now()-presence.lastSeenAt>90000 && presence.status!=="finished" ? "idle"
            : presence.status==="idle"||presence.status==="away" ? "ready" : presence.status,
          topic: presence?.topic ?? circle.topic,
          progress: presence?.progress ?? 0,
          checkin: presence?.checkin ?? "",
          setup: {
            minutes: row.personalMinutes ?? null,
            energy: row.personalEnergy ?? null,
            intensity: row.personalIntensity ?? null,
            materialChoice: row.materialChoice ?? null,
            updatedAt: row.personalSetupUpdatedAt ?? null,
          },
          lastSeenAt: presence?.lastSeenAt ?? row.lastSeenAt,
        };
      });
    members.sort((a: any, b: any) => (a.joinedAt || 0) - (b.joinedAt || 0) || String(a.id).localeCompare(String(b.id)));
    const nameFor = async (userId: string) => users.get(userId)?.name ?? (await ctx.db.get(userId))?.name ?? "Student";
    const blockedIds = [...new Set(blockRows
      .filter((b: any) => !b.circleId || b.circleId === circle._id)
      .map((b: any) => b.blockedUserId))];
    const messages = [];
    for (const row of [...messageRows].reverse()) {
      // Targeted nudge/encourage is private: only sender and target
      // ever see it, not the whole circle and not the admin.
      if (row.targetUserId && row.userId !== user._id && row.targetUserId !== user._id) continue;
      if (blockedIds.includes(row.userId)) continue;
      messages.push({
        id: row._id,
        from: await nameFor(row.userId),
        fromUserId: row.userId,
        kind: row.kind,
        text: row.text,
        at: row.createdAt,
        targetUserId: row.targetUserId ?? null,
      });
    }
    const resources = [];
    for (const row of resourceRows) {
      if (resources.length >= 50) break;
      if (blockedIds.includes(row.ownerId)) continue;
      // Count from the marks themselves, one per member, so a stale
      // stored counter can never inflate or deflate the board.
      const helpfulMarks = await ctx.db.query("resourceMarks")
        .withIndex("by_resourceId_and_kind", (q: any) => q.eq("resourceId", row._id).eq("kind", "helpful"))
        .collect();
      const helpfulVoters = new Set(helpfulMarks.map((mark: any) => mark.userId));
      resources.push({
        id: row._id,
        kind: row.kind,
        title: row.title,
        topic: row.topic,
        body: row.body ?? "",
        by: await nameFor(row.ownerId),
        ownerId: row.ownerId,
        helpfulCount: helpfulVoters.size,
        helpful: helpfulVoters.has(user._id),
        resolved: row.resolved,
        createdAt: row.createdAt,
      });
    }
    const reactionMap=new Map<string,any>();
    const seenReactions=new Set<string>();
    for(const r of reactionRows){
      if(blockedIds.includes(r.userId))continue;
      const voterKey=`${r.targetId}|${r.emoji}|${r.userId}`;
      if(seenReactions.has(voterKey))continue;
      seenReactions.add(voterKey);
      const key=`${r.targetId}|${r.emoji}`;const cur=reactionMap.get(key)||{targetId:r.targetId,emoji:r.emoji,count:0};cur.count++;reactionMap.set(key,cur);
    }
    const reactionCounts=[...reactionMap.values()];
    const activityAll=[];
    for(const row of [...activityRows].reverse()){
      if(blockedIds.includes(row.userId))continue;
      activityAll.push({id:row._id,from:await nameFor(row.userId),fromUserId:row.userId,kind:row.kind,text:row.text,at:row.createdAt,reactions:reactionCounts.filter((r:any)=>r.targetId===row._id)});
    }
    const activity=activityAll.slice(-50);
    const notifications=[];
    for(const row of notificationRows){
      if(notifications.length>=30)break;
      // Blocked senders' notifications are hidden in this circle.
      if(blockedIds.includes(row.fromUserId))continue;
      notifications.push({id:row._id,from:await nameFor(row.fromUserId),fromUserId:row.fromUserId,kind:row.kind,text:row.text,at:row.createdAt,readAt:row.readAt??null});
    }
    // Streak days are counted in the student's timezone when the
    // client sends one, UTC otherwise. Consecutive days ending
    // today or yesterday; no silent gap allowance.
    const timeZone = args.timeZone ? cleanText(args.timeZone, 60, "Time zone", true) : "UTC";
    let dayKey: (at: number) => string;
    try {
      const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      dayKey = (at: number) => formatter.format(new Date(at));
      dayKey(Date.now());
    } catch {
      throw new ConvexError("Time zone is invalid");
    }
    const days = new Set(sessionRows.map((x: any) => dayKey(x.completedAt)));
    let streak = 0;
    let cursor = Date.now();
    if (!days.has(dayKey(cursor))) cursor -= 86_400_000;
    while (days.has(dayKey(cursor)) && streak <= 365) {
      streak++;
      cursor -= 86_400_000;
    }
    const myMember=memberRows.find((m:any)=>m.userId===user._id);
    // Shared material text goes only to members who chose the admin
    // material in their own setup, and to the admin. A block in
    // either direction between viewer and sharer also excludes it.
    // State stays visible so members know material exists and can
    // choose it; text, name, sharer and time do not leak to
    // "mine"/"change" members.
    const iAmAdmin = circle.ownerId === user._id || myMember?.role === "owner";
    let canSeeSharedMaterial = iAmAdmin || myMember?.materialChoice === "admin";
    if (canSeeSharedMaterial && circle.sharedMaterialBy && circle.sharedMaterialBy !== user._id) {
      if (blockedIds.includes(circle.sharedMaterialBy)) {
        canSeeSharedMaterial = false;
      } else if (await isBlockedInCircle(ctx, circle.sharedMaterialBy, user._id, circle._id)) {
        canSeeSharedMaterial = false;
      }
    }
    return {
      circle: {
        id: circle._id,
        code: circle.code,
        course: circle.course,
        topic: circle.topic,
        sharedTargetMinutes: circle.sharedTargetMinutes,
        intensity: circle.intensity,
        ownerId: circle.ownerId,
        createdAt: circle.createdAt,
        name: circle.name || "",
        capacity: circle.capacity ?? 12,
        pinnedAnnouncement: circle.pinnedAnnouncement || "",
        startTogetherAt: circle.startTogetherAt ?? null,
        startTogetherBy: circle.startTogetherBy ?? null,
        circleSessionId: circle.circleSessionId ?? null,
        circleSessionState: effectiveCircleSessionState(circle),
        circleSessionEndedAt: circle.circleSessionEndedAt ?? null,
        circleSessionEndedBy: circle.circleSessionEndedBy ?? null,
        sharedMaterialText: canSeeSharedMaterial ? (circle.sharedMaterialText ?? "") : "",
        sharedMaterialName: canSeeSharedMaterial ? (circle.sharedMaterialName ?? "") : "",
        sharedMaterialBy: canSeeSharedMaterial ? (circle.sharedMaterialBy ?? null) : null,
        sharedMaterialAt: canSeeSharedMaterial ? (circle.sharedMaterialAt ?? null) : null,
        sharedMaterialState: circle.sharedMaterialText ? "shared" : (circle.sharedMaterialState ?? "never"),
        updatedAt: circle.updatedAt,
        streak,
      },
      me:{id:user._id,isAdmin:circle.ownerId===user._id||myMember?.role==="owner",muted:Boolean(myMember?.muted),setup:{minutes:myMember?.personalMinutes??null,energy:myMember?.personalEnergy??null,intensity:myMember?.personalIntensity??null,materialChoice:myMember?.materialChoice??null,updatedAt:myMember?.personalSetupUpdatedAt??null}},
      members: members.filter((m:any)=>!blockedIds.includes(m.id)),
      messages: messages.slice(-50),
      resources,
      activity,
      notifications,
      reactionCounts,
      blockedIds,
      // Honest caps: lists are windows, not full history. counts are
      // what was returned; truncated says the window may hide more.
      counts: {
        members: members.filter((m:any)=>!blockedIds.includes(m.id)).length,
        messages: Math.min(messages.length, 50),
        resources: resources.length,
        activity: activity.length,
        notifications: notifications.length,
      },
      truncated: {
        messages: messageRows.length >= 200 || messages.length > 50,
        resources: resourceRows.length >= 200,
        activity: activityRows.length >= 200 || activityAll.length > 50,
        notifications: notificationRows.length >= 100,
        reactions: reactionRows.length >= 500,
        sessions: sessionRows.length >= 500,
      },
    };
  },
});

export const myCircles = query({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const memberships = await ctx.db
      .query("circleMembers")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id))
      .collect();
    const circles = [];
    for (const membership of memberships) {
      const circle = await ctx.db.get(membership.circleId);
      if (circle && !circle.archivedAt) {
        circles.push({
          id: circle._id,
          code: circle.code,
          course: circle.course,
          topic: circle.topic,
          role: membership.role,
          name: circle.name || "",
          capacity: circle.capacity ?? 12,
          sharedTargetMinutes: circle.sharedTargetMinutes,
          intensity: circle.intensity,
        });
      }
    }
    return circles;
  },
});

export const updateCircleSettings = mutation({
  args: {
    ...guestAuthArgs, code: v.string(), name: v.optional(v.string()), course: v.optional(v.string()),
    topic: v.optional(v.string()), sharedTargetMinutes: v.optional(v.number()), intensity: v.optional(v.string()),
    capacity: v.optional(v.number()), pinnedAnnouncement: v.optional(v.string()),
    shareMaterial: v.optional(v.boolean()), sharedMaterialText: v.optional(v.string()),
    sharedMaterialName: v.optional(v.string()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const now = Date.now();
    // Settings that change the sitting itself are locked while a
    // countdown or session is running. The pinned announcement can
    // still change; everything else waits until the admin ends it.
    const sessionState = effectiveCircleSessionState(circle, now);
    const changingSitting = ["name", "course", "topic", "sharedTargetMinutes", "intensity", "capacity", "shareMaterial", "sharedMaterialText", "sharedMaterialName"]
      .some((field) => args[field] !== undefined);
    if (changingSitting && sessionState !== "idle") {
      throw new ConvexError("End the circle session before changing circle settings");
    }
    const patch: any = { updatedAt: now };
    if (args.name !== undefined) patch.name = cleanText(args.name, 80, "Circle name");
    if (args.course !== undefined) patch.course = cleanText(args.course, 80, "Course");
    if (args.topic !== undefined) patch.topic = cleanText(args.topic, 100, "Topic");
    if (args.sharedTargetMinutes !== undefined) patch.sharedTargetMinutes = boundedInt(args.sharedTargetMinutes, 1, 480, "Shared target");
    if (args.intensity !== undefined) patch.intensity = cleanText(args.intensity, 40, "Intensity");
    if (args.capacity !== undefined) {
      patch.capacity = boundedInt(args.capacity, 2, 50, "Circle capacity");
      const memberCount = (await ctx.db.query("circleMembers")
        .withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect()).length;
      if (patch.capacity < memberCount) {
        throw new ConvexError(`Capacity cannot be below the ${memberCount} members already in this circle`);
      }
    }
    if (args.pinnedAnnouncement !== undefined) patch.pinnedAnnouncement = cleanLongText(args.pinnedAnnouncement, 300, "Announcement");
    let materialSharedNow = false;
    if (args.shareMaterial !== undefined) {
      if (args.shareMaterial) {
        // No text sent means keep the copy members already have. A
        // settings save must never silently reshare newer notes; the
        // client sends text only on an explicit share or replace.
        const text = args.sharedMaterialText === undefined
          ? (circle.sharedMaterialText || "")
          : cleanLongText(args.sharedMaterialText || "", 60000, "Shared material");
        if (text.trim().length < 120) throw new ConvexError("Add at least 120 characters of material before sharing it with the circle");
        materialSharedNow = text !== (circle.sharedMaterialText || "");
        patch.sharedMaterialText = text;
        // Keeping the shared copy keeps its name too, unless the
        // admin explicitly sends a new one. A settings save must not
        // silently rename the material to the default.
        patch.sharedMaterialName = args.sharedMaterialName !== undefined
          ? cleanText(args.sharedMaterialName, 180, "Shared material name") || "Admin material"
          : (circle.sharedMaterialName || "Admin material");
        patch.sharedMaterialBy = user._id;
        patch.sharedMaterialAt = materialSharedNow ? now : (circle.sharedMaterialAt ?? now);
        patch.sharedMaterialState = "shared";
      } else {
        patch.sharedMaterialText = null;
        patch.sharedMaterialName = null;
        patch.sharedMaterialBy = null;
        patch.sharedMaterialAt = null;
        patch.sharedMaterialState = "off";
      }
    }
    await ctx.db.patch(circle._id, patch);
    await addActivity(ctx, circle._id, user._id, "settings", "updated circle settings");
    if (materialSharedNow) {
      const text = `${user.name || "The admin"} shared material for the circle session.`;
      await ctx.db.insert("messages", { circleId: circle._id, userId: user._id, kind: "system", text, createdAt: now });
      await notifyCircleMembers(ctx, circle, user, "material-shared", text, false);
      await addActivity(ctx, circle._id, user._id, "material-shared", text);
    }
    return patch;
  },
});

export const updateMyCircleSetup = mutation({
  args: {
    ...guestAuthArgs, code: v.string(), minutes: v.number(), energy: v.number(),
    intensity: v.string(), materialChoice: v.union(v.literal("mine"), v.literal("admin"), v.literal("change")),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    const mine = await requireMembership(ctx, circle._id, user._id);
    const intensity = cleanText(args.intensity, 40, "Intensity", true);
    if (!["gentle", "steady", "deep", "light"].includes(intensity)) throw new ConvexError("Choose gentle, steady or deep intensity");
    const now = Date.now();
    const setup = {
      personalMinutes: boundedInt(args.minutes, 1, 480, "Personal minutes"),
      personalEnergy: boundedInt(args.energy, 1, 5, "Personal energy"),
      personalIntensity: intensity,
      materialChoice: args.materialChoice,
      personalSetupUpdatedAt: now,
      lastSeenAt: now,
    };
    await ctx.db.patch(mine._id, setup);
    return { setup: { minutes: setup.personalMinutes, energy: setup.personalEnergy, intensity, materialChoice: args.materialChoice, updatedAt: now } };
  },
});
export const resetCode = mutation({
  args: { ...guestAuthArgs, code: v.string(), newCode: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const newCode = cleanCode(args.newCode);
    if (newCode === circle.code) return { code: newCode };
    await assertCodeAvailable(ctx, newCode, circle._id);
    await ctx.db.patch(circle._id, {
      previousCode: circle.code,
      previousCodeExpiresAt: Date.now() + PREVIOUS_CODE_GRACE_MS,
      code: newCode,
      updatedAt: Date.now(),
    });
    await addActivity(ctx, circle._id, user._id, "settings", "reset the invite code");
    return { code: newCode };
  },
});
export const transferAdmin = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users")},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);const target=await requireMembership(ctx,circle._id,args.targetUserId);const mine=await requireMembership(ctx,circle._id,user._id);await ctx.db.patch(target._id,{role:"owner"});if(target._id!==mine._id)await ctx.db.patch(mine._id,{role:"member"});await ctx.db.patch(circle._id,{ownerId:args.targetUserId,updatedAt:Date.now()});await addActivity(ctx,circle._id,user._id,"admin","transferred admin");return{ownerId:args.targetUserId};}});
export const removeMember = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users")},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);if(args.targetUserId===circle.ownerId)throw new ConvexError("Transfer admin before removing the admin");const target=await requireMembership(ctx,circle._id,args.targetUserId);const targetUser=await ctx.db.get(args.targetUserId);const now=Date.now();const text=`${targetUser?.name || "A member"} was removed from the circle.`;await ctx.db.insert("notifications",{circleId:circle._id,fromUserId:user._id,toUserId:args.targetUserId,kind:"member-removed",text:`${user.name || "The admin"} removed you from this circle.`,createdAt:now});await notifyCircleMembers(ctx,circle,targetUser || user,"member-left",text,false);await addActivity(ctx,circle._id,user._id,"admin",text);await ctx.db.delete(target._id);const pres=await ctx.db.query("presence").withIndex("by_circleId_and_userId",(q:any)=>q.eq("circleId",circle._id).eq("userId",args.targetUserId)).unique();if(pres)await ctx.db.delete(pres._id);return{removed:true};}});
// Full cleanup of circle-scoped content. The archived circle row
// stays as a tombstone so deleted/removed notices can resolve, and
// members' own session history stays theirs; everything that only
// existed inside the circle is deleted.
async function cleanupCircleContent(ctx: any, circleId: string) {
  const resources = await ctx.db.query("resources").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
  for (const resource of resources) {
    const marks = await ctx.db.query("resourceMarks").withIndex("by_resourceId", (q: any) => q.eq("resourceId", resource._id)).collect();
    for (const mark of marks) await ctx.db.delete(mark._id);
    await ctx.db.delete(resource._id);
  }
  for (const [table, index] of [
    ["messages", "by_circleId"],
    ["activity", "by_circleId_and_createdAt"],
    ["reactions", "by_circleId_and_createdAt"],
    ["reports", "by_circleId_and_createdAt"],
    ["notifications", "by_circleId_and_createdAt"],
    ["blocks", "by_circleId"],
  ] as const) {
    const rows = await ctx.db.query(table).withIndex(index, (q: any) => q.eq("circleId", circleId)).collect();
    for (const row of rows) await ctx.db.delete(row._id);
  }
}

export const leaveCircle = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    const mine = await requireMembership(ctx, circle._id, user._id);
    const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
    if (circle.ownerId === user._id && members.length > 1) throw new ConvexError("Transfer admin before leaving");
    const text = `${user.name || "A student"} left the circle.`;
    if (members.length <= 1) {
      // Last member out: archive with full content cleanup.
      await cleanupCircleContent(ctx, circle._id);
      await ctx.db.delete(mine._id);
      const pres = await ctx.db.query("presence").withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id)).unique();
      if (pres) await ctx.db.delete(pres._id);
      await ctx.db.patch(circle._id, {
        archivedAt: Date.now(), updatedAt: Date.now(),
        startTogetherAt: null, startTogetherBy: null, circleSessionId: null, circleSessionState: "ended",
        sharedMaterialText: null, sharedMaterialName: null, sharedMaterialBy: null, sharedMaterialAt: null, sharedMaterialState: "off",
      });
      return { left: true };
    }
    await notifyCircleMembers(ctx, circle, user, "member-left", text, false);
    await ctx.db.insert("messages", { circleId: circle._id, userId: user._id, kind: "system", text, createdAt: Date.now() });
    await addActivity(ctx, circle._id, user._id, "left", text);
    await ctx.db.delete(mine._id);
    const pres = await ctx.db.query("presence").withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id)).unique();
    if (pres) await ctx.db.delete(pres._id);
    return { left: true };
  },
});

export const deleteCircle = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const now = Date.now();
    // Clean content first, then send the terminal notice (the one
    // notification that survives), then remove members/presence.
    await cleanupCircleContent(ctx, circle._id);
    await notifyCircleMembers(ctx, circle, user, "circle-deleted", `${user.name || "The admin"} deleted this circle.`, false);
    const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
    for (const member of members) await ctx.db.delete(member._id);
    const presenceRows = await ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
    for (const row of presenceRows) await ctx.db.delete(row._id);
    await ctx.db.patch(circle._id, {
      archivedAt: now, startTogetherAt: null, startTogetherBy: null, circleSessionId: null,
      circleSessionState: "ended", circleSessionEndedAt: now, circleSessionEndedBy: user._id,
      sharedMaterialText: null, sharedMaterialName: null, sharedMaterialBy: null, sharedMaterialAt: null,
      sharedMaterialState: "off", updatedAt: now,
    });
    return { deleted: true };
  },
});
export const setMuted = mutation({args:{...guestAuthArgs,code:v.string(),muted:v.boolean()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));const mine=await requireMembership(ctx,circle._id,user._id);await ctx.db.patch(mine._id,{muted:args.muted,lastSeenAt:Date.now()});return{muted:args.muted};}});
// Marking read must also work for terminal notices: after a circle is
// deleted or a member is removed, that person is no longer a member
// and the circle may be archived, but their own notifications for
// that circle are still theirs to clear. Ownership of the rows is
// the check, not current membership.
export const markNotificationsRead = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code), true, true);
    const rows = await ctx.db.query("notifications")
      .withIndex("by_toUserId_and_circleId_and_createdAt", (q: any) => q.eq("toUserId", user._id).eq("circleId", circle._id))
      .collect();
    const now = Date.now();
    let count = 0;
    for (const row of rows) {
      if (!row.readAt) { await ctx.db.patch(row._id, { readAt: now }); count++; }
    }
    return { count };
  },
});
export const markNotificationRead = mutation({
  args: { ...guestAuthArgs, code: v.string(), notificationId: v.id("notifications") },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code), true, true);
    const row = await ctx.db.get(args.notificationId);
    if (!row || row.circleId !== circle._id || row.toUserId !== user._id) {
      throw new ConvexError("Notification not found");
    }
    if (!row.readAt) await ctx.db.patch(row._id, { readAt: Date.now() });
    return { read: true };
  },
});
export const startTogether = mutation({
  args: { ...guestAuthArgs, code: v.string(), delaySeconds: v.number() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const now = Date.now();
    const state = effectiveCircleSessionState(circle, now);
    if (state === "countdown") throw new ConvexError("A countdown is already running");
    if (state === "active") throw new ConvexError("The circle session is already active. End it before starting again");
    const delay = boundedInt(args.delaySeconds, 5, 60, "Countdown");
    const at = now + delay * 1000;
    const circleSessionId = `${circle._id}-${now}`;
    await ctx.db.patch(circle._id, {
      startTogetherAt: at, startTogetherBy: user._id, circleSessionId,
      circleSessionState: "countdown", circleSessionEndedAt: null, circleSessionEndedBy: null,
      updatedAt: now,
    });
    const text = `${user.name || "The admin"} is starting the circle session in ${delay} seconds.`;
    await ctx.db.insert("messages", { circleId: circle._id, userId: user._id, kind: "system", text, createdAt: now });
    await notifyCircleMembers(ctx, circle, user, "start-together", text, false);
    await addActivity(ctx, circle._id, user._id, "started", text);
    const presenceRows = await ctx.db.query("presence").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
    for (const row of presenceRows) await ctx.db.patch(row._id, { status: "ready", progress: 0, updatedAt: now });
    return { startTogetherAt: at, circleSessionId, circleSessionState: "countdown" };
  },
});
export const cancelStartTogether = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    if (effectiveCircleSessionState(circle) !== "countdown") throw new ConvexError("There is no countdown to cancel");
    const now = Date.now();
    await ctx.db.patch(circle._id, {
      startTogetherAt: null, startTogetherBy: null, circleSessionId: null,
      circleSessionState: "idle", updatedAt: now,
    });
    const text = `${user.name || "The admin"} cancelled the start countdown.`;
    await ctx.db.insert("messages", { circleId: circle._id, userId: user._id, kind: "system", text, createdAt: now });
    await notifyCircleMembers(ctx, circle, user, "start-cancelled", text, false);
    await addActivity(ctx, circle._id, user._id, "start-cancelled", text);
    return { cancelled: true };
  },
});
export const endCircleSession = mutation({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    if (effectiveCircleSessionState(circle) === "idle") {
      return { ended: true, alreadyIdle: true, endedAt: circle.circleSessionEndedAt ?? null };
    }
    return endCircleSessionInternal(ctx, circle, user, "admin-ended");
  },
});
// Only the reaction buttons the product shows. Arbitrary text is not
// a reaction.
export const REACTION_EMOJIS = ["\u{1F525}", "\u{1F44F}", "\u{1F4AA}", "\u2764\uFE0F", "\u2764", "\u{1F44D}", "\u{1F389}", "\u{1F64C}"];

export const react = mutation({
  args: { ...guestAuthArgs, code: v.string(), targetType: v.string(), targetId: v.string(), emoji: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireMembership(ctx, circle._id, user._id);
    const emoji = String(args.emoji || "").trim();
    if (!REACTION_EMOJIS.includes(emoji)) throw new ConvexError("That reaction is not available");
    const targetType = cleanText(args.targetType, 30, "Target type", true);
    if (!["activity", "message", "resource"].includes(targetType)) {
      throw new ConvexError("That reaction target is not available");
    }
    const targetId = cleanText(args.targetId, 100, "Target", true);
    // The target must exist in this circle. A made-up id, or an id
    // from another circle, is not reactable.
    let target: any = null;
    try { target = await ctx.db.get(targetId); } catch { target = null; }
    if (!target || target.circleId !== circle._id) throw new ConvexError("That item was not found in this circle");
    const targetOwnerId = target.userId ?? target.ownerId;
    const now = Date.now();
    const mine = (await ctx.db.query("reactions")
      .withIndex("by_circleId_and_userId_and_targetId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id).eq("targetId", targetId))
      .collect()).filter((row: any) => row.emoji === emoji);
    if (mine.length) {
      // Toggle off, and clear any duplicate rows for the same reaction.
      for (const row of mine) await ctx.db.delete(row._id);
      return { active: false };
    }
    if (targetOwnerId === user._id) throw new ConvexError("You cannot react to your own post");
    if (targetOwnerId) {
      if (await isBlockedInCircle(ctx, user._id, targetOwnerId, circle._id)
        || await isBlockedInCircle(ctx, targetOwnerId, user._id, circle._id)) {
        throw new ConvexError("That item was not found in this circle");
      }
    }
    const recent = await ctx.db.query("reactions")
      .withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id).gt("createdAt", now - 60_000))
      .take(31);
    if (recent.length >= 30) throw new ConvexError("Too many reactions. Wait a moment.");
    await ctx.db.insert("reactions", { circleId: circle._id, userId: user._id, targetType, targetId, emoji, createdAt: now });
    return { active: true };
  },
});

export const reportMember = mutation({
  args: { ...guestAuthArgs, code: v.string(), targetUserId: v.id("users"), reason: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireMembership(ctx, circle._id, user._id);
    if (args.targetUserId === user._id) throw new ConvexError("You cannot report yourself");
    await requireMembership(ctx, circle._id, args.targetUserId);
    const reason = cleanLongText(args.reason, 300, "Report reason");
    if (!reason) throw new ConvexError("Report reason is required");
    const now = Date.now();
    // One open report per reporter and member per circle per day:
    // repeats return the same result without piling up rows.
    const existing = await ctx.db.query("reports")
      .withIndex("by_circleId_and_reporterId_and_reportedUserId", (q: any) =>
        q.eq("circleId", circle._id).eq("reporterId", user._id).eq("reportedUserId", args.targetUserId))
      .collect();
    if (existing.some((row: any) => row.createdAt > now - 86_400_000)) {
      return { reported: true, duplicate: true };
    }
    const recent = await ctx.db.query("reports")
      .withIndex("by_reporterId_and_createdAt", (q: any) => q.eq("reporterId", user._id).gt("createdAt", now - 3_600_000))
      .take(11);
    if (recent.length >= 10) throw new ConvexError("Too many reports. Wait a moment.");
    await ctx.db.insert("reports", { circleId: circle._id, reporterId: user._id, reportedUserId: args.targetUserId, reason, createdAt: now });
    return { reported: true, duplicate: false };
  },
});

export const blockMember = mutation({
  args: { ...guestAuthArgs, code: v.string(), targetUserId: v.id("users"), blocked: v.boolean() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireMembership(ctx, circle._id, user._id);
    if (args.targetUserId === user._id) throw new ConvexError("You cannot block yourself");
    // Blocking needs a real member of this circle. Unblocking stays
    // possible even after they leave, so nobody is stuck with a block
    // they cannot undo.
    if (args.blocked) await requireMembership(ctx, circle._id, args.targetUserId);
    const allExisting = await ctx.db.query("blocks")
      .withIndex("by_blockerId_and_blockedUserId", (q: any) => q.eq("blockerId", user._id).eq("blockedUserId", args.targetUserId))
      .collect();
    // This circle's block, plus any legacy global block.
    const existing = allExisting.filter((row: any) => !row.circleId || row.circleId === circle._id);
    const now = Date.now();
    if (args.blocked) {
      if (!existing.length) {
        const recent = await ctx.db.query("blocks")
          .withIndex("by_blockerId_and_createdAt", (q: any) => q.eq("blockerId", user._id).gt("createdAt", now - 3_600_000))
          .take(21);
        if (recent.length >= 20) throw new ConvexError("Too many blocks. Wait a moment.");
        await ctx.db.insert("blocks", { blockerId: user._id, blockedUserId: args.targetUserId, circleId: circle._id, createdAt: now });
      } else {
        // Dedupe within this circle's scope: keep one row.
        for (const row of existing.slice(1)) await ctx.db.delete(row._id);
      }
    } else {
      // Unblocking here clears this circle's block and any legacy
      // global block, so the person is actually unblocked.
      for (const row of existing) await ctx.db.delete(row._id);
    }
    return { blocked: args.blocked };
  },
});

// Admin-only report list for this circle. Reporters are named to the
// admin; reports are never shown to ordinary members.
export const getReports = query({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const rows = await ctx.db.query("reports")
      .withIndex("by_circleId_and_createdAt", (q: any) => q.eq("circleId", circle._id))
      .order("desc").take(50);
    const reports = [];
    for (const row of rows) {
      const reporter = await ctx.db.get(row.reporterId);
      const reported = await ctx.db.get(row.reportedUserId);
      reports.push({
        id: row._id,
        reporterId: row.reporterId,
        reporter: reporter?.name ?? "Student",
        reportedUserId: row.reportedUserId,
        reported: reported?.name ?? "Student",
        reason: row.reason,
        at: row.createdAt,
      });
    }
    return { reports, truncated: rows.length >= 50 };
  },
});

// Unblock without needing a circle code or current membership, so a
// block can always be undone after leaving or being removed.
export const unblockMember = mutation({
  args: { ...guestAuthArgs, targetUserId: v.id("users"), code: v.optional(v.string()) },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    if (args.targetUserId === user._id) throw new ConvexError("You cannot block yourself");
    let circleId: string | null = null;
    if (args.code) {
      const circle = await circleByCode(ctx, cleanCode(args.code), true, true);
      circleId = circle._id;
    }
    const rows = await ctx.db.query("blocks")
      .withIndex("by_blockerId_and_blockedUserId", (q: any) => q.eq("blockerId", user._id).eq("blockedUserId", args.targetUserId))
      .collect();
    let removed = 0;
    for (const row of rows) {
      if (!circleId || !row.circleId || row.circleId === circleId) {
        await ctx.db.delete(row._id);
        removed++;
      }
    }
    return { blocked: false, removed };
  },
});

export const myBlocks = query({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const rows = await ctx.db.query("blocks")
      .withIndex("by_blockerId", (q: any) => q.eq("blockerId", user._id))
      .collect();
    const blocks = [];
    for (const row of rows.slice(0, 100)) {
      const blocked = await ctx.db.get(row.blockedUserId);
      const circle = row.circleId ? await ctx.db.get(row.circleId) : null;
      blocks.push({
        id: row._id,
        blockedUserId: row.blockedUserId,
        name: blocked?.name ?? "Student",
        circleId: row.circleId ?? null,
        code: circle?.code ?? null,
        createdAt: row.createdAt,
      });
    }
    return { blocks, truncated: rows.length > 100 };
  },
});
