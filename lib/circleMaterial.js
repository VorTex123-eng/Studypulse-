export function wordCount(text) {
  const clean = String(text || '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

// One source of truth for Circle material state. The choice is a preference
// and is preserved even when the material is not available yet, so realtime
// admin sharing can make the same choice ready without the member reselecting.
export function circleMaterialStatus({
  choice = 'mine',
  ownText = '',
  changedText = '',
  sharedText = '',
  sharedName = '',
  sharedState,
  circleLoaded = false,
  backendDown = false,
  aiConsent = false,
} = {}) {
  const text = choice === 'admin' ? sharedText : choice === 'change' ? changedText : ownText;
  const words = wordCount(text);
  const enough = words >= 20;
  let code = 'ready';
  let message = '';
  if (choice === 'admin' && !enough) {
    if (backendDown || !circleLoaded || sharedState === undefined) {
      code = 'sync-unavailable';
      message = 'Admin material cannot load until the updated circle backend is synced. After sync, the admin only ticks “Share my saved material with this circle” inside StudyPulse and saves settings. It then appears here automatically. No WhatsApp or external sending is needed. Your choice is saved. Use your material or change material for now.';
    } else if (sharedState === 'off') {
      code = 'sharing-off';
      message = 'Admin sharing is off inside StudyPulse. The admin can tick “Share my saved material with this circle” and save settings, then it appears here automatically. No WhatsApp or external sending is needed. Your choice is saved. Use your material or change material for now.';
    } else if (words > 0) {
      code = 'too-short';
      message = 'The admin shared material is too short for Stuck help and practice. Ask them to share a fuller note, or use your material.';
    } else {
      code = 'not-shared';
      message = 'Admin has not shared material inside StudyPulse yet. They only need to tick “Share my saved material with this circle” in Circle settings and save. It will appear here automatically, with no WhatsApp or external sending. Your choice is saved. Use your material or change material for now.';
    }
  } else if (!enough) {
    code = words > 0 ? 'too-short' : 'missing';
    message = choice === 'change'
      ? 'Changed material is missing or too short. Paste or upload a fuller note in setup, or choose another material.'
      : 'Your Diagnostic material is missing or too short. Add it in Diagnostic, or choose admin or changed material.';
  } else if (!aiConsent) {
    code = 'consent-off';
    message = 'Material is ready. Turn on AI consent in setup to use Stuck help and practice.';
  }
  return {
    choice,
    text: text || '',
    words,
    enough,
    ready: enough && aiConsent,
    code,
    message,
    adminLabel: sharedText && enough && choice === 'admin'
      ? `${sharedName || 'Admin material'} · ${words} words shared by admin`
      : (backendDown || !circleLoaded || sharedState === undefined) && !sharedText
        ? 'Waiting for updated circle backend sync'
        : sharedState === 'off' && !sharedText
          ? 'Admin sharing is off'
          : sharedText
            ? `${sharedName || 'Admin material'} · ${wordCount(sharedText)} words shared by admin`
            : 'Admin has not shared material yet',
  };
}
