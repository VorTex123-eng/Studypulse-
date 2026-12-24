import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { guestAuthArgs, publicUser, requireUser, tokenHash } from "./lib/auth";
import { cleanEmail, cleanGuestId, cleanText } from "./lib/validation";
import { constantTimeEqual } from "./lib/sha256";

export const health = query({
  args: {},
  handler: async () => ({ service: "studypulse-convex", status: "ok", phase: 1 }),
});

export const ensureGuest = mutation({
  args: {
    ...guestAuthArgs,
    name: v.string(),
    email: v.optional(v.string()),
    isGuest: v.boolean(),
  },
  handler: async (ctx: any, args: any) => {
    const guestId = cleanGuestId(args.guestId);
    const hash = tokenHash(args.guestToken);
    const name = cleanText(args.name, 60, "Name", true);
    const email = cleanEmail(args.email);
    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_guestId", (q: any) => q.eq("guestId", guestId))
      .unique();

    if (existing) {
      if (!constantTimeEqual(existing.tokenHash, hash)) {
        throw new ConvexError("Guest identity could not be verified");
      }
      await ctx.db.patch(existing._id, {
        name,
        ...(email ? { email } : {}),
        isGuest: args.isGuest,
        updatedAt: now,
        lastSeenAt: now,
      });
      return publicUser({ ...existing, name, email: email ?? existing.email, isGuest: args.isGuest, lastSeenAt: now });
    }

    const id = await ctx.db.insert("users", {
      guestId,
      tokenHash: hash,
      name,
      ...(email ? { email } : {}),
      isGuest: args.isGuest,
      createdAt: now,
      updatedAt: now,
      lastSeenAt: now,
    });
    await ctx.db.insert("progress", {
      userId: id,
      totalSessions: 0,
      totalMinutes: 0,
      totalCorrect: 0,
      totalAnswered: 0,
      updatedAt: now,
    });
    return publicUser({ _id: id, name, email, isGuest: args.isGuest, createdAt: now, lastSeenAt: now });
  },
});

export const me = query({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => publicUser(await requireUser(ctx, args)),
});
