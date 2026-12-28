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
    if (!/[\p{L}\p{N}]/u.test(name)) throw new ConvexError("Name is required");
    const email = cleanEmail(args.email);
    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_guestId", (q: any) => q.eq("guestId", guestId))
      .unique();

    // An email that belongs to a password account is never attached to a
    // guest row. Guest email is unverified and must not shadow an account.
    let safeEmail = email;
    if (email) {
      const rows = await ctx.db.query("users").withIndex("by_email", (q: any) => q.eq("email", email)).collect();
      if (rows.some((row: any) => row.passwordHash && row.guestId !== guestId)) safeEmail = undefined;
    }
    if (existing) {
      if (existing.passwordHash) throw new ConvexError("Sign in to your account to continue");
      if (!constantTimeEqual(existing.tokenHash, hash)) {
        throw new ConvexError("Guest identity could not be verified");
      }
      // The first guest email sticks. Later calls carrying a
      // different email are ignored, not applied, so a guest identity
      // cannot churn through addresses or attach someone else's.
      // Signup still takes its own explicit email and overwrites
      // this on upgrade, so a typo here is not a lock-in. A legacy
      // guest email that now belongs to a password account is
      // cleared instead of shadowing that account.
      let stuckEmail = existing.email;
      if (existing.email && email === existing.email && !safeEmail) stuckEmail = undefined;
      if (!existing.email && safeEmail) stuckEmail = safeEmail;
      await ctx.db.patch(existing._id, {
        name,
        email: stuckEmail,
        isGuest: true,
        updatedAt: now,
        lastSeenAt: now,
      });
      return publicUser({ ...existing, name, email: stuckEmail, isGuest: true, lastSeenAt: now });
    }

    const id = await ctx.db.insert("users", {
      guestId,
      tokenHash: hash,
      name,
      ...(safeEmail ? { email: safeEmail } : {}),
      isGuest: true,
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
    return publicUser({ _id: id, name, email: safeEmail, isGuest: true, createdAt: now, lastSeenAt: now });
  },
});

export const me = query({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => publicUser(await requireUser(ctx, args)),
});
