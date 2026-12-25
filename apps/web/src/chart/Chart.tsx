import type { Curve } from "@trendsetter/core";
import { DISPLAY_MAX } from "@trendsetter/core";
import { scaleLinear } from "d3-scale";
import { area, line } from "d3-shape";
import { memo, useMemo, useRef } from "react";
import { dotPath, januaries, runs } from "./geometry";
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
  /** The closest lookalike, drawn as a thin line once the game is over. */
  alike: Curve | null;
  /** Guess number whose curve is shown at full colour. */
  highlight: number | null;
  /** Guess number just added: it draws in at full colour, then settles. */
  fresh: number | null;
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

const AlikeLine = memo(function AlikeLine({ curve, frame }: { curve: Curve; frame: Frame }) {
  const d = useMemo(
    () =>
      line<number | null>()
        .defined(defined)
        .x((_, i) => frame.x(i))
        .y((v) => frame.y(v ?? 0))(curve) ?? "",
    [curve, frame],
  );
  return <path className="alike" d={d} />;
});

interface MissProps {
  miss: ChartMiss;
  frame: Frame;
  hot: boolean;
  fresh: boolean;
}

const MissDots = memo(function MissDots({ miss, frame, hot, fresh }: MissProps) {
  const d = useMemo(
    () => dotPath(runs(miss.curve, frame.x, frame.y), frame.narrow ? 7.5 : 11, frame.narrow ? 1.1 : 1.6),
    [miss.curve, frame],
  );
  const className = `miss${hot ? " hot" : ""}${fresh ? " fresh" : ""}`;
  return <path className={className} style={{ "--c": `var(--guess-${miss.n})` }} d={d} />;
});

const Years = memo(function Years({ t0, length, frame }: { t0: number; length: number; frame: Frame }) {
  const step = frame.narrow ? 5 : 1;
  return (
    <g className="years" aria-hidden="true">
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

function Plot({ t0, answer, misses, alike, highlight, fresh, label, width, height }: PlotProps) {
  const frame = useFrame(width, height, answer.length);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
      <AnswerShape curve={answer} frame={frame} />
      {alike && <AlikeLine curve={alike} frame={frame} />}
      {misses.map((m) => (
        <MissDots key={m.n} miss={m} frame={frame} hot={m.n === highlight} fresh={m.n === fresh} />
      ))}
      <Years t0={t0} length={answer.length} frame={frame} />
    </svg>
  );
}
