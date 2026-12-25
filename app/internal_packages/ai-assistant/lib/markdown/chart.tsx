import React from 'react';

export type ChartType = 'bar' | 'line' | 'area' | 'pie';
export type ChartSeries = { name: string; data: number[] };
export type ChartSpec = {
  type: ChartType;
  stacked: boolean;
  title?: string;
  unit?: string;
  labels: string[];
  series: ChartSeries[];
};
export type ChartParse = { ok: true; spec: ChartSpec } | { ok: false; error: string };

const CHART_TYPES: ChartType[] = ['bar', 'line', 'area', 'pie'];
const MAX_SERIES = 12;
const MAX_POINTS = 200;
const PALETTE_SIZE = 6;
// Beyond this, sums, scales and SVG coordinates lose all meaning (and 12 stacked series could
// overflow to Infinity).
const MAX_ABS_VALUE = 1e15;
// A tick range this small relative to its magnitude is float noise; it is drawn as flat data.
const MIN_RELATIVE_RANGE = 1e-12;
const MAX_TICKS = 12;
const MIN_TICK_MAGNITUDE = 1e-90;

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseSeries(raw: unknown, pointCount: number): ChartSeries[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return '"series" must be a non-empty array';
  if (raw.length > MAX_SERIES) return `at most ${MAX_SERIES} series are supported`;
  const out: ChartSeries[] = [];
  for (const [i, entry] of (raw as unknown[]).entries()) {
    const s = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    if (typeof s.name !== 'string' || !s.name) return `series ${i + 1} needs a "name"`;
    if (!Array.isArray(s.data) || !s.data.every(isFiniteNumber)) {
      return `series "${s.name}" must have a "data" array of finite numbers`;
    }
    if (s.data.some((v) => Math.abs(v as number) > MAX_ABS_VALUE)) {
      return `series "${s.name}" has values beyond +-${MAX_ABS_VALUE}`;
    }
    if (s.data.length !== pointCount) {
      return `series "${s.name}" has ${s.data.length} values for ${pointCount} labels`;
    }
    out.push({ name: s.name, data: s.data as number[] });
  }
  return out;
}

// Validates the JSON a model writes in a ```chart fence. Anything off is rejected rather than
// repaired, so a chart is only ever drawn from data that is exactly what the schema says.
export function parseChartSpec(text: string): ChartParse {
  const fail = (error: string): ChartParse => ({ ok: false, error });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return fail('the chart data is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return fail('expected a JSON object');
  }
  const raw = parsed as Record<string, unknown>;
  const type = raw.type as ChartType;
  if (!CHART_TYPES.includes(type)) return fail(`"type" must be one of ${CHART_TYPES.join(', ')}`);
  if (!Array.isArray(raw.labels) || raw.labels.length === 0) {
    return fail('"labels" must be a non-empty array');
  }
  if (raw.labels.length > MAX_POINTS) return fail(`at most ${MAX_POINTS} points are supported`);
  if (!raw.labels.every((l) => typeof l === 'string' || isFiniteNumber(l))) {
    return fail('"labels" must be strings');
  }
  if (raw.title !== undefined && typeof raw.title !== 'string') return fail('"title" must be text');
  if (raw.unit !== undefined && typeof raw.unit !== 'string') return fail('"unit" must be text');
  if (raw.stacked !== undefined && typeof raw.stacked !== 'boolean') {
    return fail('"stacked" must be true or false');
  }
  const stacked = raw.stacked === true;
  if (stacked && type !== 'bar' && type !== 'area') {
    return fail('"stacked" only applies to bar and area charts');
  }
  const labels = (raw.labels as Array<string | number>).map(String);
  const series = parseSeries(raw.series, labels.length);
  if (typeof series === 'string') return fail(series);
  if (type === 'pie') {
    if (series.length !== 1) return fail('a pie chart takes exactly one series');
    if (series[0].data.some((v) => v < 0)) return fail('pie values cannot be negative');
    if (series[0].data.every((v) => v === 0)) return fail('pie values add up to zero');
  }
  if (stacked && series.some((s) => s.data.some((v) => v < 0))) {
    return fail('stacked charts cannot have negative values');
  }
  return {
    ok: true,
    spec: { type, stacked, title: raw.title as string, unit: raw.unit as string, labels, series },
  };
}

// Axis tick values: a round step (1, 2, 5 times a power of ten) covering [min, max], at most
// MAX_TICKS of them. Float noise around one value is padded into a flat axis instead of being
// divided into steps below the resolution of a double.
export function niceTicks(min: number, max: number, target = 5): number[] {
  const magnitude = Math.max(Math.abs(min), Math.abs(max));
  // Below MIN_TICK_MAGNITUDE a step cannot be written with toFixed's 100 decimals.
  if (magnitude < MIN_TICK_MAGNITUDE) return niceTicks(0, 1, target);
  if (max - min <= magnitude * MIN_RELATIVE_RANGE) {
    const pad = magnitude * 0.1;
    return niceTicks(min - pad, max + pad, target);
  }
  const rawStep = (max - min) / (target - 1);
  const exponent = Math.floor(Math.log10(rawStep));
  const f = rawStep / Math.pow(10, exponent);
  const factor = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  const step = factor * Math.pow(10, exponent);
  // Rounding to the step's own decimals removes k * step noise without touching large values.
  const decimals = Math.min(100, Math.max(0, -Math.floor(Math.log10(step * (1 + 1e-9)))));
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  const ticks: number[] = [];
  for (let k = first; k <= last && ticks.length < MAX_TICKS; k++) {
    ticks.push(Number((k * step).toFixed(decimals)));
  }
  return ticks;
}

// Whole numbers as they are; others to six significant digits, so neither a small value nor a
// small difference between large ones collapses.
export function formatValue(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(6)));
}

// Axis labels carry exactly the precision of the tick step, so neighbouring ticks of a narrow
// range (100.001, 100.002, ...) stay distinguishable.
export function tickFormatter(ticks: number[]): (t: number) => string {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const decimals = Math.min(100, Math.max(0, -Math.floor(Math.log10(step * (1 + 1e-9)))));
  return (t) => String(Number(t.toFixed(decimals)));
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// SVG user units; the svg scales to its container through the viewBox, so 1 unit is about a
// pixel at the chat panel's usual width.
const W = 280;
const H = 170;
const MARGIN = { top: 8, right: 12, bottom: 26, left: 12 };
const TICK_CHAR_W = 6.6;
const LABEL_CHAR_W = 6.2;

const seriesClass = (i: number) => `ai-chart-series-${(i % PALETTE_SIZE) + 1}`;

const tip = (spec: ChartSpec, series: ChartSeries, i: number) =>
  `${series.name}, ${spec.labels[i]}: ${formatValue(series.data[i])}${spec.unit ? ` ${spec.unit}` : ''}`;

function summary(spec: ChartSpec): string {
  const head = `${spec.type[0].toUpperCase()}${spec.type.slice(1)} chart${spec.title ? `: ${spec.title}` : ''}.`;
  const body = spec.series
    .map(
      (s) => `${s.name}: ${s.data.map((v, i) => `${spec.labels[i]} ${formatValue(v)}`).join(', ')}`
    )
    .join('. ');
  return truncate(`${head} ${body}${spec.unit ? ` (${spec.unit})` : ''}`, 500);
}

type Plot = { x0: number; x1: number; y0: number; y1: number };

// Value range of the plotted marks. Stacked marks add up; bars and areas are anchored at
// zero, lines only when that does not squash the data.
function valueRange(spec: ChartSpec): [number, number] {
  const { series, stacked, type } = spec;
  const n = spec.labels.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (stacked) {
      const total = series.reduce((sum, s) => sum + s.data[i], 0);
      lo = Math.min(lo, total);
      hi = Math.max(hi, total);
    } else {
      for (const s of series) {
        lo = Math.min(lo, s.data[i]);
        hi = Math.max(hi, s.data[i]);
      }
    }
  }
  if (type === 'line') {
    if (lo >= 0 && lo <= hi / 2) lo = 0;
    return [lo, hi];
  }
  return [Math.min(lo, 0), Math.max(hi, 0)];
}

function CategoryLabels({
  spec,
  plot,
  xs,
  band,
}: {
  spec: ChartSpec;
  plot: Plot;
  xs: number[];
  band: number;
}) {
  const maxChars = Math.max(3, Math.min(12, Math.floor(band / LABEL_CHAR_W)));
  const longest = Math.min(maxChars, Math.max(...spec.labels.map((l) => l.length)));
  const fit = Math.max(1, Math.floor((plot.x1 - plot.x0) / (longest * LABEL_CHAR_W + 8)));
  const every = Math.ceil(spec.labels.length / fit);
  return (
    <>
      {spec.labels.map((label, i) =>
        i % every === 0 ? (
          <text key={i} className="ai-chart-label" x={xs[i]} y={plot.y0 + 16} textAnchor="middle">
            {truncate(label, maxChars)}
          </text>
        ) : null
      )}
    </>
  );
}

function CartesianChart({ spec }: { spec: ChartSpec }) {
  const [lo, hi] = valueRange(spec);
  const ticks = niceTicks(lo, hi);
  const top = ticks[ticks.length - 1];
  const bottom = ticks[0];
  const tickLabel = tickFormatter(ticks);
  const tickWidth = Math.max(...ticks.map((t) => tickLabel(t).length)) * TICK_CHAR_W + 10;
  const plot: Plot = {
    x0: MARGIN.left + tickWidth,
    x1: W - MARGIN.right,
    y0: H - MARGIN.bottom,
    y1: MARGIN.top,
  };
  const y = (v: number) => plot.y0 - ((v - bottom) / (top - bottom)) * (plot.y0 - plot.y1);
  // A line chart whose values stay far from zero has no zero line; the axis then sits on the
  // bottom edge of the plot instead of off the chart.
  const baseline = Math.min(plot.y0, Math.max(plot.y1, y(0)));
  const n = spec.labels.length;
  const plotW = plot.x1 - plot.x0;
  const isBar = spec.type === 'bar';
  // Bars sit in equal bands; lines and areas run edge to edge between the first and last label.
  const band = isBar ? plotW / n : n > 1 ? plotW / (n - 1) : plotW;
  const xs = Array.from({ length: n }, (_, i) =>
    isBar ? plot.x0 + band * (i + 0.5) : n > 1 ? plot.x0 + band * i : plot.x0 + plotW / 2
  );

  // Cumulative tops (and bottoms) per series, for stacked bars and areas.
  const base = Array.from({ length: n }, () => 0);
  const stackedRanges = spec.series.map((s) =>
    s.data.map((v, i) => {
      const from = base[i];
      base[i] += v;
      return [from, base[i]] as [number, number];
    })
  );

  const marks: React.ReactNode[] = [];
  if (isBar) {
    const groupW = band * 0.72;
    const barW = spec.stacked ? groupW : groupW / spec.series.length;
    spec.series.forEach((s, si) => {
      s.data.forEach((v, i) => {
        const [from, to] = spec.stacked ? stackedRanges[si][i] : [0, v];
        const yTop = y(Math.max(from, to));
        const yBottom = y(Math.min(from, to));
        const x = spec.stacked ? xs[i] - groupW / 2 : xs[i] - groupW / 2 + barW * si;
        marks.push(
          <rect
            key={`${si}-${i}`}
            className={`ai-chart-bar ${seriesClass(si)}`}
            fill="currentColor"
            x={x}
            y={yTop}
            width={Math.max(barW - (spec.stacked ? 0 : 1), 1)}
            height={Math.max(yBottom - yTop, 0)}
            rx={1.5}
          >
            <title>{tip(spec, s, i)}</title>
          </rect>
        );
      });
    });
  } else {
    spec.series.forEach((s, si) => {
      const upper = s.data.map((v, i) => y(spec.stacked ? stackedRanges[si][i][1] : v));
      const line = upper
        .map((py, i) => `${i === 0 ? 'M' : 'L'}${xs[i].toFixed(1)} ${py.toFixed(1)}`)
        .join('');
      if (spec.type === 'area') {
        const lower = s.data.map((_, i) => y(spec.stacked ? stackedRanges[si][i][0] : 0));
        const back = xs
          .map((x, i) => `L${x.toFixed(1)} ${lower[i].toFixed(1)}`)
          .reverse()
          .join('');
        marks.push(
          <path
            key={`a${si}`}
            className={`ai-chart-area ${seriesClass(si)}`}
            fill="currentColor"
            d={`${line}${back}Z`}
          />
        );
      }
      marks.push(
        <path
          key={`l${si}`}
          className={`ai-chart-line ${seriesClass(si)}`}
          fill="none"
          stroke="currentColor"
          d={line}
        />
      );
      s.data.forEach((_, i) => {
        marks.push(
          <circle
            key={`p${si}-${i}`}
            className={`ai-chart-point ${seriesClass(si)}`}
            fill="currentColor"
            cx={xs[i]}
            cy={upper[i]}
            r={3}
          >
            <title>{tip(spec, s, i)}</title>
          </circle>
        );
      });
    });
  }

  return (
    <svg
      className="ai-chart-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={summary(spec)}
      preserveAspectRatio="xMidYMid meet"
    >
      {ticks.map((t) => (
        <g key={t}>
          <line className="ai-chart-grid" x1={plot.x0} x2={plot.x1} y1={y(t)} y2={y(t)} />
          <text className="ai-chart-tick" x={plot.x0 - 6} y={y(t) + 3.5} textAnchor="end">
            {tickLabel(t)}
          </text>
        </g>
      ))}
      <line className="ai-chart-axis" x1={plot.x0} x2={plot.x1} y1={baseline} y2={baseline} />
      {marks}
      <CategoryLabels spec={spec} plot={plot} xs={xs} band={band} />
    </svg>
  );
}

function slicePath(cx: number, cy: number, r: number, from: number, to: number): string {
  const point = (a: number) =>
    `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  return `M${cx} ${cy}L${point(from)}A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}Z`;
}

function PieChart({ spec }: { spec: ChartSpec }) {
  const [{ data, name }] = spec.series;
  const total = data.reduce((a, b) => a + b, 0);
  const cx = W / 2;
  const cy = 70;
  const r = 62;
  const unit = spec.unit ? ` ${spec.unit}` : '';
  let angle = -Math.PI / 2;
  const slices = data.map((v, i) => {
    if (v === 0) return null;
    const share = v / total;
    const from = angle;
    angle += share * Math.PI * 2;
    const mid = (from + angle) / 2;
    const tooltip = `${spec.labels[i]}: ${formatValue(v)}${unit} (${Number((share * 100).toFixed(1))}%)`;
    const shape =
      share === 1 ? (
        <circle
          className={`ai-chart-slice ${seriesClass(i)}`}
          fill="currentColor"
          cx={cx}
          cy={cy}
          r={r}
        >
          <title>{tooltip}</title>
        </circle>
      ) : (
        <path
          className={`ai-chart-slice ${seriesClass(i)}`}
          fill="currentColor"
          d={slicePath(cx, cy, r, from, angle)}
        >
          <title>{tooltip}</title>
        </path>
      );
    return (
      <g key={i}>
        {shape}
        {share >= 0.07 && (
          <text
            className="ai-chart-slice-label"
            x={cx + r * 0.62 * Math.cos(mid)}
            y={cy + r * 0.62 * Math.sin(mid) + 3.5}
            textAnchor="middle"
          >
            {`${Math.round(share * 100)}%`}
          </text>
        )}
      </g>
    );
  });
  return (
    <svg
      className="ai-chart-svg ai-chart-svg-pie"
      viewBox={`0 0 ${W} ${cy * 2 + 6}`}
      role="img"
      aria-label={summary({ ...spec, series: [{ name, data }] })}
    >
      {slices}
    </svg>
  );
}

function Legend({ items }: { items: string[] }) {
  return (
    <ul className="ai-chart-legend">
      {items.map((name, i) => (
        <li key={i}>
          <span className={`ai-chart-swatch ${seriesClass(i)}`} />
          {name}
        </li>
      ))}
    </ul>
  );
}

export function Chart({ spec }: { spec: ChartSpec }) {
  const isPie = spec.type === 'pie';
  return (
    <div className="ai-chart">
      {spec.title && <div className="ai-chart-title">{spec.title}</div>}
      {isPie ? <PieChart spec={spec} /> : <CartesianChart spec={spec} />}
      {isPie ? (
        <Legend items={spec.labels} />
      ) : (
        spec.series.length > 1 && <Legend items={spec.series.map((s) => s.name)} />
      )}
    </div>
  );
}
