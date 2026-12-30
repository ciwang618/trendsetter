import type { ArchiveResponse } from "@trendsetter/core";
import { useEffect, useMemo, useState } from "react";
import { api, playerToday } from "../api";
import { COPY } from "../copy";
import { longDate } from "../format";
import { loadHistories } from "../game/history";
import { progressKey } from "../game/storage";
import { Header } from "../Header";
import { browserStore } from "../storage-browser";
import { archiveDays, monthBounds, monthLabel, pickMonth, shiftMonth, type ArchiveDay } from "./days";
import "./archive.css";

/** The archive: one month of past puzzles on one screen, paged by month. */
export default function Archive() {
  const [today] = useState(playerToday);
  const [first, last] = monthBounds(today);
  const [month, setMonth] = useState(() => pickMonth(new URLSearchParams(location.search).get("month"), today));
  const [response, setResponse] = useState<ArchiveResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.archive(month).then(
      (r) => {
        if (!live) return;
        setResponse(r);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [month, attempt]);

  // This player's results: read once per month shown, not per render.
  const days = useMemo<ArchiveDay[]>(() => {
    if (!response || response.month !== month) return [];
    const store = browserStore();
    const has = (date: string) => {
      try {
        return store?.getItem(progressKey(date)) != null;
      } catch {
        return false;
      }
    };
    return archiveDays(response, today, loadHistories(store), has);
  }, [response, month, today]);

  const go = (m: string) => {
    setMonth(m);
    history.replaceState(null, "", m === last ? "/archive" : `/archive?month=${m}`);
  };
  const loaded = response?.month === month;

  return (
    <div className="screen archive">
      <Header game={null} yesterday={null}>
        <p className="a">
          {COPY.archive}
          <br />
          <span className="dim">{monthLabel(month)}</span>
        </p>
        <p className="b dim">{COPY.archiveRules}</p>
      </Header>

      <div className="month">
        {failed ? (
          <p>
            {COPY.network}{" "}
            <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>
              {COPY.retry}
            </button>
          </p>
        ) : loaded && days.length === 0 ? (
          <p className="dim">{COPY.archiveEmpty}</p>
        ) : (
          <ol className="days" aria-label={`puzzles in ${monthLabel(month)}`} aria-busy={!loaded}>
            {days.map((d) => (
              <Day key={d.date} day={d} />
            ))}
          </ol>
        )}
      </div>

      <nav className="pages grid" aria-label="months">
        <p className="prev">
          {month > first && (
            <button type="button" className="link" onClick={() => go(shiftMonth(month, -1))}>
              ← {monthLabel(shiftMonth(month, -1))}
            </button>
          )}
        </p>
        <p className="home">
          <a className="link" href="/">
            {COPY.today}
          </a>
        </p>
        <p className="next">
          {month < last && (
            <button type="button" className="link" onClick={() => go(shiftMonth(month, 1))}>
              {monthLabel(shiftMonth(month, 1))} →
            </button>
          )}
        </p>
      </nav>
    </div>
  );
}

function status(day: ArchiveDay): string {
  switch (day.state.kind) {
    case "won":
      return `${day.state.guesses}/6`;
    case "lost":
      return COPY.missed;
    case "playing":
      return COPY.playing;
    case "open":
      return day.today ? COPY.todayCell : "";
  }
}

/** One day: the day of the month large, its puzzle number and how it went small. A solve fills the cell. */
function Day({ day }: { day: ArchiveDay }) {
  const text = status(day);
  const label = `no. ${day.number}, ${longDate(day.date)}${text ? `: ${day.state.kind === "won" ? `solved in ${text}` : text}` : ""}`;
  return (
    <li className={`day ${day.state.kind}`}>
      <a href={day.today ? "/" : `/archive/${day.date}`} aria-label={label}>
        <span className="big" aria-hidden="true">
          {Number(day.date.slice(8))}
        </span>
        <span className="small" aria-hidden="true">
          no. {day.number}
          {text && <span className="status"> · {text}</span>}
        </span>
      </a>
    </li>
  );
}
