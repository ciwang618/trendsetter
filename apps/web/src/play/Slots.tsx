import { GUESS_LIMIT } from "@trendsetter/core";
import { normalize } from "@trendsetter/core";
import { memo } from "react";
import type { Guess } from "../game/reducer";

interface Props {
  guesses: readonly Guess[];
  fresh: number | null;
  onHover: (n: number | null) => void;
  onFocus: (n: number | null) => void;
  onPin: (n: number) => void;
}

const SLOTS = Array.from({ length: GUESS_LIMIT }, (_, i) => i + 1);

/** Six slots: a bar in the guess colour, the score large, the name below. A solve fills its slot. */
export const Slots = memo(function Slots({ guesses, fresh, onHover, onFocus, onPin }: Props) {
  return (
    <ol className="slots" aria-label="your guesses">
      {SLOTS.map((n) => {
        const g = guesses[n - 1];
        if (!g) {
          return (
            <li key={n} className="open" aria-hidden="true">
              <span className="score">{n}</span>
            </li>
          );
        }
        const typed = normalize(g.input) !== normalize(g.title);
        const name = (
          <span className="name">
            {typed && <span className="dim">{g.input} → </span>}
            {g.title}
          </span>
        );
        if (g.correct) {
          return (
            <li key={n} className="won">
              <span className="score" />
              <span className="sr">guess {n}: </span>
              {name}
              <span className="sr">, correct</span>
            </li>
          );
        }
        return (
          <li key={n} style={{ "--c": `var(--guess-${n})` }}>
            <button
              type="button"
              aria-label={`guess ${n}: ${g.title}, score ${g.score}. show on chart`}
              onPointerEnter={(e) => e.pointerType === "mouse" && onHover(n)}
              onPointerLeave={(e) => e.pointerType === "mouse" && onHover(null)}
              // Keyboard focus only: a tap focuses the button too, and must stay free to unpin.
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && onFocus(n)}
              onBlur={() => onFocus(null)}
              onClick={() => onPin(n)}
            >
              <span
                className={n === fresh ? "score counting" : "score"}
                style={{ "--score": g.score }}
                aria-hidden="true"
              >
                <span className="value">{g.score}</span>
              </span>
              {name}
            </button>
          </li>
        );
      })}
    </ol>
  );
});
