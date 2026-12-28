// Local storage safety. State is capped before it is written and a
// quota failure prunes the bulkiest history and retries once, with a
// notice for the student instead of a silent catch or a crash.
export const MAX_LOCAL_SESSIONS = 200;
export const MAX_LOCAL_RESOURCES = 100;
export const MAX_BOARD_MARKS = 200;

export function capLocalState(state = {}) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) state = {};
  const sessionsList = (Array.isArray(state.sessionsList) ? state.sessionsList : [])
    .filter(session => session && typeof session === 'object' && session.id);
  const resources = (Array.isArray(state.resources) ? state.resources : [])
    .filter(resource => resource && typeof resource === 'object' && resource.title);
  const boardMarks = state.boardMarks && typeof state.boardMarks === 'object'
    ? state.boardMarks : {};
  const markEntries = Object.entries(boardMarks);
  return {
    ...state,
    diagAnswers: state.diagAnswers && typeof state.diagAnswers === 'object' && !Array.isArray(state.diagAnswers)
      ? state.diagAnswers : {},
    circles: Array.isArray(state.circles) ? state.circles : [],
    circlePersonal: state.circlePersonal && typeof state.circlePersonal === 'object'
      ? state.circlePersonal : { minutes: null, minutesChosen: false, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    sessionsList: sessionsList.slice(-MAX_LOCAL_SESSIONS),
    resources: resources.slice(0, MAX_LOCAL_RESOURCES),
    boardMarks: markEntries.length > MAX_BOARD_MARKS
      ? Object.fromEntries(markEntries.slice(-MAX_BOARD_MARKS))
      : boardMarks,
    pendingBoardMarks: (Array.isArray(state.pendingBoardMarks)
      ? state.pendingBoardMarks : []).slice(-50),
  };
}

// Harder prune for a quota retry: keep the newest sessions and drop
// derived summaries that can be rebuilt.
export function pruneForQuota(state = {}) {
  const capped = capLocalState(state);
  return {
    ...capped,
    sessionsList: capped.sessionsList.slice(-50),
    resources: capped.resources.slice(0, 25),
    boardMarks: {},
    pitfallsSummary: null,
    reflectionAnalysis: null,
    stuckAnswer: null,
  };
}

// Returns { ok, pruned, state } where state is what was actually saved.
export function saveLocalState(storage, key, state) {
  const capped = capLocalState(state);
  try {
    storage?.setItem(key, JSON.stringify(capped));
    return { ok: true, pruned: capped.sessionsList.length !== (state.sessionsList?.length || 0), state: capped };
  } catch {
    const pruned = pruneForQuota(capped);
    try {
      storage?.setItem(key, JSON.stringify(pruned));
      return { ok: true, pruned: true, state: pruned };
    } catch {
      return { ok: false, pruned: true, state: pruned };
    }
  }
}
