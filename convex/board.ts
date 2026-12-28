import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { guestAuthArgs, requireMembership, requireUser } from "./lib/auth";
import { cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { resourceKind } from "./schema";
import { addActivity, circleByCode, isBlockedInCircle } from "./circles";

// Board posts follow the same code rules as the rest of the circle:
// the previous code still works for existing members after a reset,
// archived circles are gone, and code collisions resolve to the
// active circle instead of crashing on a duplicate.
async function circleForMember(ctx: any, code: string, userId: string) {
  const circle = await circleByCode(ctx, cleanCode(code));
  await requireMembership(ctx, circle._id, userId);
  return circle;
}

// Helpful count is always derived from the marks, one vote per
// member. Duplicate mark rows are removed as they are found, so the
// stored counter can be repaired from the marks at any time.
async function helpfulState(ctx: any, resourceId: string, userId: string) {
  const marks = await ctx.db
    .query("resourceMarks")
    .withIndex("by_resourceId_and_kind", (q: any) => q.eq("resourceId", resourceId).eq("kind", "helpful"))
    .collect();
  const voters = new Set<string>();
  for (const mark of marks) {
    if (voters.has(mark.userId)) await ctx.db.delete(mark._id);
    else voters.add(mark.userId);
  }
  return { count: voters.size, mine: voters.has(userId) };
}

export const addResource = mutation({
  args: {
    ...guestAuthArgs,
    code: v.optional(v.string()),
    kind: resourceKind,
    title: v.string(),
    topic: v.string(),
    body: v.optional(v.string()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const circle = args.code ? await circleForMember(ctx, args.code, user._id) : null;
    const title = cleanText(args.title, 220, "Resource title", true);
    const now = Date.now();
    const recent = await ctx.db
      .query("resources")
      .withIndex("by_ownerId", (q: any) => q.eq("ownerId", user._id))
      .order("desc")
      .take(21);
    if (recent.filter((row: any) => row.createdAt > now - 3_600_000).length >= 20) {
      throw new ConvexError("Too many board posts. Wait a moment.");
    }
    const id = await ctx.db.insert("resources", {
      ...(circle ? { circleId: circle._id } : {}),
      ownerId: user._id,
      kind: args.kind,
      title,
      topic: cleanText(args.topic, 100, "Topic"),
      ...(args.body ? { body: cleanLongText(args.body, 2000, "Resource details") } : {}),
      helpfulCount: 0,
      resolved: false,
      createdAt: now,
      updatedAt: now,
    });
    if (circle) await addActivity(ctx, circle._id, user._id, "resource", `added ${title}`);
    return { id, createdAt: now };
  },
});

// Marking takes an explicit desired state when the client sends one,
// so a queued retry lands on the same state instead of toggling
// twice. Without `desired` the old toggle behaviour is kept for
// clients that have not updated yet.
// - helpful: never on your own post.
// - resolved: only the post owner or the circle admin decides.
export const markResource = mutation({
  args: {
    ...guestAuthArgs,
    resourceId: v.id("resources"),
    kind: v.union(v.literal("helpful"), v.literal("resolved")),
    desired: v.optional(v.boolean()),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const resource = await ctx.db.get(args.resourceId);
    if (!resource) throw new ConvexError("Resource was not found");
    let membership: any = null;
    let circle: any = null;
    if (resource.circleId) {
      circle = await ctx.db.get(resource.circleId);
      if (!circle || circle.archivedAt) throw new ConvexError("Resource was not found");
      membership = await requireMembership(ctx, resource.circleId, user._id);
    } else if (resource.ownerId !== user._id) {
      throw new ConvexError("You cannot change this resource");
    }
    // A blocked owner's post is hidden from the board; marking it
    // directly by id does not bypass the block.
    if (circle && resource.ownerId !== user._id
      && await isBlockedInCircle(ctx, user._id, resource.ownerId, circle._id)) {
      throw new ConvexError("Resource was not found");
    }
    const now = Date.now();
    const myMarks = await ctx.db
      .query("resourceMarks")
      .withIndex("by_resourceId_and_userId_and_kind", (q: any) =>
        q.eq("resourceId", resource._id).eq("userId", user._id).eq("kind", args.kind))
      .collect();

    if (args.kind === "helpful") {
      const before = await helpfulState(ctx, resource._id, user._id);
      const desired = args.desired ?? !before.mine;
      if (desired && resource.ownerId === user._id) {
        throw new ConvexError("You cannot mark your own post helpful");
      }
      if (desired && !before.mine) {
        await ctx.db.insert("resourceMarks", { resourceId: resource._id, userId: user._id, kind: "helpful", createdAt: now });
      }
      if (!desired) {
        for (const mark of myMarks) await ctx.db.delete(mark._id);
      }
      const after = await helpfulState(ctx, resource._id, user._id);
      await ctx.db.patch(resource._id, { helpfulCount: after.count, updatedAt: now });
      return { helpful: after.mine, helpfulCount: after.count, resolved: resource.resolved };
    }

    const isAdmin = Boolean(circle) && (circle.ownerId === user._id || membership?.role === "owner");
    if (resource.ownerId !== user._id && !isAdmin) {
      throw new ConvexError("Only the post owner or the circle admin can resolve this");
    }
    const desired = args.desired ?? !resource.resolved;
    if (desired) {
      if (!myMarks.length) {
        await ctx.db.insert("resourceMarks", { resourceId: resource._id, userId: user._id, kind: "resolved", createdAt: now });
      } else {
        for (const mark of myMarks.slice(1)) await ctx.db.delete(mark._id);
      }
    } else {
      // Unresolving clears every resolved mark, so no stale mark can
      // disagree with the explicit state.
      const resolvedMarks = await ctx.db
        .query("resourceMarks")
        .withIndex("by_resourceId_and_kind", (q: any) => q.eq("resourceId", resource._id).eq("kind", "resolved"))
        .collect();
      for (const mark of resolvedMarks) await ctx.db.delete(mark._id);
    }
    const helpful = await helpfulState(ctx, resource._id, user._id);
    await ctx.db.patch(resource._id, { resolved: desired, helpfulCount: helpful.count, updatedAt: now });
    return { helpful: helpful.mine, helpfulCount: helpful.count, resolved: desired };
  },
});
