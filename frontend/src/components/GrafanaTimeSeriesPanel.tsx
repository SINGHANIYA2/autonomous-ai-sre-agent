import { useMemo, useState } from 'react';
import type { TimeSeriesPoint } from '../types/api';

const SERIES_COLORS = [
  '#73BF69', // Grafana green
  '#5794F2', // Grafana blue
  '#FF9830', // Grafana orange
  '#F2495C', // Grafana red
  '#B877D9', // Grafana purple
  '#FADE2A', // Grafana yellow
];

interface GrafanaTimeSeriesPanelProps {
  title: string;
  subtitle?: string;
  unit: string;
  series: Record<string, TimeSeriesPoint[]>;
  threshold?: number;
  thresholdLabel?: string;
  emptyMessage?: string;
}

function formatTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatVal(v: number, unit: string): string {
  if (unit === 'req/s') return `${v.toFixed(2)} ${unit}`;
  if (unit === '%') return `${v.toFixed(2)}%`;
  if (unit === 'ms') return `${v.toFixed(1)} ms`;
  return `${v.toFixed(2)} ${unit}`;
}

export function GrafanaTimeSeriesPanel({
  title,
  subtitle,
  unit,
  series,
  threshold,
  thresholdLabel,
  emptyMessage = 'No Prometheus time-series points in selected range.',
}: GrafanaTimeSeriesPanelProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const entries = useMemo(() => Object.entries(series).filter(([, pts]) => pts.length > 0), [series]);

  const { minT, maxT, maxV, timestamps, stats } = useMemo(() => {
    const allPts = entries.flatMap(([, pts]) => pts);
    if (allPts.length === 0) {
      return { minT: 0, maxT: 1, maxV: 1, timestamps: [] as number[], stats: [] };
    }
    const minTime = Math.min(...allPts.map((p) => p.t));
    const maxTime = Math.max(...allPts.map((p) => p.t));
    const rawMaxV = Math.max(...allPts.map((p) => p.v), threshold ?? 0);
    const paddedMaxV = rawMaxV <= 0 ? 1 : rawMaxV * 1.15;

    const baseTimestamps = entries[0][1].map((p) => p.t);
    const computedStats = entries.map(([name, pts], idx) => {
      const vals = pts.map((p) => p.v);
      const last = vals[vals.length - 1] ?? 0;
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      return {
        name,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        last,
        min,
        avg,
        max,
      };
    });

    return {
      minT: minTime,
      maxT: maxTime === minTime ? minTime + 60 : maxTime,
      maxV: paddedMaxV,
      timestamps: baseTimestamps,
      stats: computedStats,
    };
  }, [entries, threshold]);

  const width = 560;
  const height = 180;
  const padL = 46;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xFor = (t: number) => padL + ((t - minT) / (maxT - minT)) * plotW;
  const yFor = (v: number) => padT + plotH - (Math.min(Math.max(v, 0), maxV) / maxV) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    val: maxV * ratio,
    y: padT + plotH - ratio * plotH,
  }));

  const xTickIndices =
    timestamps.length > 1
      ? [0, Math.floor((timestamps.length - 1) / 2), timestamps.length - 1]
      : [0];

  const hoverTime = hoverIdx !== null && timestamps[hoverIdx] ? timestamps[hoverIdx] : null;
  const hoverX = hoverTime !== null ? xFor(hoverTime) : null;

  return (
    <div className="bg-[#111217] border border-slate-800/90 rounded-xl p-4 flex flex-col justify-between space-y-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-100 tracking-wide">{title}</h3>
          {subtitle && <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
          {unit}
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="h-44 flex items-center justify-center rounded-lg bg-[#181B1F] border border-slate-800/70 text-xs text-slate-500 px-4 text-center">
          {emptyMessage}
        </div>
      ) : (
        <div className="relative bg-[#181B1F] rounded-lg border border-slate-800/70 p-2">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-44 overflow-visible select-none"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * width;
              if (relX < padL || relX > width - padR || timestamps.length === 0) {
                setHoverIdx(null);
                return;
              }
              const ratio = (relX - padL) / plotW;
              const idx = Math.min(
                timestamps.length - 1,
                Math.max(0, Math.round(ratio * (timestamps.length - 1)))
              );
              setHoverIdx(idx);
            }}
          >
            {/* Horizontal grid lines + Y labels */}
            {yTicks.map((tick) => (
              <g key={tick.ratio}>
                <line
                  x1={padL}
                  y1={tick.y}
                  x2={width - padR}
                  y2={tick.y}
                  stroke="#262A33"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x={padL - 6}
                  y={tick.y + 3}
                  textAnchor="end"
                  fill="#8E96A4"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {tick.val >= 100 ? Math.round(tick.val) : tick.val.toFixed(1)}
                </text>
              </g>
            ))}

            {/* Optional alert threshold */}
            {threshold !== undefined && threshold > 0 && threshold <= maxV && (
              <g>
                <line
                  x1={padL}
                  y1={yFor(threshold)}
                  x2={width - padR}
                  y2={yFor(threshold)}
                  stroke="#F2495C"
                  strokeDasharray="4 4"
                  strokeWidth="1.2"
                />
                {thresholdLabel && (
                  <text
                    x={width - padR - 4}
                    y={yFor(threshold) - 4}
                    textAnchor="end"
                    fill="#F2495C"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {thresholdLabel}
                  </text>
                )}
              </g>
            )}

            {/* Series lines + soft area fill */}
            {entries.map(([name, pts], idx) => {
              const color = SERIES_COLORS[idx % SERIES_COLORS.length];
              const linePath = pts
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(p.t).toFixed(1)} ${yFor(p.v).toFixed(1)}`)
                .join(' ');
              const firstX = xFor(pts[0].t).toFixed(1);
              const lastX = xFor(pts[pts.length - 1].t).toFixed(1);
              const baseY = (padT + plotH).toFixed(1);
              const areaPath = `${linePath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;

              return (
                <g key={name}>
                  <path d={areaPath} fill={color} fillOpacity="0.10" />
                  <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
                  {hoverIdx !== null && pts[hoverIdx] && (
                    <circle
                      cx={xFor(pts[hoverIdx].t)}
                      cy={yFor(pts[hoverIdx].v)}
                      r="3.5"
                      fill={color}
                      stroke="#111217"
                      strokeWidth="1.5"
                    />
                  )}
                </g>
              );
            })}

            {/* X-axis timestamps */}
            {xTickIndices.map((idx) => {
              const ts = timestamps[idx];
              if (!ts) return null;
              return (
                <text
                  key={idx}
                  x={xFor(ts)}
                  y={height - 6}
                  textAnchor="middle"
                  fill="#8E96A4"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {formatTime(ts)}
                </text>
              );
            })}

            {/* Hover vertical crosshair */}
            {hoverX !== null && (
              <line
                x1={hoverX}
                y1={padT}
                x2={hoverX}
                y2={padT + plotH}
                stroke="#CBD5E1"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
            )}
          </svg>

          {/* Hover Tooltip */}
          {hoverIdx !== null && hoverTime !== null && (
            <div className="absolute top-2 right-2 bg-slate-950/95 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[10px] font-mono shadow-xl pointer-events-none space-y-0.5 z-10">
              <div className="text-slate-400 border-b border-slate-800 pb-0.5 mb-0.5">
                {formatTime(hoverTime)}
              </div>
              {entries.map(([name, pts], idx) => {
                const pt = pts[hoverIdx];
                if (!pt) return null;
                const color = SERIES_COLORS[idx % SERIES_COLORS.length];
                return (
                  <div key={name} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-slate-200">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
                      {name}
                    </span>
                    <span className="text-white font-semibold">{formatVal(pt.v, unit)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Grafana-style Legend Table */}
      {stats.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] font-mono">
            <thead>
              <tr className="text-slate-500 border-b border-slate-800/80">
                <th className="text-left py-1 font-normal">Service</th>
                <th className="text-right py-1 font-normal">Last</th>
                <th className="text-right py-1 font-normal">Avg</th>
                <th className="text-right py-1 font-normal">Max</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {stats.map((s) => (
                <tr key={s.name}>
                  <td className="py-1 flex items-center gap-1.5 text-slate-200">
                    <span className="w-2.5 h-1 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                    <span className="truncate max-w-[130px]">{s.name}</span>
                  </td>
                  <td className="py-1 text-right text-slate-100 font-semibold">{formatVal(s.last, unit)}</td>
                  <td className="py-1 text-right text-slate-400">{formatVal(s.avg, unit)}</td>
                  <td className="py-1 text-right text-slate-400">{formatVal(s.max, unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
