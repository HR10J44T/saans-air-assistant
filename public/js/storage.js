const KEY = 'saans.profile.v1';

/**
 * The profile is remembered only in this browser (never on the server). Storage can be
 * unavailable (private mode, blocked cookies), so every access is guarded.
 */
export function loadProfile() {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** @param {object} profile */
export function saveProfile(profile) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    // Storage unavailable — the app still works, it just won't remember the profile.
  }
}
