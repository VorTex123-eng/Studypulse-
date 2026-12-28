import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { guestAuthArgs, publicUser, requireUser, resetTokenHash, sessionTokenHash, tokenHash, verifyTokenHash } from "./lib/auth";
import { emailConfig, passwordResetEmail, sendEmail, verificationEmail } from "./lib/email";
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
const VERIFY_MS = 24 * 60 * 60 * 1000;
const VERIFY_RESEND_COOLDOWN_MS = 60 * 1000;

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

// Atomic reservation: the attempt is counted in the same mutation
// that checks the limit, BEFORE any PBKDF2 work in the action. A
// parallel burst therefore cannot all pass a check-then-record gate
// and each burn a password derivation. Reservations 1..limit may
// proceed; the next one inside the window is refused and locks the
// key. Success clears the row; failure keeps the reservation as the
// counted attempt. releaseAttempt hands a reservation back when the
// attempt never really happened (provider failure, policy rejection
// after the password was already proven).
export const reserveAttempt = internalMutation({
  args: { key: v.string(), kind: v.string(), limit: v.number(), windowMs: v.number(), lockMs: v.number() },
  handler: async (ctx: any, args: any) => {
    const now = Date.now();
    const row = await ctx.db
      .query("authAttempts")
      .withIndex("by_key_and_kind", (q: any) => q.eq("key", args.key).eq("kind", args.kind))
      .unique();
    if (row?.lockedUntil && row.lockedUntil > now) {
      const minutes = Math.max(1, Math.ceil((row.lockedUntil - now) / 60_000));
      throw new ConvexError(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}`);
    }
    const inWindow = row && now - row.windowStartedAt < args.windowMs;
    if (inWindow && row.count >= args.limit) {
      const lockedUntil = now + args.lockMs;
      await ctx.db.patch(row._id, { lockedUntil, updatedAt: now });
      const minutes = Math.max(1, Math.ceil(args.lockMs / 60_000));
      throw new ConvexError(`Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}`);
    }
    const values = {
      key: args.key,
      kind: args.kind,
      count: inWindow ? row.count + 1 : 1,
      windowStartedAt: inWindow ? row.windowStartedAt : now,
      lockedUntil: undefined,
      updatedAt: now,
    };
    if (row) await ctx.db.patch(row._id, values);
    else await ctx.db.insert("authAttempts", values);
    return { count: values.count };
  },
});

export const releaseAttempt = internalMutation({
  args: { key: v.string(), kind: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("authAttempts")
      .withIndex("by_key_and_kind", (q: any) => q.eq("key", args.key).eq("kind", args.kind))
      .unique();
    if (!row) return { count: 0 };
    if (row.count <= 1) {
      await ctx.db.delete(row._id);
      return { count: 0 };
    }
    await ctx.db.patch(row._id, { count: row.count - 1, lockedUntil: undefined, updatedAt: Date.now() });
    return { count: row.count - 1 };
  },
});

// Daily pruning (see crons.ts): expired sessions and tokens, and
// attempt rows nobody has touched for a week. Bounded batches so a
// backlog drains over several runs instead of one huge transaction.
export const pruneAuthData = internalMutation({
  args: {},
  handler: async (ctx: any) => {
    const now = Date.now();
    const weekAgo = now - 7 * 86_400_000;
    let deleted = 0;
    const prune = async (table: string, index: string, field: string, before: number) => {
      const rows = await ctx.db.query(table)
        .withIndex(index, (q: any) => q.lt(field, before))
        .take(500);
      for (const row of rows) {
        if (table === "authAttempts" && row.lockedUntil && row.lockedUntil > now) continue;
        await ctx.db.delete(row._id);
        deleted++;
      }
    };
    await prune("authSessions", "by_expiresAt", "expiresAt", now);
    await prune("passwordResets", "by_expiresAt", "expiresAt", weekAgo);
    await prune("emailVerifications", "by_expiresAt", "expiresAt", weekAgo);
    await prune("authAttempts", "by_updatedAt", "updatedAt", weekAgo);
    return { deleted };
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
    const existingAccount = emailRows.find((row: any) => row.passwordHash);
    if (existingAccount) {
      // Email squatting: an unverified account created with someone
      // else's email must not block the real owner, and must never
      // be handed over on a bare signup either. The safe proof is
      // mailbox control: the owner requests a password reset, the
      // link lands in their inbox, and completing it sets their
      // password and marks the email verified. No takeover without
      // that proof, and no second account shadowing the address.
      if (!existingAccount.emailVerifiedAt) {
        throw new ConvexError("An account with this email already exists but its email is not confirmed. If this is your email, use Forgot password to prove it is yours and set a new password");
      }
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
        emailVerifiedAt: undefined,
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
        emailVerifiedAt: undefined,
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

// --- Email verification --------------------------------------------------
// Tokens are random 32-byte values, stored hashed, single use, 24-hour
// expiry. A new token invalidates every older unused one. Verification
// never locks anyone out: unverified accounts keep full access and only
// see a reminder banner with a resend button.
export const createVerificationToken = internalMutation({
  args: {
    userId: v.id("users"), email: v.string(), tokenHash: v.string(), expiresAt: v.number(),
    enforceCooldown: v.boolean(),
  },
  handler: async (ctx: any, args: any) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !user.passwordHash || user.email !== args.email) {
      return { created: false, alreadyVerified: false, cooldownSeconds: 0, name: "" };
    }
    if (user.emailVerifiedAt) {
      return { created: false, alreadyVerified: true, cooldownSeconds: 0, name: user.name };
    }
    const now = Date.now();
    const old = await ctx.db
      .query("emailVerifications")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id))
      .collect();
    const latest = old.reduce((max: number, row: any) => Math.max(max, row.createdAt), 0);
    if (args.enforceCooldown && latest && now - latest < VERIFY_RESEND_COOLDOWN_MS) {
      return {
        created: false, alreadyVerified: false,
        cooldownSeconds: Math.ceil((VERIFY_RESEND_COOLDOWN_MS - (now - latest)) / 1000),
        name: user.name,
      };
    }
    // Older tokens stay valid until the new email is actually sent
    // and activated. If the provider fails, the old link still works
    // and the failed token is deleted, so the resend cooldown is not
    // burned by an email that never went out.
    await ctx.db.insert("emailVerifications", {
      userId: user._id,
      email: args.email,
      tokenHash: args.tokenHash,
      createdAt: now,
      expiresAt: args.expiresAt,
    });
    return { created: true, alreadyVerified: false, cooldownSeconds: 0, name: user.name };
  },
});

export const invalidateVerificationToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("emailVerifications")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    // Delete, not mark used: a token whose email never sent must not
    // count as the latest send for the resend cooldown.
    if (row && !row.usedAt) await ctx.db.delete(row._id);
    return { invalidated: Boolean(row) };
  },
});

export const activateVerificationToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("emailVerifications")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!row) return { activated: false };
    const now = Date.now();
    const others = await ctx.db
      .query("emailVerifications")
      .withIndex("by_userId", (q: any) => q.eq("userId", row.userId))
      .collect();
    for (const other of others) {
      if (other._id !== row._id && !other.usedAt) await ctx.db.patch(other._id, { usedAt: now });
    }
    return { activated: true };
  },
});

export const consumeVerificationToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("emailVerifications")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!row || row.usedAt || row.expiresAt <= Date.now()) {
      throw new ConvexError("That confirmation link is invalid or has expired. Sign in and ask for a new one");
    }
    const user = await ctx.db.get(row.userId);
    if (!user || !user.passwordHash || user.email !== row.email) {
      throw new ConvexError("That confirmation link is invalid or has expired. Sign in and ask for a new one");
    }
    const now = Date.now();
    const alreadyVerified = Boolean(user.emailVerifiedAt);
    await ctx.db.patch(row._id, { usedAt: now });
    const others = await ctx.db
      .query("emailVerifications")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id))
      .collect();
    for (const other of others) {
      if (other._id !== row._id && !other.usedAt) await ctx.db.patch(other._id, { usedAt: now });
    }
    if (!alreadyVerified) {
      await ctx.db.patch(user._id, { emailVerifiedAt: now, updatedAt: now });
    }
    return {
      verified: true,
      alreadyVerified,
      user: publicUser({ ...user, emailVerifiedAt: user.emailVerifiedAt || now }),
    };
  },
});

// Sends one verification email for an account. Never throws into signup:
// the account exists either way, and the result says honestly whether
// an email went out.
async function sendVerificationEmail(
  ctx: any,
  userId: string,
  email: string,
  name: string,
  enforceCooldown: boolean,
) {
  const config = emailConfig();
  if (!config) {
    return {
      configured: false, sent: false, alreadyVerified: false, cooldownSeconds: 0,
      message: "Email confirmation is not set up yet, so no confirmation email was sent. You can keep using StudyPulse.",
    };
  }
  const token = randomHex(32);
  const tokenHashValue = verifyTokenHash(token);
  const created = await ctx.runMutation(internal.accounts.createVerificationToken, {
    userId, email, tokenHash: tokenHashValue, expiresAt: Date.now() + VERIFY_MS, enforceCooldown,
  });
  if (created.alreadyVerified) {
    return {
      configured: true, sent: false, alreadyVerified: true, cooldownSeconds: 0,
      message: "Your email is already confirmed.",
    };
  }
  if (!created.created) {
    return {
      configured: true, sent: false, alreadyVerified: false,
      cooldownSeconds: created.cooldownSeconds || 0,
      message: created.cooldownSeconds
        ? `A confirmation email was sent recently. Wait ${created.cooldownSeconds} seconds, then try again.`
        : "Confirmation email could not be prepared just now. Try again later.",
    };
  }
  const link = `${config.appUrl}/account.html?mode=verify&verifyToken=${token}`;
  try {
    await sendEmail(config, {
      toEmail: email,
      toName: created.name || name,
      ...verificationEmail(created.name || name, link),
    });
  } catch {
    await ctx.runMutation(internal.accounts.invalidateVerificationToken, { tokenHash: tokenHashValue });
    return {
      configured: true, sent: false, alreadyVerified: false, cooldownSeconds: 0,
      message: "Your account is ready, but the confirmation email could not be sent just now. Ask for a new one from Account settings.",
    };
  }
  await ctx.runMutation(internal.accounts.activateVerificationToken, { tokenHash: tokenHashValue });
  return {
    configured: true, sent: true, alreadyVerified: false, cooldownSeconds: 0,
    message: `Confirmation email sent to ${email}. It expires in 24 hours. You can keep using StudyPulse before you confirm.`,
  };
}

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
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "signup", limit: 5, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000,
    });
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
      const verificationEmailResult = await sendVerificationEmail(
        ctx, result.user.id, email, name, false,
      );
      return { ...result, sessionToken, sessionExpiresAt, verificationEmail: verificationEmailResult };
    } catch (error) {
      // The reservation already counted this attempt.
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
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "login", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000,
    });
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
      // The reservation already counted this attempt.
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

export const resendVerificationEmail = action({
  args: { sessionToken: v.string() },
  handler: async (ctx: any, args: any) => {
    const account = await ctx.runQuery(internal.accounts.getSessionAccount, {
      sessionTokenHash: sessionTokenHash(args.sessionToken),
    });
    if (!account) throw new ConvexError("Your session has expired. Sign in again");
    if (account.emailVerifiedAt) {
      return {
        ok: true, configured: Boolean(emailConfig()), sent: false, alreadyVerified: true,
        message: "Your email is already confirmed.",
      };
    }
    const key = attemptKey("verify-resend", account.email);
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "verify-resend", limit: 3, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000,
    });
    const result = await sendVerificationEmail(ctx, account.id, account.email, account.name, true);
    if (!result.sent) {
      // Cooldown, missing provider and provider failures hand the
      // reservation back: only real sends count, 3 per hour.
      await ctx.runMutation(internal.accounts.releaseAttempt, { key, kind: "verify-resend" });
    }
    return { ok: true, ...result };
  },
});

export const verifyEmail = action({
  args: { token: v.string() },
  handler: async (ctx: any, args: any) => {
    const tokenHashValue = verifyTokenHash(args.token);
    const key = attemptKey("verify-complete", tokenHashValue);
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "verify-complete", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000,
    });
    try {
      const result = await ctx.runMutation(internal.accounts.consumeVerificationToken, {
        tokenHash: tokenHashValue,
      });
      await ctx.runMutation(internal.accounts.recordAttempt, {
        key, kind: "verify-complete", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: true,
      });
      return {
        ...result,
        message: result.alreadyVerified
          ? "Your email was already confirmed. You are good to go."
          : "Email confirmed. Thanks, your account is fully set up.",
      };
    } catch (error) {
      throw error;
    }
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
    // Older reset links stay valid until the new email is sent and
    // activated, so a provider failure cannot strand the account
    // with no working link.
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
    if (row && !row.usedAt) await ctx.db.delete(row._id);
    return { invalidated: Boolean(row) };
  },
});

export const activateResetToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("passwordResets")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!row) return { activated: false };
    const now = Date.now();
    const others = await ctx.db
      .query("passwordResets")
      .withIndex("by_userId", (q: any) => q.eq("userId", row.userId))
      .collect();
    for (const other of others) {
      if (other._id !== row._id && !other.usedAt) await ctx.db.patch(other._id, { usedAt: now });
    }
    return { activated: true };
  },
});

export const getResetAccount = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx: any, args: any) => {
    const row = await ctx.db
      .query("passwordResets")
      .withIndex("by_tokenHash", (q: any) => q.eq("tokenHash", args.tokenHash))
      .unique();
    if (!row || row.usedAt || row.expiresAt <= Date.now()) return null;
    const user = await ctx.db.get(row.userId);
    if (!user || !user.passwordHash) return null;
    return { id: user._id, name: user.name, email: user.email };
  },
});

export const requestPasswordReset = action({
  args: { email: v.string() },
  handler: async (ctx: any, args: any) => {
    const email = cleanRequiredEmail(args.email);
    const key = attemptKey("reset", email);
    const config = emailConfig();
    if (!config) {
      // Honest pending state: no provider is configured, so no token
      // is created, no email was sent, and no attempt is burned.
      return {
        ok: true,
        emailConfigured: false,
        message: "Password reset email is not set up yet, so no email was sent. Your account is unchanged.",
      };
    }
    // One generic answer whether or not the account exists, and
    // whether or not the provider accepted the message. It never
    // claims an email was sent when it was not.
    const generic = {
      ok: true,
      emailConfigured: true,
      message: "If an account exists for that email, we will send a reset link. It expires in 30 minutes.",
    };
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "reset", limit: 3, windowMs: 60 * 60 * 1000, lockMs: 60 * 60 * 1000,
    });
    const token = randomHex(32);
    const tokenHashValue = resetTokenHash(token);
    const created = await ctx.runMutation(internal.accounts.createResetToken, {
      email,
      tokenHash: tokenHashValue,
      expiresAt: Date.now() + RESET_MS,
    });
    if (!created.created) {
      // Unknown email keeps its reservation, counting toward the
      // rate limit the same way a real send does, so the limit
      // itself reveals nothing.
      return generic;
    }
    const link = `${config.appUrl}/account.html?mode=reset&resetToken=${token}`;
    try {
      await sendEmail(config, {
        toEmail: email,
        toName: created.name || undefined,
        ...passwordResetEmail(created.name, link),
      });
    } catch {
      // Provider failure: delete the unsent token, keep any older
      // link valid, do not burn the rate allowance, and answer with
      // the same generic message so existence is not revealed.
      await ctx.runMutation(internal.accounts.invalidateResetToken, { tokenHash: tokenHashValue });
      await ctx.runMutation(internal.accounts.releaseAttempt, { key, kind: "reset" });
      return generic;
    }
    await ctx.runMutation(internal.accounts.activateResetToken, { tokenHash: tokenHashValue });
    return generic;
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
    // Every other reset link dies with this one.
    const otherResets = await ctx.db
      .query("passwordResets")
      .withIndex("by_userId", (q: any) => q.eq("userId", user._id))
      .collect();
    for (const other of otherResets) {
      if (other._id !== row._id && !other.usedAt) await ctx.db.patch(other._id, { usedAt: now });
    }
    // A completed reset proves mailbox control: clear the login lock
    // (and change-password lock) so the new password works at once
    // instead of waiting out a lockout caused by the old one.
    if (user.email) {
      for (const kind of ["login", "change-password"]) {
        const attempt = await ctx.db.query("authAttempts")
          .withIndex("by_key_and_kind", (q: any) => q.eq("key", attemptKey(kind, user.email)).eq("kind", kind))
          .unique();
        if (attempt) await ctx.db.delete(attempt._id);
      }
    }
    await ctx.db.patch(user._id, {
      passwordHash: args.passwordHash,
      passwordSalt: args.passwordSalt,
      passwordIterations: args.passwordIterations,
      passwordUpdatedAt: now,
      emailVerifiedAt: user.emailVerifiedAt || now,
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
    return { user: publicUser({ ...user, emailVerifiedAt: user.emailVerifiedAt || now, lastSeenAt: now }) };
  },
});

export const resetPassword = action({
  args: { token: v.string(), password: v.string() },
  handler: async (ctx: any, args: any) => {
    // Basic policy first, then the same email/name policy as signup
    // and change-password. A policy rejection does not consume the
    // link, so the student can retry with a different password.
    cleanPassword(args.password);
    const tokenHashValue = resetTokenHash(args.token);
    const key = attemptKey("reset-complete", tokenHashValue);
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "reset-complete", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000,
    });
    const account = await ctx.runQuery(internal.accounts.getResetAccount, { tokenHash: tokenHashValue });
    if (!account) {
      throw new ConvexError("That reset link is invalid or has expired. Request a new one");
    }
    let password: string;
    try {
      password = cleanPassword(args.password, account.email, account.name);
    } catch (error) {
      // Policy rejection with a valid link hands the reservation
      // back and leaves the link usable.
      await ctx.runMutation(internal.accounts.releaseAttempt, { key, kind: "reset-complete" });
      throw error;
    }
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
      emailVerifiedAt: user.emailVerifiedAt || null,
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
    // Outstanding reset links were issued against the old password;
    // they die when the password changes.
    const resets = await ctx.db
      .query("passwordResets")
      .withIndex("by_userId", (q: any) => q.eq("userId", args.userId))
      .collect();
    for (const reset of resets) {
      if (!reset.usedAt) await ctx.db.patch(reset._id, { usedAt: now });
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
    // Guessing the current password from a live session is rate
    // limited exactly like login guessing.
    const key = attemptKey("change-password", account.email);
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "change-password", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000,
    });
    const candidate = await derivePassword(
      String(args.currentPassword || ""),
      account.passwordSalt,
      account.passwordIterations,
    );
    if (!constantTimeEqual(candidate, account.passwordHash)) {
      throw new ConvexError("Current password is incorrect");
    }
    let password: string;
    try {
      if (String(args.newPassword || "") === String(args.currentPassword || "")) {
        throw new ConvexError("New password must be different from your current password");
      }
      password = cleanPassword(args.newPassword, account.email, account.name);
    } catch (error) {
      // Current password was proven; a policy rejection is not a
      // guessing attempt.
      await ctx.runMutation(internal.accounts.releaseAttempt, { key, kind: "change-password" });
      throw error;
    }
    const hashed = await hashNewPassword(password);
    await ctx.runMutation(internal.accounts.updatePassword, {
      userId: account.id,
      keepSessionId: account.sessionId,
      ...hashed,
    });
    await ctx.runMutation(internal.accounts.recordAttempt, {
      key, kind: "change-password", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: true,
    });
    return { updated: true, message: "Password changed. Other devices were signed out." };
  },
});

// --- Account deletion ----------------------------------------------------
// Password-confirmed, one transaction. Deletes the account row, every
// session and token, diagnostic, material, sessions and progress,
// memberships, presence, own messages and board posts, marks,
// notifications, activity, reactions, reports and blocks. Circles the
// account admins transfer to the longest-standing other member; a
// circle with nobody else, or an archived owned circle, is deleted
// fully. Shared material from the deleted account is cleared.
async function deleteIndexed(ctx: any, table: string, index: string, field: string, value: any) {
  const rows = await ctx.db.query(table).withIndex(index, (q: any) => q.eq(field, value)).collect();
  for (const row of rows) await ctx.db.delete(row._id);
  return rows.length;
}

async function deleteCircleFully(ctx: any, circleId: string) {
  const resources = await ctx.db.query("resources").withIndex("by_circleId", (q: any) => q.eq("circleId", circleId)).collect();
  for (const resource of resources) {
    await deleteIndexed(ctx, "resourceMarks", "by_resourceId", "resourceId", resource._id);
    await ctx.db.delete(resource._id);
  }
  await deleteIndexed(ctx, "messages", "by_circleId", "circleId", circleId);
  await deleteIndexed(ctx, "notifications", "by_circleId_and_createdAt", "circleId", circleId);
  await deleteIndexed(ctx, "activity", "by_circleId_and_createdAt", "circleId", circleId);
  await deleteIndexed(ctx, "reactions", "by_circleId_and_createdAt", "circleId", circleId);
  await deleteIndexed(ctx, "reports", "by_circleId_and_createdAt", "circleId", circleId);
  await deleteIndexed(ctx, "blocks", "by_circleId", "circleId", circleId);
  await deleteIndexed(ctx, "circleMembers", "by_circleId", "circleId", circleId);
  await deleteIndexed(ctx, "presence", "by_circleId", "circleId", circleId);
  await deleteIndexed(ctx, "sessions", "by_circleId_and_completedAt", "circleId", circleId);
  await ctx.db.delete(circleId);
}

export const deleteAccountData = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx: any, args: any) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !user.passwordHash) throw new ConvexError("Your session has expired. Sign in again");
    const now = Date.now();
    let circlesTransferred = 0;
    let circlesDeleted = 0;

    // Owned circles first, while memberships still say who remains.
    const ownedCircles = await ctx.db.query("circles").withIndex("by_ownerId", (q: any) => q.eq("ownerId", user._id)).collect();
    const deletedCircleIds = new Set<string>();
    for (const circle of ownedCircles) {
      const members = await ctx.db.query("circleMembers").withIndex("by_circleId", (q: any) => q.eq("circleId", circle._id)).collect();
      const others = members
        .filter((member: any) => member.userId !== user._id)
        .sort((a: any, b: any) => a.joinedAt - b.joinedAt);
      if (circle.archivedAt || !others.length) {
        await deleteCircleFully(ctx, circle._id);
        deletedCircleIds.add(circle._id);
        circlesDeleted += 1;
        continue;
      }
      const nextAdmin = others[0];
      await ctx.db.patch(nextAdmin._id, { role: "owner" });
      await ctx.db.patch(circle._id, {
        ownerId: nextAdmin.userId,
        ...(circle.sharedMaterialBy === user._id
          ? { sharedMaterialText: null, sharedMaterialName: null, sharedMaterialBy: null, sharedMaterialAt: null, sharedMaterialState: "off" }
          : {}),
        ...(circle.startTogetherBy === user._id
          ? { startTogetherAt: null, startTogetherBy: null, circleSessionId: null, circleSessionState: "idle" }
          : {}),
        ...(circle.circleSessionEndedBy === user._id ? { circleSessionEndedBy: null } : {}),
        updatedAt: now,
      });
      circlesTransferred += 1;
    }

    // Any other circle still pointing at this account for shared
    // material or a countdown loses that reference, nothing else.
    // Indexed lookups only: deletion never scans every circle.
    const referencing = new Map<string, any>();
    for (const [index, field] of [
      ["by_sharedMaterialBy", "sharedMaterialBy"],
      ["by_startTogetherBy", "startTogetherBy"],
      ["by_circleSessionEndedBy", "circleSessionEndedBy"],
    ] as const) {
      const rows = await ctx.db.query("circles").withIndex(index, (q: any) => q.eq(field, user._id)).collect();
      for (const row of rows) referencing.set(row._id, row);
    }
    for (const circle of referencing.values()) {
      if (deletedCircleIds.has(circle._id) || circle.ownerId === user._id) continue;
      const patch: any = {};
      if (circle.sharedMaterialBy === user._id) {
        patch.sharedMaterialText = null; patch.sharedMaterialName = null;
        patch.sharedMaterialBy = null; patch.sharedMaterialAt = null;
        patch.sharedMaterialState = "off";
      }
      if (circle.startTogetherBy === user._id) {
        patch.startTogetherAt = null; patch.startTogetherBy = null;
        patch.circleSessionId = null;
        patch.circleSessionState = "idle";
      }
      if (circle.circleSessionEndedBy === user._id) patch.circleSessionEndedBy = null;
      if (Object.keys(patch).length) await ctx.db.patch(circle._id, { ...patch, updatedAt: now });
    }

    // Own board posts go, with every mark on them. Marks this account
    // left on other people's posts go too, and helpful counts follow.
    const ownResources = await ctx.db.query("resources").withIndex("by_ownerId", (q: any) => q.eq("ownerId", user._id)).collect();
    const ownResourceIds = new Set(ownResources.map((row: any) => row._id));
    for (const resource of ownResources) {
      if (resource.circleId && deletedCircleIds.has(resource.circleId)) continue;
      await deleteIndexed(ctx, "resourceMarks", "by_resourceId", "resourceId", resource._id);
      await ctx.db.delete(resource._id);
    }
    const ownMarks = await ctx.db.query("resourceMarks").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
    const affectedResources = new Set<string>();
    for (const mark of ownMarks) {
      if (ownResourceIds.has(mark.resourceId)) continue;
      if (mark.kind === "helpful") affectedResources.add(mark.resourceId);
      await ctx.db.delete(mark._id);
    }
    // Helpful counts are rebuilt from the remaining marks, one vote
    // per member, not decremented from a possibly stale counter.
    for (const resourceId of affectedResources) {
      const resource = await ctx.db.get(resourceId);
      if (!resource) continue;
      const remaining = await ctx.db.query("resourceMarks")
        .withIndex("by_resourceId_and_kind", (q: any) => q.eq("resourceId", resourceId).eq("kind", "helpful"))
        .collect();
      const voters = new Set(remaining.map((mark: any) => mark.userId));
      await ctx.db.patch(resource._id, { helpfulCount: voters.size, updatedAt: now });
    }

    // Own messages, plus reactions anyone left on them.
    const ownMessages = await ctx.db.query("messages").withIndex("by_userId_and_createdAt", (q: any) => q.eq("userId", user._id)).collect();
    for (const message of ownMessages) {
      await deleteIndexed(ctx, "reactions", "by_targetId", "targetId", message._id);
      await ctx.db.delete(message._id);
    }
    await deleteIndexed(ctx, "messages", "by_targetUserId", "targetUserId", user._id);

    await deleteIndexed(ctx, "notifications", "by_fromUserId_and_createdAt", "fromUserId", user._id);
    await deleteIndexed(ctx, "notifications", "by_toUserId_and_createdAt", "toUserId", user._id);
    await deleteIndexed(ctx, "activity", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "reactions", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "reports", "by_reporterId", "reporterId", user._id);
    await deleteIndexed(ctx, "reports", "by_reportedUserId", "reportedUserId", user._id);
    await deleteIndexed(ctx, "blocks", "by_blockerId", "blockerId", user._id);
    await deleteIndexed(ctx, "blocks", "by_blockedUserId", "blockedUserId", user._id);
    await deleteIndexed(ctx, "circleMembers", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "presence", "by_userId", "userId", user._id);

    await deleteIndexed(ctx, "diagnostics", "by_userId", "userId", user._id);
    const materials = await ctx.db.query("materials").withIndex("by_userId", (q: any) => q.eq("userId", user._id)).collect();
    for (const material of materials) {
      if (material.storageId) {
        try { await ctx.storage.delete(material.storageId); } catch {}
      }
      await ctx.db.delete(material._id);
    }
    await deleteIndexed(ctx, "sessions", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "progress", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "authSessions", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "passwordResets", "by_userId", "userId", user._id);
    await deleteIndexed(ctx, "emailVerifications", "by_userId", "userId", user._id);
    if (user.email) {
      for (const kind of ["signup", "login", "reset", "verify-resend", "delete-account", "change-password"]) {
        const key = attemptKey(kind, user.email);
        const row = await ctx.db.query("authAttempts")
          .withIndex("by_key_and_kind", (q: any) => q.eq("key", key).eq("kind", kind))
          .unique();
        if (row) await ctx.db.delete(row._id);
      }
    }
    await ctx.db.delete(user._id);
    return { deleted: true, circlesTransferred, circlesDeleted };
  },
});

export const deleteAccount = action({
  args: { sessionToken: v.string(), password: v.string() },
  handler: async (ctx: any, args: any) => {
    const account = await ctx.runQuery(internal.accounts.getSessionAccount, {
      sessionTokenHash: sessionTokenHash(args.sessionToken),
    });
    if (!account) throw new ConvexError("Your session has expired. Sign in again");
    const key = attemptKey("delete-account", account.email);
    await ctx.runMutation(internal.accounts.reserveAttempt, {
      key, kind: "delete-account", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000,
    });
    const candidate = await derivePassword(
      String(args.password || ""),
      account.passwordSalt,
      account.passwordIterations,
    );
    if (!constantTimeEqual(candidate, account.passwordHash)) {
      throw new ConvexError("Password is incorrect. Your account was not deleted");
    }
    await ctx.runMutation(internal.accounts.recordAttempt, {
      key, kind: "delete-account", limit: 5, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, success: true,
    });
    const result = await ctx.runMutation(internal.accounts.deleteAccountData, { userId: account.id });
    return {
      ...result,
      message: "Account deleted. Your StudyPulse data is gone from the server.",
    };
  },
});
