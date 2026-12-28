import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Expired sessions/tokens and stale rate-limit rows are pruned daily
// in bounded batches (accounts.pruneAuthData).
crons.daily(
  "prune auth data",
  { hourUTC: 3, minuteUTC: 17 },
  internal.accounts.pruneAuthData,
  {},
);

export default crons;
