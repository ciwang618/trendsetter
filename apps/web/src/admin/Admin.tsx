import {
  EPOCH,
  LOOKALIKE_COUNT,
  MAX_DIFFICULTY,
  MIN_ANSWER_MONTHS,
  addDays,
  isEditableDate,
  isFillableDate,
  letterPattern,
  normalize,
  poolDecode,
  poolScores,
  toDisplay,
  topRows,
  type AdminPage,
  type AdminPuzzle,
  type Curve,
  type IsoDate,
} from "@trendsetter/core";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Chart, type ChartMiss } from "../chart/Chart";
import { createAdminClient, type Pool } from "./client";
import "./admin.css";

const client = createAdminClient();
/** Days shown on the schedule, and the window in which an empty day is a warning. */
const SCHEDULE_DAYS = 60;
const WARN_DAYS = 14;
/** Candidates listed from the pool; five are picked. */
const SHOWN = 20;

const utcToday = (): IsoDate => new Date().toISOString().slice(0, 10);
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface Ranked {
  slot: number;
  title: string;
  score: number;
  /** Shares the answer's name: probably a near-duplicate, not a lookalike. */
  similar: boolean;
}

function poolCurve(pool: Pool, slot: number): Curve | null {
  const row = pool.rowOf.get(slot);
  if (row === undefined) return null;
  return Array.from(pool.curves.subarray(row * pool.months, (row + 1) * pool.months), poolDecode);
}

export default function Admin() {
  const today = useMemo(() => utcToday(), []);
  // From yesterday, so a started day that's still empty can be filled (never before EPOCH).
  const first = useMemo(() => {
    const y = addDays(today, -1) ?? today;
    return y < EPOCH ? EPOCH : y;
  }, [today]);
  const dates = useMemo(
    () => Array.from({ length: SCHEDULE_DAYS }, (_, i) => addDays(first, i)).filter((d): d is IsoDate => d !== null),
    [first],
  );
  const [schedule, setSchedule] = useState<Map<IsoDate, AdminPuzzle> | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [pool, setPool] = useState<Pool | null>(null);
  const [poolError, setPoolError] = useState<string | null>(null);

  const [date, setDate] = useState<IsoDate | null>(null);
  const [query, setQuery] = useState("");
  const [candidate, setCandidate] = useState<AdminPage | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  // null until the admin picks: then the best five that don't share the answer's name.
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [category, setCategory] = useState("");
  const [difficulty, setDifficulty] = useState<number | null>(null);
  const [letterHint, setLetterHint] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSchedule = useCallback(() => {
    const last = dates[dates.length - 1] ?? first;
    client.puzzles(first, last).then(
      (list) => {
        setSchedule(new Map(list.map((p) => [p.date, p])));
        setScheduleError(null);
      },
      (e: unknown) => setScheduleError(message(e)),
    );
  }, [dates, first]);

  useEffect(loadSchedule, [loadSchedule]);
  useEffect(() => {
    client.pool().then(setPool, (e: unknown) => setPoolError(message(e)));
  }, []);

  // The pool scored against the candidate: once per candidate (about 13M steps), not per render.
  const ranked = useMemo<Ranked[]>(() => {
    if (!candidate || !pool) return [];
    const scores = poolScores(candidate.curve, pool.curves, pool.months);
    const name = normalize(candidate.title);
    return topRows(scores, SHOWN, (row) => pool.slots[row] === candidate.slot).map((row) => {
      const title = pool.titles[row] ?? "?";
      const other = normalize(title);
      return { slot: pool.slots[row] ?? -1, title, score: scores[row] ?? 0, similar: other.includes(name) || name.includes(other) };
    });
  }, [candidate, pool]);

  const showCandidate = useCallback((page: AdminPage, existing: AdminPuzzle | null) => {
    setCandidate(page);
    setLookupError(null);
    setStatus(null);
    setLetterHint(existing?.letterHint ?? letterPattern(page.title));
    setCategory(existing?.category ?? "");
    setDifficulty(existing?.difficulty ?? null);
    setChosen(existing ? existing.lookalikes.map((l) => l.slot) : null);
  }, []);

  const picked = useMemo(
    () => chosen ?? ranked.filter((r) => !r.similar).slice(0, LOOKALIKE_COUNT).map((r) => r.slot),
    [chosen, ranked],
  );

  const lookup = (q: { q: string } | { slot: number }, existing: AdminPuzzle | null = null) => {
    client.page(q).then(
      (page) => showCandidate(page, existing),
      (e: unknown) => {
        setCandidate(null);
        setLookupError(message(e));
      },
    );
  };

  const openDate = (d: IsoDate) => {
    setDate(d);
    setStatus(null);
    const existing = schedule?.get(d) ?? null;
    if (existing) lookup({ slot: existing.answerSlot }, existing);
  };

  const titleOf = useMemo(() => {
    const map = new Map<number, string>();
    for (const r of ranked) map.set(r.slot, r.title);
    const existing = date ? schedule?.get(date) : undefined;
    for (const l of existing?.lookalikes ?? []) map.set(l.slot, l.title);
    return map;
  }, [ranked, schedule, date]);

  const misses = useMemo<ChartMiss[]>(() => {
    if (!pool) return [];
    return picked.flatMap((slot, i) => {
      const c = poolCurve(pool, slot);
      return c ? [{ n: i + 1, curve: toDisplay(c) }] : [];
    });
  }, [picked, pool]);
  const answerCurve = useMemo(() => (candidate ? toDisplay(candidate.curve) : null), [candidate]);

  const problems: string[] = [];
  if (!date) problems.push("Pick a date on the schedule.");
  else if (!isEditableDate(date) && (schedule?.has(date) || !isFillableDate(date))) {
    problems.push("This date is read-only: its day has started and it already has a puzzle.");
  }
  if (!candidate) problems.push("Find an answer.");
  else {
    if (candidate.months < MIN_ANSWER_MONTHS) problems.push(`The answer has ${candidate.months} months of data; it needs ${MIN_ANSWER_MONTHS}.`);
    if (candidate.usedOn && candidate.usedOn !== date) problems.push(`Already the answer on ${candidate.usedOn}.`);
  }
  if (picked.length !== LOOKALIKE_COUNT) problems.push(`Pick ${LOOKALIKE_COUNT} lookalikes (${picked.length} now).`);
  if (!category.trim()) problems.push("Add a category.");
  if (!letterHint.trim()) problems.push("Add a letter hint.");

  const toggle = (slot: number) =>
    setChosen(picked.includes(slot) ? picked.filter((s) => s !== slot) : picked.length < LOOKALIKE_COUNT ? [...picked, slot] : picked);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (problems.length > 0 || !date || !candidate) return;
    setBusy(true);
    client
      .save(date, { answerSlot: candidate.slot, category: category.trim(), difficulty, letterHint, lookalikeSlots: picked })
      .then(
        (saved) => {
          setStatus(`Saved ${saved.date}: ${saved.answer}. Exact scores ${saved.lookalikes.map((l) => l.score).join(", ")}.`);
          setCandidate({ ...candidate, usedOn: saved.date });
          loadSchedule();
        },
        (err: unknown) => setStatus(message(err)),
      )
      .finally(() => setBusy(false));
  };

  const remove = () => {
    if (!date || !window.confirm(`Delete the puzzle for ${date}?`)) return;
    setBusy(true);
    client
      .remove(date)
      .then(
        () => {
          setStatus(`Deleted ${date}.`);
          if (candidate) setCandidate({ ...candidate, usedOn: null });
          loadSchedule();
        },
        (err: unknown) => setStatus(message(err)),
      )
      .finally(() => setBusy(false));
  };

  const existing = date ? (schedule?.get(date) ?? null) : null;
  const upcoming = dates.filter((d) => d >= today).slice(0, WARN_DAYS);
  const gaps = schedule ? upcoming.filter((d) => !schedule.has(d)).length : 0;

  return (
    <div className="admin grid">
      <section className="schedule" aria-labelledby="schedule-h">
        <h1 id="schedule-h">schedule</h1>
        {scheduleError && <p className="problem">{scheduleError}</p>}
        {schedule && (
          <p className={gaps > 0 ? "problem" : "dim"}>
            {gaps > 0 ? `${gaps} empty in the next ${WARN_DAYS} days` : `next ${WARN_DAYS} days filled`}
          </p>
        )}
        <ol>
          {dates.map((d) => {
            const p = schedule?.get(d);
            const warn = !p && upcoming.includes(d);
            return (
              <li key={d}>
                <button
                  type="button"
                  className={`day${d === date ? " on" : ""}${warn ? " problem" : ""}`}
                  aria-current={d === date ? "true" : undefined}
                  onClick={() => openDate(d)}
                >
                  <span>{d}</span>
                  <span className={p ? "" : "dim"}>{p ? p.answer : "empty"}</span>
                  {p && !p.editable && <span className="dim">locked</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="candidate" aria-labelledby="candidate-h">
        <h1 id="candidate-h">{date ? `puzzle for ${date}` : "candidate"}</h1>
        <form
          className="find"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) lookup({ q: query });
          }}
        >
          <label>
            <span className="sr">article</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="article title or alias" />
          </label>
          <button type="submit">find</button>
        </form>
        {lookupError && <p className="problem">{lookupError}</p>}

        {candidate && answerCurve && (
          <>
            <p>
              <strong>{candidate.title}</strong>{" "}
              <span className="dim">
                slot {candidate.slot} · {candidate.months} months · {candidate.botMonths} bot-corrected
                {candidate.usedOn ? ` · answer on ${candidate.usedOn}` : ""}
              </span>
            </p>
            <div className="plot">
              <Chart
                t0={candidate.t0}
                answer={answerCurve}
                misses={misses}
                highlight={null}
                fresh={null}
                word={null}
                drop={false}
                label={`${candidate.title} and its picked lookalikes`}
              />
            </div>

            <h2>lookalikes</h2>
            {poolError && <p className="problem">{poolError}</p>}
            {!pool && !poolError && <p className="dim">loading the pool…</p>}
            <ol className="ranked">
              {/* Picked ones not in the top list (a saved puzzle's) stay visible so they can be unpicked. */}
              {[
                ...ranked,
                ...picked
                  .filter((s) => !ranked.some((r) => r.slot === s))
                  .map((s) => ({ slot: s, title: titleOf.get(s) ?? `slot ${s}`, score: Number.NaN, similar: false })),
              ].map((r) => {
                const n = picked.indexOf(r.slot);
                return (
                  <li key={r.slot}>
                    <label>
                      <input type="checkbox" checked={n >= 0} onChange={() => toggle(r.slot)} />
                      <span className="swatch" style={n >= 0 ? { "--c": `var(--guess-${n + 1})` } : undefined} />
                      <span>{r.title}</span>
                      <span className="dim">{Number.isNaN(r.score) ? "saved" : `≈${r.score}`}</span>
                      {r.similar && <span className="dim">same name?</span>}
                    </label>
                  </li>
                );
              })}
            </ol>
          </>
        )}

        <form className="form" onSubmit={save}>
          <label>
            category
            <input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} />
          </label>
          <label>
            difficulty
            <select
              value={difficulty ?? ""}
              onChange={(e) => setDifficulty(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">unset</option>
              {Array.from({ length: MAX_DIFFICULTY }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            letter hint
            <input value={letterHint} onChange={(e) => setLetterHint(e.target.value)} className="pattern" />
          </label>
          {problems.length > 0 && (
            <ul className="problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <div className="actions">
            <button type="submit" disabled={busy || problems.length > 0}>
              {existing ? "save changes" : "save and publish"}
            </button>
            {existing && date && isEditableDate(date) && (
              <button type="button" onClick={remove} disabled={busy}>
                delete
              </button>
            )}
          </div>
          {status && <p role="status">{status}</p>}
        </form>
      </section>
    </div>
  );
}
