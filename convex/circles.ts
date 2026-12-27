import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guestAuthArgs, requireMembership, requireUser } from "./lib/auth";
import { boundedInt, cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { messageKind, presenceStatus } from "./schema";

async function circleByCode(ctx: any, code: string, allowPrevious = true, allowArchived = false) {
  let circle = await ctx.db
    .query("circles")
    .withIndex("by_code", (q: any) => q.eq("code", code))
    .unique();
  if (!circle && allowPrevious) {
    circle = await ctx.db
      .query("circles")
      .withIndex("by_previousCode", (q: any) => q.eq("previousCode", code))
      .unique();
  }
  if (!circle || (circle.archivedAt && !allowArchived)) throw new ConvexError("Circle code was not found");
  return circle;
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
    lastSeenAt: now,
    updatedAt: now,
  };
  if (existing) await ctx.db.patch(existing._id, values);
  else await ctx.db.insert("presence", { circleId: circle._id, userId: user._id, ...values });
  return values;
}

export async function addActivity(ctx:any,circleId:any,userId:any,kind:string,text:string){await ctx.db.insert("activity",{circleId,userId,kind,text:cleanText(text,220,"Activity"),createdAt:Date.now()});}
async function requireAdmin(ctx:any,circle:any,user:any){const m=await requireMembership(ctx,circle._id,user._id);if(circle.ownerId!==user._id&&m.role!=="owner")throw new ConvexError("Only the circle admin can do that");return m;}
async function joinInternal(ctx: any, circle: any, user: any, role: "owner" | "member") {
  const now = Date.now();
  const existing = await ctx.db
    .query("circleMembers")
    .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
    .unique();
  if (existing) {
    await ctx.db.patch(existing._id, { lastSeenAt: now });
  } else {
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
    const existing = await ctx.db.query("circles").withIndex("by_code", (q: any) => q.eq("code", code)).unique();
    if (existing && !existing.archivedAt) throw new ConvexError("That room code is already in use. Try again.");
    const now = Date.now();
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
    await ctx.db.patch(user._id, { lastSeenAt: now, updatedAt: now });
    const presence = await upsertPresence(ctx, circle, user, args);
    return { ...presence, stale: false, code: circle.code, circleSessionState: effectiveCircleSessionState(circle, now), startTogetherAt: circle.startTogetherAt ?? null, circleSessionEndedAt: circle.circleSessionEndedAt ?? null };
  },
});

export const sendMessage = mutation({
  args: { ...guestAuthArgs, code: v.string(), kind: messageKind, text: v.string(), targetUserId: v.optional(v.id("users")) },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireMembership(ctx, circle._id, user._id);
    const text = cleanLongText(args.text, 500, "Message");
    if (!text) throw new ConvexError("Message is required");
    const now = Date.now();
    const recent = await ctx.db
      .query("messages")
      .withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id).gt("createdAt", now - 60_000))
      .take(21);
    if (recent.length >= 20) throw new ConvexError("Too many messages. Wait a moment.");
    let targetMember=null;
    if(args.targetUserId){targetMember=await requireMembership(ctx,circle._id,args.targetUserId);
      const blocked=await ctx.db.query("blocks").withIndex("by_blockerId_and_blockedUserId",(q:any)=>q.eq("blockerId",args.targetUserId).eq("blockedUserId",user._id)).unique();
      if(blocked)throw new ConvexError("That member is not receiving nudges from you");
      if((args.kind==="nudge"||args.kind==="encourage")){
        const recentNotes=await ctx.db.query("notifications").withIndex("by_fromUserId_and_createdAt",(q:any)=>q.eq("fromUserId",user._id).gt("createdAt",now-300000)).collect();
        if(recentNotes.filter((n:any)=>n.toUserId===args.targetUserId&&n.kind===args.kind).length>=3)throw new ConvexError("Give them a moment before sending another one");
      }
    }
    const id = await ctx.db.insert("messages", {circleId:circle._id,userId:user._id,kind:args.kind,text,...(args.targetUserId?{targetUserId:args.targetUserId}:{}),createdAt:now});
    if(args.targetUserId&&(args.kind==="nudge"||args.kind==="encourage")&&!targetMember?.muted){
      await ctx.db.insert("notifications",{circleId:circle._id,fromUserId:user._id,toUserId:args.targetUserId,kind:args.kind,text,createdAt:now});
    }
    await addActivity(ctx,circle._id,user._id,args.kind,text);
    await upsertPresence(ctx, circle, user);
    return { id, createdAt: now };
  },
});

export const getCircle = query({
  args: { ...guestAuthArgs, code: v.string() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code), true, true);
    const membership = await ctx.db.query("circleMembers")
      .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circle._id).eq("userId", user._id))
      .unique();
    if (!membership || circle.archivedAt) {
      const terminalRows = await ctx.db.query("notifications")
        .withIndex("by_toUserId_and_createdAt", (q: any) => q.eq("toUserId", user._id))
        .order("desc").take(30);
      const terminal = terminalRows.filter((n: any) => n.circleId === circle._id && ["circle-deleted", "member-removed"].includes(n.kind));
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
      ctx.db.query("messages").withIndex("by_circleId_and_createdAt", (q: any) => q.eq("circleId", circle._id)).order("desc").take(50),
      ctx.db.query("resources").withIndex("by_circleId_and_createdAt", (q: any) => q.eq("circleId", circle._id)).order("desc").take(50),
      ctx.db.query("activity").withIndex("by_circleId_and_createdAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(50),
      ctx.db.query("notifications").withIndex("by_toUserId_and_createdAt",(q:any)=>q.eq("toUserId",user._id)).order("desc").take(30),
      ctx.db.query("reactions").withIndex("by_circleId_and_createdAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(200),
      ctx.db.query("blocks").withIndex("by_blockerId",(q:any)=>q.eq("blockerId",user._id)).collect(),
      ctx.db.query("sessions").withIndex("by_circleId_and_completedAt",(q:any)=>q.eq("circleId",circle._id)).order("desc").take(200),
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
          status: !presence ? "away" : Date.now()-presence.lastSeenAt>300000 && presence.status!=="finished" ? "away" : Date.now()-presence.lastSeenAt>90000 && presence.status!=="finished" ? "idle" : presence.status==="idle"||presence.status==="away" ? "ready" : presence.status,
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
    const messages = [];
    for (const row of [...messageRows].reverse()) {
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
      resources.push({
        id: row._id,
        kind: row.kind,
        title: row.title,
        topic: row.topic,
        body: row.body ?? "",
        by: await nameFor(row.ownerId),
        ownerId: row.ownerId,
        helpfulCount: row.helpfulCount,
        resolved: row.resolved,
        createdAt: row.createdAt,
      });
    }
    const blockedIds=blockRows.map((b:any)=>b.blockedUserId);
    const reactionMap=new Map<string,any>();
    for(const r of reactionRows){const key=`${r.targetId}|${r.emoji}`;const cur=reactionMap.get(key)||{targetId:r.targetId,emoji:r.emoji,count:0};cur.count++;reactionMap.set(key,cur);}
    const reactionCounts=[...reactionMap.values()];
    const activity=[]; for(const row of [...activityRows].reverse()) activity.push({id:row._id,from:await nameFor(row.userId),fromUserId:row.userId,kind:row.kind,text:row.text,at:row.createdAt,reactions:reactionCounts.filter((r:any)=>r.targetId===row._id)});
    const notifications=[]; for(const row of notificationRows.filter((n:any)=>n.circleId===circle._id)) notifications.push({id:row._id,from:await nameFor(row.fromUserId),fromUserId:row.fromUserId,kind:row.kind,text:row.text,at:row.createdAt,readAt:row.readAt??null});
    const days=new Set(sessionRows.map((x:any)=>new Date(x.completedAt).toDateString())); let streak=0; const cursor=new Date(); let misses=0;
    if(!days.has(cursor.toDateString()))cursor.setDate(cursor.getDate()-1);
    while(true){if(days.has(cursor.toDateString())){streak++;misses=0;}else{misses++;if(misses>1||streak===0)break;}cursor.setDate(cursor.getDate()-1);if(streak>365)break;}
    const myMember=memberRows.find((m:any)=>m.userId===user._id);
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
        sharedMaterialText: circle.sharedMaterialText ?? "",
        sharedMaterialName: circle.sharedMaterialName ?? "",
        sharedMaterialBy: circle.sharedMaterialBy ?? null,
        sharedMaterialAt: circle.sharedMaterialAt ?? null,
        sharedMaterialState: circle.sharedMaterialText ? "shared" : (circle.sharedMaterialState ?? "never"),
        updatedAt: circle.updatedAt,
        streak,
      },
      me:{id:user._id,isAdmin:circle.ownerId===user._id||myMember?.role==="owner",muted:Boolean(myMember?.muted),setup:{minutes:myMember?.personalMinutes??null,energy:myMember?.personalEnergy??null,intensity:myMember?.personalIntensity??null,materialChoice:myMember?.materialChoice??null,updatedAt:myMember?.personalSetupUpdatedAt??null}},
      members: members.filter((m:any)=>!blockedIds.includes(m.id)),
      messages: messages.filter((m:any)=>!blockedIds.includes(m.fromUserId)),
      resources,
      activity: activity.filter((a:any)=>!blockedIds.includes(a.fromUserId)),
      notifications,
      reactionCounts,
      blockedIds,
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
    const patch: any = { updatedAt: now };
    if (args.name !== undefined) patch.name = cleanText(args.name, 80, "Circle name");
    if (args.course !== undefined) patch.course = cleanText(args.course, 80, "Course");
    if (args.topic !== undefined) patch.topic = cleanText(args.topic, 100, "Topic");
    if (args.sharedTargetMinutes !== undefined) patch.sharedTargetMinutes = boundedInt(args.sharedTargetMinutes, 1, 480, "Shared target");
    if (args.intensity !== undefined) patch.intensity = cleanText(args.intensity, 40, "Intensity");
    if (args.capacity !== undefined) patch.capacity = boundedInt(args.capacity, 2, 50, "Circle capacity");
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
        patch.sharedMaterialName = cleanText(args.sharedMaterialName || "Admin material", 180, "Shared material name");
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
export const resetCode = mutation({args:{...guestAuthArgs,code:v.string(),newCode:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);const newCode=cleanCode(args.newCode);const existing=await ctx.db.query("circles").withIndex("by_code",(q:any)=>q.eq("code",newCode)).unique();if(existing&&existing._id!==circle._id&&!existing.archivedAt)throw new ConvexError("That room code is already in use. Try again.");await ctx.db.patch(circle._id,{previousCode:circle.code,code:newCode,updatedAt:Date.now()});await addActivity(ctx,circle._id,user._id,"settings","reset the invite code");return{code:newCode};}});
export const transferAdmin = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users")},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);const target=await requireMembership(ctx,circle._id,args.targetUserId);const mine=await requireMembership(ctx,circle._id,user._id);await ctx.db.patch(target._id,{role:"owner"});if(target._id!==mine._id)await ctx.db.patch(mine._id,{role:"member"});await ctx.db.patch(circle._id,{ownerId:args.targetUserId,updatedAt:Date.now()});await addActivity(ctx,circle._id,user._id,"admin","transferred admin");return{ownerId:args.targetUserId};}});
export const removeMember = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users")},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);if(args.targetUserId===circle.ownerId)throw new ConvexError("Transfer admin before removing the admin");const target=await requireMembership(ctx,circle._id,args.targetUserId);const targetUser=await ctx.db.get(args.targetUserId);const now=Date.now();const text=`${targetUser?.name || "A member"} was removed from the circle.`;await ctx.db.insert("notifications",{circleId:circle._id,fromUserId:user._id,toUserId:args.targetUserId,kind:"member-removed",text:`${user.name || "The admin"} removed you from this circle.`,createdAt:now});await notifyCircleMembers(ctx,circle,targetUser || user,"member-left",text,false);await addActivity(ctx,circle._id,user._id,"admin",text);await ctx.db.delete(target._id);const pres=await ctx.db.query("presence").withIndex("by_circleId_and_userId",(q:any)=>q.eq("circleId",circle._id).eq("userId",args.targetUserId)).unique();if(pres)await ctx.db.delete(pres._id);return{removed:true};}});
export const leaveCircle = mutation({args:{...guestAuthArgs,code:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));const mine=await requireMembership(ctx,circle._id,user._id);const members=await ctx.db.query("circleMembers").withIndex("by_circleId",(q:any)=>q.eq("circleId",circle._id)).collect();if(circle.ownerId===user._id&&members.length>1)throw new ConvexError("Transfer admin before leaving");const text=`${user.name || "A student"} left the circle.`;await notifyCircleMembers(ctx,circle,user,"member-left",text,false);await ctx.db.insert("messages",{circleId:circle._id,userId:user._id,kind:"system",text,createdAt:Date.now()});await addActivity(ctx,circle._id,user._id,"left",text);await ctx.db.delete(mine._id);const pres=await ctx.db.query("presence").withIndex("by_circleId_and_userId",(q:any)=>q.eq("circleId",circle._id).eq("userId",user._id)).unique();if(pres)await ctx.db.delete(pres._id);if(members.length<=1)await ctx.db.patch(circle._id,{archivedAt:Date.now(),updatedAt:Date.now(),sharedMaterialText:null,sharedMaterialName:null,sharedMaterialBy:null,sharedMaterialAt:null,sharedMaterialState:"off"});return{left:true};}});
export const deleteCircle = mutation({args:{...guestAuthArgs,code:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireAdmin(ctx,circle,user);const now=Date.now();await notifyCircleMembers(ctx,circle,user,"circle-deleted",`${user.name || "The admin"} deleted this circle.`,false);const members=await ctx.db.query("circleMembers").withIndex("by_circleId",(q:any)=>q.eq("circleId",circle._id)).collect();for(const member of members)await ctx.db.delete(member._id);const presenceRows=await ctx.db.query("presence").withIndex("by_circleId",(q:any)=>q.eq("circleId",circle._id)).collect();for(const row of presenceRows)await ctx.db.delete(row._id);await ctx.db.patch(circle._id,{archivedAt:now,startTogetherAt:null,startTogetherBy:null,circleSessionId:null,circleSessionState:"ended",circleSessionEndedAt:now,circleSessionEndedBy:user._id,sharedMaterialText:null,sharedMaterialName:null,sharedMaterialBy:null,sharedMaterialAt:null,sharedMaterialState:"off",updatedAt:now});return{deleted:true};}});
export const setMuted = mutation({args:{...guestAuthArgs,code:v.string(),muted:v.boolean()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));const mine=await requireMembership(ctx,circle._id,user._id);await ctx.db.patch(mine._id,{muted:args.muted,lastSeenAt:Date.now()});return{muted:args.muted};}});
export const markNotificationsRead = mutation({args:{...guestAuthArgs,code:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireMembership(ctx,circle._id,user._id);const rows=await ctx.db.query("notifications").withIndex("by_toUserId_and_createdAt",(q:any)=>q.eq("toUserId",user._id)).collect();let count=0;for(const row of rows)if(row.circleId===circle._id&&!row.readAt){await ctx.db.patch(row._id,{readAt:Date.now()});count++;}return{count};}});
export const markNotificationRead = mutation({args:{...guestAuthArgs,code:v.string(),notificationId:v.id("notifications")},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireMembership(ctx,circle._id,user._id);const row=await ctx.db.get(args.notificationId);if(!row||row.circleId!==circle._id||row.toUserId!==user._id)throw new ConvexError("Notification not found");if(!row.readAt)await ctx.db.patch(row._id,{readAt:Date.now()});return{read:true};}});
export const startTogether = mutation({
  args: { ...guestAuthArgs, code: v.string(), delaySeconds: v.number() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = await circleByCode(ctx, cleanCode(args.code));
    await requireAdmin(ctx, circle, user);
    const now = Date.now();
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
export const react = mutation({args:{...guestAuthArgs,code:v.string(),targetType:v.string(),targetId:v.string(),emoji:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireMembership(ctx,circle._id,user._id);const emoji=cleanText(args.emoji,8,"Reaction",true);const existing=(await ctx.db.query("reactions").withIndex("by_circleId_and_targetId",(q:any)=>q.eq("circleId",circle._id).eq("targetId",args.targetId)).collect()).find((r:any)=>r.userId===user._id&&r.emoji===emoji);if(existing){await ctx.db.delete(existing._id);return{active:false};}await ctx.db.insert("reactions",{circleId:circle._id,userId:user._id,targetType:cleanText(args.targetType,30,"Target type"),targetId:cleanText(args.targetId,100,"Target",true),emoji,createdAt:Date.now()});return{active:true};}});
export const reportMember = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users"),reason:v.string()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireMembership(ctx,circle._id,user._id);await requireMembership(ctx,circle._id,args.targetUserId);await ctx.db.insert("reports",{circleId:circle._id,reporterId:user._id,reportedUserId:args.targetUserId,reason:cleanLongText(args.reason,300,"Report reason")||"Reported from circle",createdAt:Date.now()});return{reported:true};}});
export const blockMember = mutation({args:{...guestAuthArgs,code:v.string(),targetUserId:v.id("users"),blocked:v.boolean()},handler:async(ctx:any,args:any)=>{const user=await requireUser(ctx,args);const circle=await circleByCode(ctx,cleanCode(args.code));await requireMembership(ctx,circle._id,user._id);const existing=await ctx.db.query("blocks").withIndex("by_blockerId_and_blockedUserId",(q:any)=>q.eq("blockerId",user._id).eq("blockedUserId",args.targetUserId)).unique();if(args.blocked&&!existing)await ctx.db.insert("blocks",{blockerId:user._id,blockedUserId:args.targetUserId,createdAt:Date.now()});if(!args.blocked&&existing)await ctx.db.delete(existing._id);return{blocked:args.blocked};}});
