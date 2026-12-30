import { DEMO, type StatsResponse } from "@trendsetter/core";
import { useEffect, useRef, useState, type Dispatch } from "react";
import { api, playerToday } from "../api";
import { COPY } from "../copy";
import { recordGame, summarize, type Summary } from "../game/history";
import { closestMiss, outcome, resultRequest, type Action, type Game } from "../game/reducer";
import { shareText } from "../game/share";
import { browserStore } from "../storage-browser";

interface Props {
  game: Game;
  dispatch: Dispatch<Action>;
  /** Demo only: start the same puzzle over. */
  onReplay: () => void;
  /** Played after its day, from the archive: no result is posted and it can't extend a streak. */
  fromArchive: boolean;
}

/** Replaces the input when the game ends: verdict, share text, the day's stats and the player's own. */
export function EndOfGame({ game, dispatch, onReplay, fromArchive }: Props) {
  const solved = outcome(game) === "solved";
  const date = game.puzzle.date;
  const demo = date === DEMO;
  // The demo stays out of the player's history, results and the day's stats.
  const [summary] = useState<Summary | null>(() =>
    demo
      ? null
      : summarize(recordGame(browserStore(), date, solved ? game.guesses.length : null, fromArchive), playerToday()),
  );
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const shareRef = useRef<HTMLPreElement>(null);
  const share = shareText(game.puzzle.number, game);

  // One result write per game (idempotent on the server), then the day's stats including it.
  // Runs once when the end screen mounts; the game can't change after that except resultSent.
  const initial = useRef(game);
  useEffect(() => {
    if (demo) return;
    let live = true;
    const request = resultRequest(initial.current);
    // Only same-day plays count in the day's stats.
    const posted =
      fromArchive || initial.current.resultSent || !request
        ? Promise.resolve()
        : api.result(request).then(
            () => dispatch({ type: "resultSent" }),
            () => undefined, // retried on the next load
          );
    void posted
      .then(() => api.stats(date))
      .then(
        (s) => live && setStats(s),
        () => undefined, // the line is simply left out
      );
    return () => {
      live = false;
    };
  }, [date, demo, dispatch, fromArchive]);

  useEffect(() => {
    if (copy === "idle") return;
    const t = setTimeout(() => setCopy("idle"), 2000);
    return () => clearTimeout(t);
  }, [copy]);

  const onCopy = () => {
    navigator.clipboard.writeText(share).then(
      () => setCopy("copied"),
      () => {
        // Select it so the player can copy by hand.
        const pre = shareRef.current;
        const selection = getSelection();
        if (pre && selection) selection.selectAllChildren(pre);
        setCopy("failed");
      },
    );
  };

  const best = closestMiss(game);
  return (
    <div className="verdict">
      {solved ? (
        <p className="l">Got it in {game.guesses.length}.</p>
      ) : (
        <p>
          It was {game.answer}.{best && ` Your closest was ${best.title}, ${best.score}.`}
        </p>
      )}
      <div className="row">
        <pre ref={shareRef}>{share}</pre>
        <button className="copy" type="button" onClick={onCopy}>
          {copy === "copied" ? COPY.copied : copy === "failed" ? COPY.copyFailed : COPY.copy}
        </button>
      </div>
      {summary ? (
        <p className="dim stats">
          {stats && <DayStats stats={stats} when={fromArchive ? "that day" : "today"} />}
          <br />
          <YourStats summary={summary} />
        </p>
      ) : (
        <p className="dim stats">
          <button type="button" className="link" onClick={onReplay}>
            {COPY.playAgain}
          </button>
          {" · "}
          <a className="link" href="/">
            {COPY.today}
          </a>
        </p>
      )}
    </div>
  );
}

function DayStats({ stats, when }: { stats: StatsResponse; when: "today" | "that day" }) {
  const total = stats.outcomes.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const solved = total - (stats.outcomes[stats.outcomes.length - 1] ?? 0);
  const top = stats.topMisses[0];
  return (
    <>
      {Math.round((solved / total) * 100)}% of players got it {when}.
      {top && (
        <>
          {" "}
          <span className="keep">most common miss: {top.title}.</span>
        </>
      )}
    </>
  );
}

function YourStats({ summary: s }: { summary: Summary }) {
  const rate = s.played ? Math.round((s.won / s.played) * 100) : 0;
  return (
    <>
      you: {s.played} played · {rate}% won · streak {s.streak}, best {s.maxStreak} ·{" "}
      <span className="keep">
        solved in 1–6: <span className="num">{s.distribution.join(" ")}</span>
      </span>
    </>
  );
}
