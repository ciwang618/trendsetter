import { useCallback, useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

/** Also read by the inline script in index.html, before first paint. */
export const THEME_KEY = "trendsetter:theme";

const light = () => matchMedia("(prefers-color-scheme: light)");

function current(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "dark" || chosen === "light") return chosen;
  return light().matches ? "light" : "dark";
}

const listeners = new Set<() => void>();
function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const media = light();
  media.addEventListener("change", onChange);
  return () => {
    listeners.delete(onChange);
    media.removeEventListener("change", onChange);
  };
}

/** The theme in effect: the player's choice, else the system's. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, current);
  const toggle = useCallback(() => {
    const next: Theme = current() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // the choice just won't persist
    }
    for (const l of listeners) l();
  }, []);
  return [theme, toggle];
}
