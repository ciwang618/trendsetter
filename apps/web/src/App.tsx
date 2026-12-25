import { addDays, type Curve } from "@trendsetter/core";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { api, today } from "./api";
import { Chart, type ChartMiss } from "./chart/Chart";
import { COPY } from "./copy";
import { yearSpan } from "./chart/geometry";
import { withArticle } from "./format";
import { Header } from "./Header";
import { initialState, outcome, reducer, type Game } from "./game/reducer";
import { loadProgress, saveProgress } from "./game/storage";
import { browserStore } from "./storage-browser";

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [date] = useState(today);
  const [prev] = useState(() => addDays(date, -1));
  // undefined while loading; null when there is no yesterday to draw.
  const [yesterday, setYesterday] = useState<Curve | null | undefined>(prev ? undefined : null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.puzzle(date).then(
      (puzzle) => {
        if (!live) return;
        const store = browserStore();
        const saved = store ? loadProgress(store, puzzle) : null;
        dispatch({ type: "loaded", puzzle, saved, sessionId: crypto.randomUUID() });
      },
      () => live && dispatch({ type: "loadFailed" }),
    );
    return () => {
      live = false;
    };
  }, [date, attempt]);

  // Yesterday's curve only shapes the wordmark; without it the word sits flat.
  useEffect(() => {
    if (!prev) return;
    let live = true;
    api.puzzle(prev).then(
      (p) => live && setYesterday(p.curve),
      () => live && setYesterday(null),
    );
    return () => {
      live = false;
    };
  }, [prev]);

  const game = state.phase === "ready" ? state.game : null;

  useEffect(() => {
    const store = browserStore();
    if (game && store && game.guesses.length > 0) saveProgress(store, game.puzzle.date, game);
  }, [game]);

  const retry = useCallback(() => {
    dispatch({ type: "retried" });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <div className="screen">
      <Header game={game} yesterday={yesterday} />
      {game ? (
        <Board game={game} />
      ) : (
        <div className="chart">
          {state.phase === "error" && (
            <p className="failed">
              {COPY.network}{" "}
              <button type="button" className="link" onClick={retry}>
                {COPY.retry}
              </button>
            </p>
          )}
        </div>
      )}
      <section className="play grid" aria-label="your guesses" />
    </div>
  );
}

function Board({ game }: { game: Game }) {
  const { puzzle, guesses, category, lookalikes } = game;
  const over = outcome(game) !== "playing";
  const misses = useMemo<ChartMiss[]>(
    () => guesses.flatMap((g, i) => (g.correct ? [] : [{ n: i + 1, curve: g.curve }])),
    [guesses],
  );
  const [from, to] = yearSpan(puzzle.t0, puzzle.curve.length);
  const label = `monthly views of the mystery article, ${from} to ${to}${category ? `: ${withArticle(category)}` : ""}`;
  return (
    <Chart
      t0={puzzle.t0}
      answer={puzzle.curve}
      misses={misses}
      alike={over ? (lookalikes?.[0]?.curve ?? null) : null}
      highlight={null}
      label={label}
    />
  );
}
