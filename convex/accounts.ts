import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { guestAuthArgs, publicUser, requireUser, resetTokenHash, sessionTokenHash, tokenHash } from "./lib/auth";
import { constantTimeEqual, sha256Hex } from "./lib/sha256";
import { cleanGuestId, cleanPassword, cleanRequiredEmail, cleanText } from "./lib/validation";

// Real accounts. Passwords are hashed with PBKDF2-HMAC-SHA256 in an
// action (WebCrypto), never stored or returned in plaintext. Session and
// reset tokens are random 32-byte values; only their SHA-256 hashes are
// stored. Upgrading attaches the account to the existing guest user row,
// so diagnostic, material metadata, circle membership and progress keep
// the same identity. The guest token is revoked at upgrade.
const PBKDF2_ITERATIONS = 600_000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_MS = 30 * 60 * 1000;

function randomHex(bytes = 32): string {
  const values = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(values);
  return [...values].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function derivePassword(password: string, saltHex: string, iterations: number): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex) as BufferSource, iterations },
    key,
    256,
  );
  return [...new Uint8Array(bits)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashNewPassword(password: string) {
  const passwordSalt = randomHex(16);
  const passwordHash = await derivePassword(password, passwordSalt, PBKDF2_ITERATIONS);
  return { passwordHash, passwordSalt, passwordIterations: PBKDF2_ITERATIONS };
}

function attemptKey(kind: string, value: string): string {
  return sha256Hex(`studypulse-attempt-v1:${kind}:${value}`);
}

// --- Rate limiting -------------------------------------------------------
export const attemptGate = internalMutation({
  args: { key: v.string(), kind: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("authAttempts")
      .withIndex("by_key_and_kind", (q: any) => q.eq("key", args.key).eq("kind", args.kind))
      .unique();
    if (row?.lockedUntil && row.lockedUntil > Date.now()) {
      const minutes = Math.max(1, Math.ceil((row.lockedUntil - Date.now()) / 60_000));
      throw new ConvexError(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}`);
    }
    return { count: row?.count ?? 0 };
  },
});

export const recordAttempt = internalMutation({
  args: {
    key: v.string(), kind: v.string(), limit: v.number(),
    windowMs: v.number(), lockMs: v.number(), success: v.boolean(),
  },
  handler: async (ctx: any, args: any) => {
    const now = Date.now();
    const row = await ctx.db
      .query("authAttempts")
      .withIndex("by_key_and_kind", (q: any) => q.eq("key", args.key).eq("kind", args.kind))
      .unique();
    if (args.success) {
      if (row) await ctx.db.delete(row._id);
      return { count: 0, locked: false };
    }
    const inWindow = row && now - row.windowStartedAt < args.windowMs;
    const count = inWindow ? row.count + 1 : 1;
    const values = {
      key: args.key,
      kind: args.kind,
      count,
      windowStartedAt: inWindow ? row.windowStartedAt : now,
      lockedUntil: count >= args.limit ? now + args.lockMs : undefined,
      updatedAt: now,
    };
    if (row) await ctx.db.patch(row._id, values);
    else await ctx.db.insert("authAttempts", values);
    return { count, locked: count >= args.limit };
  },
});

// --- Internal account store ---------------------------------------------
export const getAccountByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx: any, args: any) => {
    const rows = await ctx.db
      .query("users")
      .withIndex("by_email", (q: any) => q.eq("email", args.email))
      .collect();
    const account = rows.find((row: any) => row.passwordHash);
    if (!account) return null;
    return {
      id: account._id,
      name: account.name,
      email: account.email,
      passwordHash: account.passwordHash,
      passwordSalt: account.passwordSalt,
      passwordIterations: account.passwordIterations || PBKDF2_ITERATIONS,
    };
  },
});

async function preservedCounts(ctx: any, userId: string) {
  const [diagnostic, memberships, sessions, progress] = await Promise.all([
    ctx.db.query("diagnostics").withIndex("by_userId", (q: any) => q.eq("userId", userId)).unique(),
    ctx.db.query("circleMembers").withIndex("by_userId", (q: any) => q.eq("userId", userId)).collect(),
    ctx.db.query("sessions").withIndex("by_userId", (q: any) => q.eq("userId", userId)).collect(),
    ctx.db.query("progress").withIndex("by_userId", (q: any) => q.eq("userId", userId)).unique(),
  ]);
  return {
    diagnostic: Boolean(diagnostic),
    circles: memberships.length,
    sessions: sessions.length,
    totalMinutes: progress?.totalMinutes ?? 0,
  };
}

export const createOrUpgradeAccount = internalMutation({
  args: {
    guestId: v.string(),
    guestTokenHash: v.string(),
    revokedGuestTokenHash: v.string(),
    name: v.string(),
    email: v.string(),
    passwordHash: v.string(),
    passwordSalt: v.string(),
    passwordIterations: v.number(),
    materialSync: v.boolean(),
    sessionTokenHash: v.string(),
    sessionExpiresAt: v.number(),
  },
  handler: async (ctx: any, args: any) => {
    const now = Date.now();
    const emailRows = await ctx.db
      .query("users")
      .withIndex("by_email", (q: any) => q.eq("email", args.email))
      .collect();
    if (emailRows.some((row: any) => row.passwordHash)) {
      throw new ConvexError("An account with this email already exists. Sign in instead");
    }
    const existing = await ctx.db
      .query("users")
      .withIndex("by_guestId", (q: any) => q.eq("guestId", args.guestId))
      .unique();
    let userId: string;
    let upgraded = false;
    if (existing) {
      if (existing.passwordHash) throw new ConvexError("This device already has an account. Sign in instead");
      if (!constantTimeEqual(existing.tokenHash, args.guestTokenHash)) {
        throw new ConvexError("Guest identity could not be verified");
      }
      upgraded = true;
      userId = existing._id;
      await ctx.db.patch(existing._id, {
        name: args.name,
        email: args.email,
        isGuest: false,
        // Revoke the guest credential. The account session below is now
        // the only credential for this identity.
        tokenHash: args.revokedGuestTokenHash,
        passwordHash: args.passwordHash,
        passwordSalt: args.passwordSalt,
        passwordIterations: args.passwordIterations,
        passwordUpdatedAt: now,
        accountCreatedAt: now,
        materialSync: args.materialSync,
        updatedAt: now,
        lastSeenAt: now,
      });
    } else {
      userId = await ctx.db.insert("users", {
        guestId: args.guestId,
        tokenHash: args.revokedGuestTokenHash,
        name: args.name,
        email: args.email,
        isGuest: false,
        passwordHash: args.passwordHash,
        passwordSalt: args.passwordSalt,
        passwordIterations: args.passwordIterations,
        passwordUpdatedAt: now,
        accountCreatedAt: now,
        materialSync: args.materialSync,
        createdAt: now,
        updatedAt: now,
        lastSeenAt: now,
      });
      await ctx.db.insert("progress", {
        userId, totalSessions: 0, totalMinutes: 0, totalCorrect: 0, totalAnswered: 0, updatedAt: now,
      });
    }
    await ctx.db.insert("authSessions", {
      userId,
      tokenHash: args.sessionTokenHash,
      createdAt: now,
      expiresAt: args.sessionExpiresAt,
      lastSeenAt: now,
    });
    const user = await ctx.db.get(userId);
    return { user: publicUser(user), upgraded, preserved: await preservedCounts(ctx, userId) };
  },
});

export const createSession = internalMutation({
  args: { userId: v.id("users"), sessionTokenHash: v.string(), sessionExpiresAt: v.number() },
  handler: async (ctx: any, args: any) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !user.passwordHash) throw new ConvexError("Email or password is incorrect");
    const now = Date.now();
    await ctx.db.insert("authSessions", {
      userId: user._id,
      tokenHash: args.sessionTokenHash,
      createdAt: now,
      expiresAt: args.sessionExpiresAt,
      lastSeenAt: now,
    });
    await ctx.db.patch(user._id, { lastSeenAt: now, updatedAt: now });
    return { user: publicUser({ ...user, lastSeenAt: now }) };
  },
});

export const logout = mutation({
  args: guestAuthArgs,
  handler: async (ctx: any, args: any) => {
    if (!args.sessionToken) return { loggedOut: true };
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", sessionTokenHash(args.sessionToken)))
      .unique();
    if (session && !session.revokedAt) {
      await ctx.db.patch(session._id, { revokedAt: Date.now() });
    }
    return { loggedOut: true };
  },
});

export const setMaterialSync = mutation({
  args: { ...guestAuthArgs, materialSync: v.boolean() },
  handler: async (ctx: any, args: any) => {
    const user = await requireUser(ctx, args);
    if (!user.passwordHash) throw new ConvexError("Create an account before syncing material");
    await ctx.db.patch(user._id, { materialSync: args.materialSync, updatedAt: Date.now() });
    if (!args.materialSync) {
      const rows = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
      for (const row of rows) if (row.text) await ctx.db.patch(row._id, { text: undefined, updatedAt: Date.now() });
    }
    return { materialSync: args.materialSync };
  },
});

// --- Public actions ------------------------------------------------------
export const signUp = action({
  args: {
    guestId: v.string(),
    guestToken: v.string(),
    name: v.string(),
    email: v.string(),
    password: v.string(),
    materialSync: v.optional(v.boolean()),
  },
  handler: async (ctx: any, args: any) => {
    const email = cleanRequiredEmail(args.email);
    const name = cleanText(args.name, 60, "Name", true);
    const password = cleanPassword(args.password, email, name);
    const guestId = cleanGuestId(args.guestId);
    const key = attemptKey("signup", email);
    await ctx.runMutation(internal.accounts.attemptGate, { key, kind: "signup" });
    const hashed = await hashNewPassword(password);
    const sessionToken = randomHex(32);
    const sessionExpiresAt = Date.now() + SESSION_MS;
    try {
      const result = await ctx.runMutation(internal.accounts.createOrUpgradeAccount, {
        guestId,
        guestTokenHash: tokenHash(args.guestToken),
        revokedGuestTokenHash: sha256Hex(`studypulse-revoked-guest-v1:${randomHex(32)}`),
        name,
        email,
        ...hashed,
        materialSync: Boolean(args.materialSync),
        sessionTokenHash: sessionTokenHash(sessionToken),
        sessionExpiresAt,
      });
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "signup", limit: 5, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000, success: true,
      });
      return { ...result, sessionToken, sessionExpiresAt };
    } catch (error) {
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "signup", limit: 5, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000, success: false,
      });
      throw error;
    }
  },
});

export const logIn = action({
  args: { email: v.string(), password: v.string() },
  handler: async (ctx: any, args: any) => {
    const email = cleanRequiredEmail(args.email);
    const password = String(args.password || "");
    if (!password || password.length > 128) throw new ConvexError("Email or password is incorrect");
    const key = attemptKey("login", email);
    await ctx.runMutation(internal.accounts.attemptGate, { key, kind: "login" });
    const account = await ctx.runQuery(internal.accounts.getAccountByEmail, { email });
    // Derive either way so a missing account and a wrong password take
    // similar time and return the same message.
    const candidate = await derivePassword(
      password,
      account?.passwordSalt || "00000000000000000000000000000000",
      account?.passwordIterations || PBKDF2_ITERATIONS,
    );
    const ok = Boolean(account) && constantTimeEqual(candidate, account.passwordHash);
    if (!ok) {
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "login", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: false,
      });
      throw new ConvexError("Email or password is incorrect");
    }
    const sessionToken = randomHex(32);
    const sessionExpiresAt = Date.now() + SESSION_MS;
    const result = await ctx.runMutation(internal.accounts.createSession, {
      userId: account.id,
      sessionTokenHash: sessionTokenHash(sessionToken),
      sessionExpiresAt,
    });
    await ctx.runMutation(internal.accounts.recordAttempt, {
      key, kind: "login", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: true,
    });
    return { ...result, sessionToken, sessionExpiresAt };
  },
});

export const createResetToken = internalMutation({
  args: { email: v.string(), tokenHash: v.string(), expiresAt: v.number() },
  handler: async (ctx: any, args: any) => {
    const rows = await ctx.db
      .query("users")
      .withIndex("by_email", (q: any) => q.eq("email", args.email))
      .collect();
    const account = rows.find((row: any) => row.passwordHash);
    if (!account) return { created: false, name: "" };
    const old = await ctx.db
      .query("passwordResets")
      .withIndex("by_userId", (q: any) => q.eq("userId", account._id))
      .collect();
    for (const row of old) {
      if (!row.usedAt) await ctx.db.patch(row._id, { usedAt: Date.now() });
    }
    await ctx.db.insert("passwordResets", {
      userId: account._id,
      tokenHash: args.tokenHash,
      createdAt: Date.now(),
      expiresAt: args.expiresAt,
    });
    return { created: true, name: account.name };
  },
});

export const invalidateResetToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("passwordResets")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (row && !row.usedAt) await ctx.db.patch(row._id, { usedAt: Date.now() });
    return { invalidated: Boolean(row) };
  },
});

export const requestPasswordReset = action({
  args: { email: v.string() },
  handler: async (ctx: any, args: any) => {
    const email = cleanRequiredEmail(args.email);
    const key = attemptKey("reset", email);
    await ctx.runMutation(internal.accounts.attemptGate, { key, kind: "reset" });
    await ctx.runMutation(internal.accounts.recordAttempt, {
      key, kind: "reset", limit: 3, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000, success: false,
    });
    const token = randomHex(32);
    const tokenHashValue = resetTokenHash(token);
    const created = await ctx.runMutation(internal.accounts.createResetToken, {
      email,
      tokenHash: tokenHashValue,
      expiresAt: Date.now() + RESET_MS,
    });
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.STUDYPULSE_EMAIL_FROM;
    if (!apiKey || !from) {
      // Honest pending state: the secure token exists with an expiry,
      // but no email provider is configured, so nothing was sent.
      return {
        ok: true,
        emailConfigured: false,
        message: "Password reset email is not set up yet, so no email was sent. Your account is unchanged.",
      };
    }
    if (created.created) {
      const appUrl = (process.env.STUDYPULSE_APP_URL || "https://studypulse-khaki.vercel.app").replace(/\/$/, "");
      const link = `${appUrl}/index.html?resetToken=${token}#signin`;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [email],
          subject: "Reset your StudyPulse password",
          text: `Hi ${created.name || "there"},\n\nReset your StudyPulse password within 30 minutes:\n${link}\n\nIf you did not ask for this, ignore this email.`,
        }),
      });
      if (!response.ok) {
        await ctx.runMutation(internal.accounts.invalidateResetToken, { tokenHash: tokenHashValue });
        throw new ConvexError("Reset email could not be sent just now. Try again later");
      }
    }
    return {
      ok: true,
      emailConfigured: true,
      message: "If an account exists for that email, a reset link is on its way. It expires in 30 minutes.",
    };
  },
});

export const consumeResetToken = internalMutation({
  args: {
    tokenHash: v.string(),
    passwordHash: v.string(),
    passwordSalt: v.string(),
    passwordIterations: v.number(),
    sessionTokenHash: v.string(),
    sessionExpiresAt: v.number(),
  },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("passwordResets")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!row || row.usedAt || row.expiresAt <= Date.now()) {
      throw new ConvexError("That reset link is invalid or has expired. Request a new one");
    }
    const user = await ctx.db.get(row.userId);
    if (!user || !user.passwordHash) throw new ConvexError("That reset link is invalid or has expired. Request a new one");
    const now = Date.now();
    await ctx.db.patch(row._id, { usedAt: now });
    await ctx.db.patch(user._id, {
      passwordHash: args.passwordHash,
      passwordSalt: args.passwordSalt,
      passwordIterations: args.passwordIterations,
      passwordUpdatedAt: now,
      updatedAt: now,
      lastSeenAt: now,
    });
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id))
      .collect();
    for (const session of sessions) {
      if (!session.revokedAt) await ctx.db.patch(session._id, { revokedAt: now });
    }
    await ctx.db.insert("authSessions", {
      userId: user._id,
      tokenHash: args.sessionTokenHash,
      createdAt: now,
      expiresAt: args.sessionExpiresAt,
      lastSeenAt: now,
    });
    return { user: publicUser({ ...user, lastSeenAt: now }) };
  },
});

export const resetPassword = action({
  args: { token: v.string(), password: v.string() },
  handler: async (ctx: any, args: any) => {
    const password = cleanPassword(args.password);
    const tokenHashValue = resetTokenHash(args.token);
    const key = attemptKey("reset-complete", tokenHashValue);
    await ctx.runMutation(internal.accounts.attemptGate, { key, kind: "reset-complete" });
    const hashed = await hashNewPassword(password);
    const sessionToken = randomHex(32);
    const sessionExpiresAt = Date.now() + SESSION_MS;
    try {
      const result = await ctx.runMutation(internal.accounts.consumeResetToken, {
        tokenHash: tokenHashValue,
        ...hashed,
        sessionTokenHash: sessionTokenHash(sessionToken),
        sessionExpiresAt,
      });
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "reset-complete", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: true,
      });
      return { ...result, sessionToken, sessionExpiresAt };
    } catch (error) {
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "reset-complete", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: false,
      });
      throw error;
    }
  },
});

export const getSessionAccount = internalQuery({
  args: { sessionTokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.sessionTokenHash))
      .unique();
    if (!session || session.revokedAt || session.expiresAt <= Date.now()) return null;
    const user = await ctx.db.get(session.userId);
    if (!user || !user.passwordHash) return null;
    return {
      id: user._id,
      name: user.name,
      email: user.email,
      passwordHash: user.passwordHash,
      passwordSalt: user.passwordSalt,
      passwordIterations: user.passwordIterations || PBKDF2_ITERATIONS,
      sessionId: session._id,
    };
  },
});

export const updatePassword = internalMutation({
  args: {
    userId: v.id("users"),
    keepSessionId: v.id("authSessions"),
    passwordHash: v.string(),
    passwordSalt: v.string(),
    passwordIterations: v.number(),
  },
  handler: async (ctx: any, args: any) => {
    const now = Date.now();
    await ctx.db.patch(args.userId, {
      passwordHash: args.passwordHash,
      passwordSalt: args.passwordSalt,
      passwordIterations: args.passwordIterations,
      passwordUpdatedAt: now,
      updatedAt: now,
    });
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("by_userId", (q: any) => q.eq("userId", args.userId))
      .collect();
    for (const session of sessions) {
      if (session._id !== args.keepSessionId && !session.revokedAt) {
        await ctx.db.patch(session._id, { revokedAt: now });
      }
    }
    return { updated: true };
  },
});

export const changePassword = action({
  args: { sessionToken: v.string(), currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx: any, args: any) => {
    const account = await ctx.runQuery(internal.accounts.getSessionAccount, {
      sessionTokenHash: sessionTokenHash(args.sessionToken),
    });
    if (!account) throw new ConvexError("Your session has expired. Sign in again");
    const candidate = await derivePassword(
      String(args.currentPassword || ""),
      account.passwordSalt,
      account.passwordIterations,
    );
    if (!constantTimeEqual(candidate, account.passwordHash)) {
      throw new ConvexError("Current password is incorrect");
    }
    const password = cleanPassword(args.newPassword, account.email, account.name);
    const hashed = await hashNewPassword(password);
    await ctx.runMutation(internal.accounts.updatePassword, {
      userId: account.id,
      keepSessionId: account.sessionId,
      ...hashed,
    });
    return { updated: true, message: "Password changed. Other devices were signed out." };
  },
});
