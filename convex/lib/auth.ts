import { ConvexError, v } from "convex/values";
import { constantTimeEqual, sha256Hex } from "./sha256";
import { cleanGuestId, cleanGuestToken } from "./validation";

// Every authenticated function takes these args. A request carries either
// a guest identity (device-held id + token) or an account session token,
// never both. Only hashes are stored server-side for either credential.
export const guestAuthArgs = {
  guestId: v.optional(v.string()),
  guestToken: v.optional(v.string()),
  sessionToken: v.optional(v.string()),
};

export function tokenHash(token: string): string {
  return sha256Hex(`studypulse-guest-v1:${cleanGuestToken(token)}`);
}

export function sessionTokenHash(token: string): string {
  return sha256Hex(`studypulse-session-v1:${cleanGuestToken(token)}`);
}

export function resetTokenHash(token: string): string {
  return sha256Hex(`studypulse-reset-v1:${cleanGuestToken(token)}`);
}

export function verifyTokenHash(token: string): string {
  return sha256Hex(`studypulse-verify-v1:${cleanGuestToken(token)}`);
}

export async function requireUser(ctx: any, args: { guestId?: string; guestToken?: string; sessionToken?: string }) {
  if (args.sessionToken) {
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", sessionTokenHash(args.sessionToken!)))
      .unique();
    if (!session || session.revokedAt || session.expiresAt <= Date.now()) {
      throw new ConvexError("Your session has expired. Sign in again");
    }
    const user = await ctx.db.get(session.userId);
    if (!user || !user.passwordHash) throw new ConvexError("Your session has expired. Sign in again");
    return user;
  }
  if (!args.guestId || !args.guestToken) {
    throw new ConvexError("Guest identity could not be verified");
  }
  const guestId = cleanGuestId(args.guestId);
  const user = await ctx.db
    .query("users")
    .withIndex("by_guestId", (q: any) => q.eq("guestId", guestId))
    .unique();
  if (!user || !constantTimeEqual(user.tokenHash, tokenHash(args.guestToken))) {
    throw new ConvexError("Guest identity could not be verified");
  }
  // Once a guest upgrades, the guest token is revoked and the account
  // password is the only way in. Defence in depth if a token hash ever
  // matched an account row.
  if (user.passwordHash) throw new ConvexError("Sign in to your account to continue");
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
    account: Boolean(user.passwordHash),
    emailVerified: Boolean(user.emailVerifiedAt),
    materialSync: Boolean(user.materialSync),
    createdAt: user.createdAt,
    lastSeenAt: user.lastSeenAt,
  };
}
