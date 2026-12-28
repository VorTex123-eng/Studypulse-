import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// StudyPulse Phase 1 data model.
// Identity is a device-held guest id plus a high-entropy guest token.
// Only the SHA-256 hash of the token is stored. Real account sign-in can
// later attach an auth subject to the same user row without changing the
// circle, session or progress tables.
export const presenceStatus = v.union(
  v.literal("ready"),
  v.literal("focusing"),
  v.literal("idle"),
  v.literal("studying"),
  v.literal("break"),
  v.literal("paused"),
  v.literal("away"),
  v.literal("finished"),
);
export const messageKind = v.union(
  v.literal("chat"),
  v.literal("system"),
  v.literal("checkin"),
  v.literal("encourage"),
  v.literal("nudge"),
  v.literal("stuck"),
  v.literal("done"),
);
export const resourceKind = v.union(
  v.literal("past-question"),
  v.literal("note"),
  v.literal("pitfall"),
  v.literal("stuck"),
  v.literal("link"),
);
export const diagnosticQuestionValidator = v.object({
  q: v.string(),
  options: v.array(v.string()),
  answer: v.number(),
  why: v.optional(v.string()),
  focus: v.optional(v.string()),
  topic: v.optional(v.string()),
});
export const diagnosticReportValidator = v.object({
  total: v.number(),
  correct: v.number(),
  score: v.number(),
  weakTopics: v.array(v.string()),
  strongTopics: v.array(v.string()),
  recommendation: v.string(),
  advice: v.string(),
});
export const planValidator = v.object({
  minutes: v.number(),
  intensity: v.string(),
  gapFocus: v.string(),
  recovery: v.union(v.null(), v.object({ minutes: v.number(), suggestion: v.string() })),
  why: v.array(v.string()),
  topic: v.string(),
  style: v.string(),
  difficultyStart: v.number(),
  burnoutRisk: v.string(),
});

export default defineSchema({
  users: defineTable({
    guestId: v.string(),
    tokenHash: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    isGuest: v.boolean(),
    authSubject: v.optional(v.string()),
    passwordHash: v.optional(v.string()),
    passwordSalt: v.optional(v.string()),
    passwordIterations: v.optional(v.number()),
    passwordUpdatedAt: v.optional(v.number()),
    accountCreatedAt: v.optional(v.number()),
    emailVerifiedAt: v.optional(v.number()),
    materialSync: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index("by_guestId", ["guestId"])
    .index("by_email", ["email"])
    .index("by_authSubject", ["authSubject"]),

  authSessions: defineTable({
    userId: v.id("users"),
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    lastSeenAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  passwordResets: defineTable({
    userId: v.id("users"),
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  emailVerifications: defineTable({
    userId: v.id("users"),
    email: v.string(),
    tokenHash: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  authAttempts: defineTable({
    key: v.string(),
    kind: v.string(),
    count: v.number(),
    windowStartedAt: v.number(),
    lockedUntil: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_key_and_kind", ["key", "kind"])
    .index("by_updatedAt", ["updatedAt"]),

  circles: defineTable({
    code: v.string(),
    name: v.optional(v.string()),
    capacity: v.optional(v.number()),
    pinnedAnnouncement: v.optional(v.string()),
    startTogetherAt: v.optional(v.union(v.number(), v.null())),
    startTogetherBy: v.optional(v.union(v.id("users"), v.null())),
    previousCode: v.optional(v.string()),
    // Old code works for existing members only during a short grace
    // window after a reset, then it is revoked for everyone.
    previousCodeExpiresAt: v.optional(v.number()),
    circleSessionId: v.optional(v.union(v.string(), v.null())),
    circleSessionState: v.optional(v.union(v.literal("idle"), v.literal("countdown"), v.literal("active"), v.literal("ended"))),
    circleSessionEndedAt: v.optional(v.union(v.number(), v.null())),
    circleSessionEndedBy: v.optional(v.union(v.id("users"), v.null())),
    sharedMaterialText: v.optional(v.union(v.string(), v.null())),
    sharedMaterialName: v.optional(v.union(v.string(), v.null())),
    sharedMaterialBy: v.optional(v.union(v.id("users"), v.null())),
    sharedMaterialAt: v.optional(v.union(v.number(), v.null())),
    sharedMaterialState: v.optional(v.union(v.literal("never"), v.literal("shared"), v.literal("off"))),
    ownerId: v.id("users"),
    course: v.string(),
    topic: v.string(),
    sharedTargetMinutes: v.number(),
    intensity: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    archivedAt: v.optional(v.number()),
  })
    .index("by_code", ["code"])
    .index("by_previousCode", ["previousCode"])
    .index("by_ownerId", ["ownerId"])
    .index("by_ownerId_and_createdAt", ["ownerId", "createdAt"])
    .index("by_sharedMaterialBy", ["sharedMaterialBy"])
    .index("by_startTogetherBy", ["startTogetherBy"])
    .index("by_circleSessionEndedBy", ["circleSessionEndedBy"]),

  circleMembers: defineTable({
    circleId: v.id("circles"),
    userId: v.id("users"),
    role: v.union(v.literal("owner"), v.literal("member")),
    muted: v.optional(v.boolean()),
    personalMinutes: v.optional(v.number()),
    personalEnergy: v.optional(v.number()),
    personalIntensity: v.optional(v.string()),
    materialChoice: v.optional(v.union(v.literal("mine"), v.literal("admin"), v.literal("change"))),
    personalSetupUpdatedAt: v.optional(v.number()),
    joinedAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index("by_circleId", ["circleId"])
    .index("by_userId", ["userId"])
    .index("by_circleId_and_userId", ["circleId", "userId"]),

  presence: defineTable({
    circleId: v.id("circles"),
    userId: v.id("users"),
    status: presenceStatus,
    topic: v.string(),
    progress: v.number(),
    checkin: v.string(),
    // Client heartbeat version: a stale tab with an older version
    // cannot overwrite newer presence.
    version: v.optional(v.number()),
    lastSeenAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_circleId", ["circleId"])
    .index("by_userId", ["userId"])
    .index("by_circleId_and_userId", ["circleId", "userId"]),

  messages: defineTable({
    circleId: v.id("circles"),
    userId: v.id("users"),
    kind: messageKind,
    text: v.string(),
    targetUserId: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_circleId", ["circleId"])
    .index("by_circleId_and_createdAt", ["circleId", "createdAt"])
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_targetUserId", ["targetUserId"]),

  resources: defineTable({
    circleId: v.optional(v.id("circles")),
    ownerId: v.id("users"),
    kind: resourceKind,
    title: v.string(),
    topic: v.string(),
    body: v.optional(v.string()),
    helpfulCount: v.number(),
    resolved: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_circleId", ["circleId"])
    .index("by_ownerId", ["ownerId"])
    .index("by_circleId_and_createdAt", ["circleId", "createdAt"]),

  resourceMarks: defineTable({
    resourceId: v.id("resources"),
    userId: v.id("users"),
    kind: v.union(v.literal("helpful"), v.literal("resolved")),
    createdAt: v.number(),
  })
    .index("by_resourceId", ["resourceId"])
    .index("by_userId", ["userId"])
    .index("by_resourceId_and_kind", ["resourceId", "kind"])
    .index("by_resourceId_and_userId_and_kind", ["resourceId", "userId", "kind"]),

  notifications: defineTable({
    circleId: v.id("circles"), fromUserId: v.id("users"), toUserId: v.id("users"),
    kind: v.union(v.literal("nudge"), v.literal("encourage"), v.literal("start-together"), v.literal("start-cancelled"), v.literal("session-finished"), v.literal("session-ended"), v.literal("member-joined"), v.literal("member-left"), v.literal("member-removed"), v.literal("circle-deleted"), v.literal("material-shared")),
    text: v.string(), readAt: v.optional(v.number()), createdAt: v.number(),
  }).index("by_toUserId_and_createdAt", ["toUserId", "createdAt"])
    .index("by_toUserId_and_circleId_and_createdAt", ["toUserId", "circleId", "createdAt"])
    .index("by_circleId_and_createdAt", ["circleId", "createdAt"])
    .index("by_fromUserId_and_createdAt", ["fromUserId", "createdAt"]),
  activity: defineTable({
    circleId: v.id("circles"), userId: v.id("users"), kind: v.string(), text: v.string(), createdAt: v.number(),
  }).index("by_circleId_and_createdAt", ["circleId", "createdAt"])
    .index("by_userId", ["userId"]),
  reactions: defineTable({
    circleId: v.id("circles"), userId: v.id("users"), targetType: v.string(), targetId: v.string(), emoji: v.string(), createdAt: v.number(),
  }).index("by_circleId_and_createdAt", ["circleId", "createdAt"])
    .index("by_circleId_and_targetId", ["circleId", "targetId"])
    .index("by_circleId_and_userId_and_targetId", ["circleId", "userId", "targetId"])
    .index("by_userId", ["userId"])
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_targetId", ["targetId"]),
  reports: defineTable({
    circleId: v.id("circles"), reporterId: v.id("users"), reportedUserId: v.id("users"), reason: v.string(), createdAt: v.number(),
  }).index("by_circleId_and_createdAt", ["circleId", "createdAt"])
    .index("by_circleId_and_reporterId_and_reportedUserId", ["circleId", "reporterId", "reportedUserId"])
    .index("by_reporterId", ["reporterId"])
    .index("by_reporterId_and_createdAt", ["reporterId", "createdAt"])
    .index("by_reportedUserId", ["reportedUserId"]),
  blocks: defineTable({
    blockerId: v.id("users"), blockedUserId: v.id("users"),
    // Blocks are per circle. Legacy rows without a circleId apply
    // everywhere until the owner unblocks them.
    circleId: v.optional(v.id("circles")),
    createdAt: v.number(),
  }).index("by_blockerId", ["blockerId"])
    .index("by_blockerId_and_circleId", ["blockerId", "circleId"])
    .index("by_circleId", ["circleId"])
    .index("by_blockerId_and_createdAt", ["blockerId", "createdAt"])
    .index("by_blockedUserId", ["blockedUserId"])
    .index("by_blockerId_and_blockedUserId", ["blockerId", "blockedUserId"]),
  diagnostics: defineTable({
    userId: v.id("users"),
    course: v.string(),
    topic: v.string(),
    customTopic: v.string(),
    style: v.string(),
    confidence: v.number(),
    energy: v.number(),
    sleep: v.number(),
    stress: v.number(),
    timeAvailable: v.number(),
    calendar: v.string(),
    answers: v.record(v.string(), v.number()),
    scoreBefore: v.optional(v.number()),
    plan: v.optional(planValidator),
    // The marked report itself, so merging server state or signing in
    // on a second phone keeps questions, score and weak topics.
    aiQuestions: v.optional(v.array(diagnosticQuestionValidator)),
    diagReport: v.optional(diagnosticReportValidator),
    diagSubmittedAt: v.optional(v.number()),
    intensityChoice: v.optional(v.string()),
    clientSavedAt: v.optional(v.number()),
    savedAt: v.number(),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),

  materials: defineTable({
    userId: v.id("users"),
    diagnosticId: v.optional(v.id("diagnostics")),
    name: v.string(),
    source: v.union(v.literal("paste"), v.literal("upload"), v.literal("none")),
    wordCount: v.number(),
    charCount: v.number(),
    contentHash: v.string(),
    // Phase 1 stores metadata only from the client. These fields are ready
    // for a later explicit upload step, Convex file storage or LLM grounding.
    text: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_and_contentHash", ["userId", "contentHash"]),

  sessions: defineTable({
    userId: v.id("users"),
    circleId: v.optional(v.id("circles")),
    clientSessionId: v.string(),
    course: v.string(),
    topic: v.string(),
    minutes: v.number(),
    correct: v.number(),
    answered: v.number(),
    score: v.optional(v.number()),
    energy: v.number(),
    stress: v.number(),
    fuzzy: v.string(),
    reflection: v.string(),
    completedAt: v.number(),
    // Server insertion time, for rate limiting. completedAt is the
    // client's clock and can be backdated for offline sync.
    createdAt: v.optional(v.number()),
  })
    .index("by_userId", ["userId"])
    .index("by_userId_and_createdAt", ["userId", "createdAt"])
    .index("by_userId_and_completedAt", ["userId", "completedAt"])
    .index("by_userId_and_clientSessionId", ["userId", "clientSessionId"])
    .index("by_circleId_and_completedAt", ["circleId", "completedAt"]),

  progress: defineTable({
    userId: v.id("users"),
    totalSessions: v.number(),
    totalMinutes: v.number(),
    totalCorrect: v.number(),
    totalAnswered: v.number(),
    lastSessionAt: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_userId", ["userId"]),
});
