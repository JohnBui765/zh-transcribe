// The choices in the Settings window, remembered in localStorage.
const KEY = `${self.ZH.STORAGE_PREFIX}settings`;
const DEFAULTS = { sensitivity: 6, join: true, includeTimes: false };

// localStorage can be blocked, or hold something that makes no sense. The app must work either way.
export function readSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch { /* then the defaults it is */ }
  const { sensitivity, join, includeTimes } = saved;
  return {
    sensitivity: Number.isInteger(sensitivity) && sensitivity >= 1 && sensitivity <= 8 ? sensitivity : DEFAULTS.sensitivity,
    join: typeof join === 'boolean' ? join : DEFAULTS.join,
    includeTimes: typeof includeTimes === 'boolean' ? includeTimes : DEFAULTS.includeTimes,
  };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* the choices last until the window closes */ }
}

// The slider goes from 1 (ignores more noise) to 8 (catches quieter words). The detector wants the
// opposite: the probability a sound needs to count as speech. 1 → 0.50, 6 → 0.25, 8 → 0.15.
export const thresholdFor = (sensitivity) => (55 - 5 * sensitivity) / 100;
