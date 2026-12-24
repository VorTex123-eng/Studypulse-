import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { guestAuthArgs, requireMembership, requireUser } from "./lib/auth";
import { cleanCode, cleanLongText, cleanText } from "./lib/validation";
import { resourceKind } from "./schema";
import { addActivity } from "./circles";

async function circleForMember(ctx: any, code: string, userId: string) {
  const circle = await ctx.db.query("circles").withIndex("by_code", (q: any) => q.eq("code", cleanCode(code))).unique();
  if (!circle || circle.archivedAt) throw new ConvexError("Circle code was not found");
  await requireMembership(ctx, circle._id, userId);
  return circle;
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
    if(circle)await addActivity(ctx,circle._id,user._id,"resource",`added ${title}`); return { id, createdAt: now };
  },
});

export const markResource = mutation({
  args: {
    ...guestAuthArgs,
    resourceId: v.id("resources"),
    kind: v.union(v.literal("helpful"), v.literal("resolved")),
  },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    const resource = await ctx.db.get(args.resourceId);
    if (!resource) throw new ConvexError("Resource was not found");
    if (resource.circleId) await requireMembership(ctx, resource.circleId, user._id);
    else if (resource.ownerId !== user._id) throw new ConvexError("You cannot change this resource");

    const existing = await ctx.db
      .query("resourceMarks")
      .withIndex("by_resourceId_and_userId_and_kind", (q: any) =>
        q.eq("resourceId", resource._id).eq("userId", user._id).eq("kind", args.kind))
      .unique();
    const now = Date.now();
    if (args.kind === "helpful") {
      if (existing) {
        await ctx.db.delete(existing._id);
        const helpfulCount = Math.max(0, resource.helpfulCount - 1);
        await ctx.db.patch(resource._id, { helpfulCount, updatedAt: now });
        return { helpful: false, helpfulCount, resolved: resource.resolved };
      }
      await ctx.db.insert("resourceMarks", { resourceId: resource._id, userId: user._id, kind: "helpful", createdAt: now });
      const helpfulCount = resource.helpfulCount + 1;
      await ctx.db.patch(resource._id, { helpfulCount, updatedAt: now });
      return { helpful: true, helpfulCount, resolved: resource.resolved };
    }

    const resolved = !resource.resolved;
    if (resolved && !existing) {
      await ctx.db.insert("resourceMarks", { resourceId: resource._id, userId: user._id, kind: "resolved", createdAt: now });
    }
    if (!resolved && existing) await ctx.db.delete(existing._id);
    await ctx.db.patch(resource._id, { resolved, updatedAt: now });
    return { helpful: false, helpfulCount: resource.helpfulCount, resolved };
  },
});
