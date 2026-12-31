import { DEMO, letterPattern, patternLevel, patternRuns, type Curve } from "@trendsetter/core";
import { useState, type ReactNode } from "react";
import { archiveDate } from "./api";
import { COPY } from "./copy";
import { categoryText, longDate } from "./format";
import type { Game } from "./game/reducer";
import { useTheme } from "./theme";
import { Wordmark } from "./title/Wordmark";

interface Props {
  game: Game | null;
  yesterday: Curve | null | undefined;
  /** Screens without a game (the archive list) put their own small text here. */
  children?: ReactNode;
}

export function Header({ game, yesterday, children }: Props) {
  const [theme, toggle] = useTheme();
  const other = theme === "dark" ? "light" : "dark";
  return (
    <header className="top grid">
      <h1 className="mark">
        <Wordmark curve={yesterday} />
      </h1>
      {game && (
        <>
          {game.puzzle.date === DEMO ? (
            <p className="a">
              {COPY.demo}
              <br />
              <span className="dim">{COPY.demoLine}</span>
              <br />
              <a className="link" href="/">
                {COPY.today}
              </a>
            </p>
          ) : (
            <p className="a">
              no. {game.puzzle.number}
              <br />
              <span className="dim">{longDate(game.puzzle.date)}</span>
              {archiveDate && (
                <>
                  <br />
                  <span className="dim">{COPY.fromArchive}</span>
                </>
              )}
            </p>
          )}
          <Clue game={game} />
        </>
      )}
      {!game && children}
      <p className="c">
        {!children && (
          <>
            <a className="link" href="/archive">
              {COPY.archive}
            </a>
            <br />
          </>
        )}
        <button type="button" onClick={toggle} aria-label={`switch to ${other} theme`}>
          {other}
        </button>
      </p>
    </header>
  );
}

function Clue({ game }: { game: Game }) {
  if (game.lookalikes && game.answer) {
    return (
      // Hidden on phones, where the end screen's stats need the room the curve would lose.
      <div className="b similar">
        <p>{COPY.alsoShaped}</p>
        <ol className="alikes">
          {game.lookalikes.map((l, i) => (
            <li key={l.title} className={i ? "dim" : undefined}>
              <span className="num">{l.score}</span>&ensp;{l.title}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (!game.category) {
    return (
      <p className="b">
        {COPY.rules}
        <br />
        <span className="dim">{COPY.categoryLater}</span>
      </p>
    );
  }
  return <Hints game={game} category={game.category} />;
}

/**
 * Only the newest hint step shows: 1 the category, then from the 2nd miss the letter pattern, one level more
 * per miss, with the letters it adds in the accent. The step row goes back to earlier steps, which are lower
 * levels of the newest pattern. A new step brings the view back to the newest.
 */
function Hints({ game, category }: { game: Game; category: string }) {
  const hint = game.letterHint;
  const misses = game.guesses.reduce((n, g) => n + (g.correct ? 0 : 1), 0);
  const level = hint === null ? null : patternLevel(misses);
  const count = level === null ? 1 : level + 2;
  const [picked, setPicked] = useState<{ step: number; count: number } | null>(null);
  const step = picked && picked.count === count ? picked.step : count - 1;
  const pick = (s: number) => setPicked({ step: s, count });

  let shown: ReactNode = categoryText(category);
  if (step > 0 && hint !== null) {
    const pattern = letterPattern(hint, step - 1);
    const runs = patternRuns(pattern, step === 1 ? pattern : letterPattern(hint, step - 2));
    shown = (
      <>
        <span className="dim">{COPY.letters}</span>{" "}
        <span className="pattern">
          {runs.map((r, i) =>
            r.fresh ? (
              <span key={i} className="fresh">
                {r.text}
              </span>
            ) : (
              r.text
            ),
          )}
        </span>
      </>
    );
  }
  return (
    <div className="b">
      <p role="status">{shown}</p>
      {count === 1 ? (
        <p className="dim">{COPY.rules}</p>
      ) : (
        <p className="steps" role="group" aria-label={COPY.hints}>
          <button type="button" aria-label={COPY.previousHint} disabled={step === 0} onClick={() => pick(step - 1)}>
            ‹
          </button>
          {Array.from({ length: count }, (_, s) => (
            <button
              key={s}
              type="button"
              className="num"
              aria-label={`${COPY.hint} ${s + 1}`}
              aria-current={s === step ? "step" : undefined}
              onClick={() => pick(s)}
            >
              {s + 1}
            </button>
          ))}
          <button type="button" aria-label={COPY.nextHint} disabled={step === count - 1} onClick={() => pick(step + 1)}>
            ›
          </button>
        </p>
      )}
    </div>
  );
}
