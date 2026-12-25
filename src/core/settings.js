const KEY = 'impossible-elevator';

/** localStorage can be missing or blocked (private windows, sandboxed frames): fall back to memory. */
function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

const saved = read();
const number = (v, min, max, fallback) => (typeof v === 'number' && v >= min && v <= max ? v : fallback);

/** What the visitor chose, plus where they have been. Kept in this browser only. */
export const settings = {
  sound: saved.sound !== false,
  captions: saved.captions !== false,
  calm: typeof saved.calm === 'boolean' ? saved.calm : matchMedia('(prefers-reduced-motion: reduce)').matches,
  look: number(saved.look, 0.4, 2, 1),
  coached: saved.coached === true,
  visited: Array.isArray(saved.visited) ? saved.visited.filter((id) => typeof id === 'string') : [],
};

const listeners = new Set();

export function setSetting(key, value) {
  settings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* keep it for this visit only */ }
  for (const fn of listeners) fn(key, value);
}

export function onSetting(fn) { listeners.add(fn); }
