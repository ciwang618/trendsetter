import type { Curve } from "@trendsetter/core";
import { DISPLAY_MAX } from "@trendsetter/core";
import { scaleLinear } from "d3-scale";
import { area } from "d3-shape";
import { memo, useId, useMemo, useRef } from "react";
import { dotPath, januaries, runs, tickPath, type Point } from "./geometry";
import { useSize } from "./useSize";

export interface ChartMiss {
  /** Guess number, 1–6: picks the colour. */
  n: number;
  curve: Curve;
}

interface Props {
  t0: number;
  answer: Curve;
  misses: readonly ChartMiss[];
  /** Guess number whose curve is shown at full colour. */
  highlight: number | null;
  /** Guess number just added: it draws in at full colour, then settles. */
  fresh: number | null;
  /** The answer's name, set on the curve's zero line once the game is over. */
  word: string | null;
  /** Drop the name in (a solve in this session). */
  drop: boolean;
  /** A tap on the chart (clears a pinned row). */
  onPress?: () => void;
  label: string;
}

/** Height kept under the plot for the year labels, in px. */
const YEAR_BAND = 30;
/** Headroom above the peak so the top of the shape isn't clipped, in px. */
const TOP = 4;
/** Below this width the phone layout applies: smaller dots, fewer year labels. */
const NARROW = 500;

type PlotProps = Omit<Props, "onPress"> & { width: number; height: number };

interface Frame {
  width: number;
  height: number;
  base: number;
  x: (i: number) => number;
  y: (v: number) => number;
  narrow: boolean;
}

function useFrame(width: number, height: number, length: number): Frame {
  return useMemo(() => {
    const base = height - YEAR_BAND;
    const x = scaleLinear().domain([0, Math.max(1, length - 1)]).range([0, width]);
    const y = scaleLinear().domain([0, DISPLAY_MAX]).range([base, TOP]);
    return { width, height, base, x, y, narrow: width < NARROW };
  }, [width, height, length]);
}

const defined = (v: number | null): v is number => v != null;

const AnswerShape = memo(function AnswerShape({ curve, frame }: { curve: Curve; frame: Frame }) {
  const d = useMemo(
    () =>
      area<number | null>()
        .defined(defined)
        .x((_, i) => frame.x(i))
        .y0(frame.base)
        .y1((v) => frame.y(v ?? 0))(curve) ?? "",
    [curve, frame],
  );
  return <path className="answer" d={d} />;
});

interface MissProps {
  miss: ChartMiss;
  frame: Frame;
  hot: boolean;
  fresh: boolean;
}

/** Polyline through each run, for the pen that traces a new miss. */
function linePath(lines: readonly (readonly Point[])[]): string {
  return lines
    .map((run) => run.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(""))
    .join("");
}

const MissDots = memo(function MissDots({ miss, frame, hot, fresh }: MissProps) {
  const lines = useMemo(() => runs(miss.curve, frame.x, frame.y), [miss.curve, frame]);
  const d = useMemo(() => dotPath(lines, frame.narrow ? 7.5 : 11, frame.narrow ? 1.1 : 1.6), [lines, frame.narrow]);
  // A new miss is masked by a stroke that traces along its line, so its dots appear one by one.
  const trace = useMemo(() => (fresh ? linePath(lines) : null), [fresh, lines]);
  const maskId = useId();
  const className = `miss${hot ? " hot" : ""}${fresh ? " fresh" : ""}`;
  return (
    <>
      {trace && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={frame.width} height={frame.height}>
          <path className="trace" d={trace} pathLength={1} />
        </mask>
      )}
      <path
        className={className}
        style={{ "--c": `var(--guess-${miss.n})` }}
        d={d}
        mask={trace ? `url(#${maskId})` : undefined}
      />
    </>
  );
});

/** Tick lengths under the plot, in px: months, and Januaries (where the year labels start). */
const TICK = 4;
const TICK_YEAR = 9;

const Years = memo(function Years({ t0, length, frame }: { t0: number; length: number; frame: Frame }) {
  const step = frame.narrow ? 5 : 1;
  // Monthly ticks on phones would sit under 3px apart, so quarters there.
  const ticks = useMemo(
    () => tickPath(t0, length, frame.x, frame.base, frame.narrow ? 3 : 1, TICK, TICK_YEAR),
    [t0, length, frame],
  );
  return (
    <g className="years" aria-hidden="true">
      <path className="ticks" d={ticks} />
      {januaries(t0, length)
        .filter((_, k) => k % step === 0)
        .map(({ i, year }) => {
          const x = frame.x(i);
          const end = x > frame.width - 48;
          return (
            <text key={year} x={end ? x - 4 : x} y={frame.height - 4} textAnchor={end ? "end" : "start"}>
              {year}
            </text>
          );
        })}
    </g>
  );
});

export function Chart({ onPress, ...props }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useSize(ref);
  return (
    // A pointer convenience only: the same rows are reachable and clearable from the keyboard.
    <div className="chart" ref={ref} onClick={onPress}>
      {size && size.width > 0 && size.height > YEAR_BAND && (
        <Plot {...props} width={size.width} height={size.height} />
      )}
    </div>
  );
}

/** px value of a rem-sized token such as --size-l. */
function tokenPx(name: string): number {
  const root = getComputedStyle(document.documentElement);
  const value = root.getPropertyValue(name).trim();
  const n = parseFloat(value);
  return value.endsWith("rem") ? n * parseFloat(root.fontSize) : n;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, px: number): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * px * 0.5;
  measureCtx.font = `500 ${px}px "Inter Tight"`;
  return measureCtx.measureText(text).width;
}

/** Gap between the name and where the curve begins, in px. */
const WORD_GAP = 8;

/**
 * The answer's name as one word on the zero line, ending where its curve begins. Shrinks to fit,
 * down to half size; with less room than that it sits at the top left instead.
 */
const AnswerWord = memo(function AnswerWord({ word, curve, frame, drop }: { word: string; curve: Curve; frame: Frame; drop: boolean }) {
  const place = useMemo(() => {
    const size = tokenPx("--size-l");
    const full = textWidth(word, size);
    const first = curve.findIndex((v) => v != null);
    const room = frame.x(Math.max(0, first)) - WORD_GAP;
    if (full > 0 && room >= full / 2) {
      return { x: room, y: frame.base - WORD_GAP / 2, size: size * Math.min(1, room / full), anchor: "end" as const };
    }
    const fit = Math.min(1, (frame.width / 2) / Math.max(1, full));
    return { x: 0, y: size * fit, size: size * fit, anchor: "start" as const };
  }, [word, curve, frame]);
  return (
    <text
      className={drop ? "word drop" : "word"}
      x={place.x}
      y={place.y}
      textAnchor={place.anchor}
      style={{ fontSize: `${place.size}px` }}
      aria-hidden="true"
    >
      {word}
    </text>
  );
});

function Plot({ t0, answer, misses, highlight, fresh, label, word, drop, width, height }: PlotProps) {
  const frame = useFrame(width, height, answer.length);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
      <AnswerShape curve={answer} frame={frame} />
      {misses.map((m) => (
        <MissDots key={m.n} miss={m} frame={frame} hot={m.n === highlight} fresh={m.n === fresh} />
      ))}
      <Years t0={t0} length={answer.length} frame={frame} />
      {word && <AnswerWord word={word} curve={answer} frame={frame} drop={drop} />}
    </svg>
  );
}
