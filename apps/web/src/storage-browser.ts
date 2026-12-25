import type { KeyValueStore } from "./game/storage";

/** localStorage, or null where the browser blocks it (reading the property can throw). */
export function browserStore(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
