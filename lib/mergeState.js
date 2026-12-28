// Merge account/server state into device state without dropping local
// work and without letting a stale server copy overwrite newer local
// edits:
// - sessions union by id, local copy wins a tie;
// - a diagnostic the student edited after the last save (signature no
//   longer matches) is newer than the server copy and is kept;
// - synced material only replaces local material when the local copy
//   is empty or untouched since the last save;
// - every circle membership is restored as a list for the switcher,
//   not only the first one.
import { accountProfileFrom } from './account.js';
import { diagnosticSignature, isSameDiagnostic } from './diagnostic.js';
import { normalizeCircleIntensity } from './plan.js';
import { usableDiagnosticQuestions } from './questions.js';

export function cleanCircleList(circles = []) {
  const seen = new Set();
  const out = [];
  for (const circle of Array.isArray(circles) ? circles : []) {
    const code = String(circle?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6 || seen.has(code)) continue;
    seen.add(code);
    out.push({
      code,
      name: String(circle.name || '').slice(0, 80),
      course: String(circle.course || '').slice(0, 80),
      topic: String(circle.topic || '').slice(0, 100),
      capacity: Math.max(2, Math.min(50, Math.round(Number(circle.capacity) || 12))),
      role: circle.role === 'owner' || circle.isAdmin ? 'owner' : 'member',
      isAdmin: Boolean(circle.isAdmin || circle.role === 'owner'),
      personal: {
        minutes: Number(circle.personal?.minutes) > 0 ? Number(circle.personal.minutes) : null,
        energy: Number(circle.personal?.energy) > 0 ? Number(circle.personal.energy) : null,
        intensity: circle.personal?.intensity
          ? normalizeCircleIntensity(circle.personal.intensity) : null,
        materialChoice: ['mine', 'admin', 'change'].includes(circle.personal?.materialChoice)
          ? circle.personal.materialChoice : null,
      },
      joinedAt: Number(circle.joinedAt) || null,
    });
  }
  return out;
}

export function mergeServerState(prev, server) {
  if (!server) return prev;
  const byId = new Map((prev.sessionsList || []).map(x => [x.id, x]));
  for (const session of server.sessions || []) {
    if (session?.id && !byId.has(session.id)) byId.set(session.id, session);
  }
  const sessionsList = [...byId.values()].sort((a, b) => (a.at || 0) - (b.at || 0));

  const diagnostic = server.diagnostic;
  const sameDiagnostic = isSameDiagnostic(prev, diagnostic);
  // Unsaved local edits are newer than any server copy. The saved
  // signature only matches when nothing changed since the last save.
  const localDirty = Boolean(prev.diagnosticSavedSignature)
    && prev.diagnosticSavedSignature !== diagnosticSignature(prev);
  const localHasWork = Boolean(
    prev.course?.trim() || prev.topic?.trim() || prev.materialText
    || prev.diagSubmittedAt || prev.plan,
  );
  const useDiagnostic = Boolean(diagnostic) && !localDirty
    && (!prev.diagnosticSavedAt
      ? !localHasWork || sameDiagnostic
      : diagnostic.savedAt > prev.diagnosticSavedAt || sameDiagnostic);
  const serverQuestions = usableDiagnosticQuestions(diagnostic?.aiQuestions);
  const keepLocalReport = sameDiagnostic && usableDiagnosticQuestions(prev.aiDiagnostic);
  const reportPatch = keepLocalReport
    ? {
      aiDiagnostic: prev.aiDiagnostic,
      aiDiagnosticMode: prev.aiDiagnosticMode,
      diagSubmittedAt: prev.diagSubmittedAt,
      diagReport: prev.diagReport,
      intensityChoice: prev.intensityChoice || diagnostic.intensityChoice || '',
    }
    : serverQuestions
      ? {
        aiDiagnostic: serverQuestions,
        aiDiagnosticMode: '10 AI questions from your material',
        diagSubmittedAt: diagnostic.diagSubmittedAt || null,
        diagReport: diagnostic.diagReport || null,
        intensityChoice: diagnostic.intensityChoice || '',
      }
      : {
        aiDiagnostic: null, aiDiagnosticMode: '', diagSubmittedAt: null,
        diagReport: null, intensityChoice: diagnostic?.intensityChoice || '',
      };

  const syncedMaterial = (server.materials || []).find(material => material.text);
  const useMaterial = Boolean(syncedMaterial) && !localDirty
    && (!prev.materialText
      || (useDiagnostic && syncedMaterial.updatedAt >= (prev.diagnosticSavedAt || 0)));

  const circles = cleanCircleList(server.circles);
  const keepLocalCircle = prev.joined && prev.circleCode
    && circles.some(circle => circle.code === prev.circleCode);
  const restoreCircle = !keepLocalCircle && circles.length ? circles[0] : null;
  const activeCircle = circles.find(circle => circle.code === (restoreCircle?.code || prev.circleCode));

  const profile = server.user?.account
    ? accountProfileFrom(server.user, prev.profile?.sessionExpiresAt, prev.profile || {})
    : prev.profile;

  return {
    ...prev,
    profile,
    lastProfileName: profile?.name || prev.lastProfileName,
    lastProfileEmail: profile?.email || prev.lastProfileEmail || '',
    sessionsList,
    serverProgress: server.progress || prev.serverProgress || null,
    // Restore all circles. When the server list is empty but this
    // device is in a local-only circle, keep the local entry.
    circles: circles.length
      ? circles
      : (prev.circles?.length ? prev.circles : []),
    ...(useDiagnostic ? {
      course: diagnostic.course,
      topic: diagnostic.customTopic?.trim() || diagnostic.topic,
      customTopic: '',
      style: diagnostic.style,
      confidence: diagnostic.confidence,
      energy: diagnostic.energy,
      sleep: diagnostic.sleep,
      stress: diagnostic.stress,
      timeAvailable: diagnostic.timeAvailable,
      calendar: diagnostic.calendar,
      diagAnswers: diagnostic.answers || {},
      scoreBefore: diagnostic.scoreBefore ?? prev.scoreBefore,
      plan: diagnostic.plan || prev.plan,
      diagnosticSavedAt: diagnostic.savedAt,
      ...reportPatch,
      onboarded: prev.onboarded
        || Boolean(diagnostic.course && (diagnostic.topic || diagnostic.customTopic)),
    } : {}),
    ...(useMaterial ? {
      materialText: syncedMaterial.text,
      materialName: syncedMaterial.name || prev.materialName,
      materialSource: syncedMaterial.source || prev.materialSource,
    } : {}),
    ...(restoreCircle ? {
      circleCode: restoreCircle.code,
      joined: true,
      circleName: restoreCircle.name || prev.circleName,
      circleCapacity: restoreCircle.capacity || prev.circleCapacity,
      course: prev.course || restoreCircle.course || '',
      topic: prev.topic || restoreCircle.topic || '',
      circlePersonal: {
        ...prev.circlePersonal,
        ...(restoreCircle.personal.minutes
          ? { minutes: restoreCircle.personal.minutes, minutesChosen: true } : {}),
        ...(restoreCircle.personal.energy ? { energy: restoreCircle.personal.energy } : {}),
        ...(restoreCircle.personal.intensity
          ? { intensity: restoreCircle.personal.intensity } : {}),
        ...(restoreCircle.personal.materialChoice
          ? { materialChoice: restoreCircle.personal.materialChoice } : {}),
      },
    } : {}),
    ...(activeCircle && !restoreCircle ? {
      circleName: prev.circleName || activeCircle.name,
      circleCapacity: activeCircle.capacity || prev.circleCapacity,
    } : {}),
  };
}
