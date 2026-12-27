// Placeholder builders until Convex codegen runs against the separate
// StudyPulse project. Codegen will replace this file with exact typed
// builders; function source does not need to change.
import { actionGeneric, internalMutationGeneric, internalQueryGeneric, mutationGeneric, queryGeneric } from "convex/server";

export const query = queryGeneric as any;
export const mutation = mutationGeneric as any;
export const action = actionGeneric as any;
export const internalMutation = internalMutationGeneric as any;
export const internalQuery = internalQueryGeneric as any;
export type QueryCtx = any;
export type MutationCtx = any;
export type ActionCtx = any;
