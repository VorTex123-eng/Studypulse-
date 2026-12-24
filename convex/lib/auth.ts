import { ConvexError, v } from "convex/values";
import { constantTimeEqual, sha256Hex } from "./sha256";
import { cleanGuestId, cleanGuestToken } from "./validation";

export const guestAuthArgs = {
  guestId: v.string(),
  guestToken: v.string(),
};

export function tokenHash(token: string): string {
  return sha256Hex(`studypulse-guest-v1:${cleanGuestToken(token)}`);
}

export async function requireUser(ctx: any, args: { guestId: string; guestToken: string }) {
  const guestId = cleanGuestId(args.guestId);
  const user = await ctx.db
    .query("users")
    .withIndex("by_guestId", (q: any) => q.eq("guestId", guestId))
    .unique();
  if (!user || !constantTimeEqual(user.tokenHash, tokenHash(args.guestToken))) {
    throw new ConvexError("Guest identity could not be verified");
  }
  return user;
}

export async function requireMembership(ctx: any, circleId: string, userId: string) {
  const member = await ctx.db
    .query("circleMembers")
    .withIndex("by_circleId_and_userId", (q: any) => q.eq("circleId", circleId).eq("userId", userId))
    .unique();
  if (!member) throw new ConvexError("Join this circle first");
  return member;
}

export function publicUser(user: any) {
  return {
    id: user._id,
    name: user.name,
    email: user.email ?? "",
    isGuest: user.isGuest,
    createdAt: user.createdAt,
    lastSeenAt: user.lastSeenAt,
  };
}
