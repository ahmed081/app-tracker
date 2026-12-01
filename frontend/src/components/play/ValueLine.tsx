import type { InstallsPoint } from '@/domain/play';

/**
 * A small line of a growing value (installs) over time. Higher is better, so it
 * rises like the data. Charts stay left-to-right. Decorative: the numbers next
 * to it carry the information.
 */
export function ValueLine({ points, height = 64 }: { points: InstallsPoint[]; height?: number }) {
  if (points.length < 2) return null;
  const width = 320;
  const pad = 4;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(max - min, max * 0.01, 1);
  const t0 = points[0]!.t;
  const t1 = points[points.length - 1]!.t;
  const x = (t: number) => pad + ((t - t0) / Math.max(t1 - t0, 1)) * (width - 2 * pad);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - 2 * pad);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <svg aria-hidden style={{ direction: 'ltr' }} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-16 w-full">
      <path d={`${d} L${x(t1).toFixed(1)},${height} L${x(t0).toFixed(1)},${height} Z`} fill="var(--series)" opacity={0.08} />
      <path d={d} fill="none" stroke="var(--series)" strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
