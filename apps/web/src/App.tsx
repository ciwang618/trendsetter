import { DEMO, addDays, type Curve } from "@trendsetter/core";
import type { Dispatch } from "react";
import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { ApiFailure, api, archiveDate, puzzleDate } from "./api";
import { Chart, type ChartMiss } from "./chart/Chart";
import { COPY } from "./copy";
import { yearSpan } from "./chart/geometry";
import { categoryText } from "./format";
import { Header } from "./Header";
import { EndOfGame } from "./play/EndOfGame";
import { guessedBefore, initialState, outcome, reducer, type Action, type Notice, type State } from "./game/reducer";
import { clearProgress, loadProgress, saveProgress } from "./game/storage";
import { GuessInput } from "./play/GuessInput";
import { Slots } from "./play/Slots";
import { browserStore } from "./storage-browser";

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [date] = useState(puzzleDate);
  // The demo has no yesterday, so its wordmark sits flat.
  const [prev] = useState(() => (date === DEMO ? null : addDays(date, -1)));
  const [noPuzzle, setNoPuzzle] = useState(false);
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
      (e: unknown) => {
        if (!live) return;
        setNoPuzzle(e instanceof ApiFailure && e.code === "bad_date");
        dispatch({ type: "loadFailed" });
      },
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
      {state.phase === "ready" ? (
        <Board state={state} dispatch={dispatch} fromArchive={archiveDate !== null} />
      ) : (
        <div className="chart">
          {state.phase === "error" && (
            <p className="failed">
              {noPuzzle ? COPY.noPuzzle : COPY.network}{" "}
              {!noPuzzle && (
                <>
                  <button type="button" className="link" onClick={retry}>
                    {COPY.retry}
                  </button>
                  {" · "}
                </>
              )}
              {date !== DEMO && (
                <a className="link" href="?demo">
                  {COPY.tryDemo}
                </a>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

type Ready = Extract<State, { phase: "ready" }>;

const resolveGuess = (input: string) => api.resolve(input);

function Board({ state, dispatch, fromArchive }: { state: Ready; dispatch: Dispatch<Action>; fromArchive: boolean }) {
  const { game, pending, notice, fresh } = state;
  const { puzzle, guesses, category } = game;
  const over = outcome(game) !== "playing";

  // Highlight: a hovered row beats a focused one, which beats one pinned by a tap.
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const highlight = hovered ?? focused ?? pinned;

  const misses = useMemo<ChartMiss[]>(
    () => guesses.flatMap((g, i) => (g.correct ? [] : [{ n: i + 1, curve: g.curve }])),
    [guesses],
  );
  const guessed = useMemo(() => new Set(guesses.map((g) => g.title)), [guesses]);
  const [from, to] = yearSpan(puzzle.t0, puzzle.curve.length);
  const subject = game.answer ?? "the mystery article";
  const label = `monthly views of ${subject}, ${from} to ${to}${category ? `, ${categoryText(category)}` : ""}`;

  const submit = useCallback(
    (input: string) => {
      if (guessedBefore(game, input)) {
        dispatch({ type: "rejected", notice: "already_guessed" });
        return;
      }
      const guessNumber = game.guesses.length + 1;
      dispatch({ type: "submitted" });
      api.guess({ date: puzzle.date, input, guessNumber }).then(
        (response) => dispatch({ type: "resolved", date: puzzle.date, guessNumber, input, response }),
        () => dispatch({ type: "rejected", notice: "network" }),
      );
    },
    [game, puzzle.date, dispatch],
  );
  const clearNotice = useCallback(() => dispatch({ type: "noticeCleared" }), [dispatch]);
  const reject = useCallback((notice: Notice) => dispatch({ type: "rejected", notice }), [dispatch]);
  const replay = useCallback(() => {
    const store = browserStore();
    if (store) clearProgress(store, puzzle.date);
    dispatch({ type: "loaded", puzzle, saved: null, sessionId: crypto.randomUUID() });
  }, [puzzle, dispatch]);
  const pin = useCallback((n: number) => setPinned((p) => (p === n ? null : n)), []);
  const unpin = useCallback(() => setPinned(null), []);

  return (
    <>
      <Chart
        t0={puzzle.t0}
        answer={puzzle.curve}
        misses={misses}
        highlight={highlight}
        fresh={fresh}
        label={label}
        word={game.answer}
        drop={fresh !== null && outcome(game) === "solved"}
        onPress={unpin}
      />
      <section className="play grid">
        {over ? (
          <EndOfGame game={game} dispatch={dispatch} onReplay={replay} fromArchive={fromArchive} />
        ) : (
          <GuessInput
            key={guesses.length}
            onSubmit={submit}
            onEdit={clearNotice}
            resolve={resolveGuess}
            onReject={reject}
            notice={notice}
            pending={pending}
            guessed={guessed}
            autoFocus={fresh !== null}
          />
        )}
        <Slots guesses={guesses} fresh={fresh} onHover={setHovered} onFocus={setFocused} onPin={pin} />
      </section>
    </>
  );
}
