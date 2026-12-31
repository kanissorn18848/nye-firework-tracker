import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Download, RotateCcw } from 'lucide-react';
import type { BucketSizeMinutes, TimeBucketPoint } from '../types';

interface FrequencyChartProps {
  data: TimeBucketPoint[];
  bucketMinutes: BucketSizeMinutes;
  totalCount: number;
  showPeakDbOverlay: boolean;
  onTogglePeakDbOverlay: () => void;
  onChangeBucket: (bucket: BucketSizeMinutes) => void;
  onExport: (format: 'json' | 'csv') => void;
  onReset: () => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: number | null; dataKey?: string; payload?: TimeBucketPoint }>;
  label?: string;
  bucketMinutes: BucketSizeMinutes;
}

function getNiceCountTicks(maxVal: number): { domainMax: number; ticks: number[] } {
  const candidates = [4, 8, 12, 20, 40, 60, 80, 100, 120, 160, 200, 300, 400];
  let domainMax = candidates.find((c) => c >= Math.max(4, maxVal + 1));
  if (!domainMax) {
    domainMax = Math.ceil((maxVal + 5) / 100) * 100;
  }
  const step = domainMax / 4;
  return {
    domainMax,
    ticks: [0, step, step * 2, step * 3, domainMax],
  };
}

function CustomTooltip({ active, payload, label, bucketMinutes }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  const count = point?.count ?? 0;
  const maxPeakDb = point?.maxPeakDb ?? null;
  return (
    <div className="rounded-lg border border-white/[0.12] bg-[#0e1217] px-3 py-2 shadow-xl">
      <div className="font-mono-tabular text-[11px] text-[#98a2b3]">
        {label} ({bucketMinutes}m window)
      </div>
      <div className="font-mono-tabular text-sm font-semibold text-amber-400 mt-0.5">
        {count} {count === 1 ? 'firework' : 'fireworks'}
      </div>
      {maxPeakDb !== null && (
        <div className="font-mono-tabular text-[11px] text-emerald-400 mt-0.5">
          Peak {maxPeakDb.toFixed(1)} dB
        </div>
      )}
    </div>
  );
}

export function FrequencyChart({
  data,
  bucketMinutes,
  totalCount,
  showPeakDbOverlay,
  onTogglePeakDbOverlay,
  onChangeBucket,
  onExport,
  onReset,
}: FrequencyChartProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  const { domainMax, ticks } = useMemo(() => {
    let maxCount = 0;
    for (const p of data) {
      if (p.count > maxCount) maxCount = p.count;
    }
    return getNiceCountTicks(maxCount);
  }, [data]);

  const handleConfirmReset = () => {
    onReset();
    setConfirmingReset(false);
  };

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3 flex flex-col gap-2.5 flex-1 min-h-[240px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
            Firework Frequency vs. Local Time
          </h2>
          <span className="text-[11px] text-[#7b8494]">
            ({bucketMinutes}-min intervals)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Peak dB Overlay Toggle */}
          <button
            id="btn-toggle-peak-overlay"
            type="button"
            onClick={onTogglePeakDbOverlay}
            aria-pressed={showPeakDbOverlay}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              showPeakDbOverlay
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                : 'border-white/[0.08] bg-[#181e27] text-[#98a2b3] hover:text-[#ebeef2]'
            }`}
            title="Toggle peak loudness (dB) overlay line"
          >
            <Activity className="h-3 w-3" />
            Peak dB
          </button>

          {/* Bucket interval toggle */}
          <div
            className="inline-flex rounded-md border border-white/[0.08] bg-[#181e27] p-0.5"
            role="group"
            aria-label="Chart time interval"
          >
            <button
              id="btn-bucket-1m"
              type="button"
              onClick={() => onChangeBucket(1)}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                bucketMinutes === 1
                  ? 'bg-amber-500 text-[#0b0d10]'
                  : 'text-[#98a2b3] hover:text-[#ebeef2]'
              }`}
            >
              1m
            </button>
            <button
              id="btn-bucket-5m"
              type="button"
              onClick={() => onChangeBucket(5)}
              className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                bucketMinutes === 5
                  ? 'bg-amber-500 text-[#0b0d10]'
                  : 'text-[#98a2b3] hover:text-[#ebeef2]'
              }`}
            >
              5m
            </button>
          </div>

          {/* Export JSON / CSV */}
          <div className="inline-flex items-center gap-1">
            <button
              id="btn-export-json"
              type="button"
              onClick={() => onExport('json')}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#181e27] px-2 py-1 text-[11px] font-medium text-[#cfd6e0] transition-colors hover:bg-[#222a36] hover:border-white/[0.16] cursor-pointer"
              title="Export session timestamps as JSON (local filename)"
            >
              <Download className="h-3 w-3 text-[#98a2b3]" />
              JSON
            </button>
            <button
              id="btn-export-csv"
              type="button"
              onClick={() => onExport('csv')}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#181e27] px-2 py-1 text-[11px] font-medium text-[#cfd6e0] transition-colors hover:bg-[#222a36] hover:border-white/[0.16] cursor-pointer"
              title="Export session timestamps as CSV (local filename)"
            >
              <Download className="h-3 w-3 text-[#98a2b3]" />
              CSV
            </button>
          </div>

          {/* Two-step inline Reset confirmation */}
          {!confirmingReset ? (
            <button
              id="btn-reset-session"
              type="button"
              onClick={() => setConfirmingReset(true)}
              disabled={totalCount === 0}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#181e27] px-2 py-1 text-[11px] font-medium text-[#b5bcc7] transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Session
            </button>
          ) : (
            <div className="inline-flex items-center gap-1">
              <button
                id="btn-confirm-reset"
                type="button"
                onClick={handleConfirmReset}
                className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-red-500 cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                id="btn-cancel-reset"
                type="button"
                onClick={() => setConfirmingReset(false)}
                className="rounded-md border border-white/[0.1] bg-[#181e27] px-2 py-1 text-[11px] font-medium text-[#b5bcc7] transition-colors hover:bg-[#222a36] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="relative flex-1 min-h-[180px] w-full rounded-lg border border-white/[0.06] bg-[#0c1015] pt-2 pr-1 pb-1">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: showPeakDbOverlay ? 4 : 12, left: -18, bottom: 2 }}
          >
            <CartesianGrid
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="3 4"
              vertical={false}
            />
            <XAxis
              dataKey="timeLabel"
              tick={{ fill: '#848d9d', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              yAxisId="count"
              allowDecimals={false}
              tick={{ fill: '#848d9d', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              domain={[0, domainMax]}
              ticks={ticks}
            />
            <YAxis
              yAxisId="db"
              orientation="right"
              hide={!showPeakDbOverlay}
              domain={[-60, 0]}
              ticks={[-60, -45, -30, -15, 0]}
              tickFormatter={(v: number) => `${v}dB`}
              tick={{ fill: '#34d399', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              width={40}
            />
            <Tooltip
              cursor={{ fill: 'rgba(251, 191, 36, 0.08)' }}
              content={<CustomTooltip bucketMinutes={bucketMinutes} />}
            />
            <Bar
              yAxisId="count"
              dataKey="count"
              name="Fireworks"
              fill="#f59e0b"
              radius={[4, 4, 0, 0]}
              maxBarSize={42}
              isAnimationActive={false}
            />
            {showPeakDbOverlay && (
              <Line
                yAxisId="db"
                type="monotone"
                dataKey="maxPeakDb"
                name="Peak dB"
                stroke="#34d399"
                strokeWidth={2}
                dot={{ r: 3, fill: '#10b981', stroke: '#0c1015', strokeWidth: 1.5 }}
                activeDot={{ r: 4.5, fill: '#6ee7b7' }}
                connectNulls={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
        {totalCount === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-md bg-[#12161c]/90 px-3 py-1.5 text-xs text-[#848d9d] border border-white/[0.07]">
              No events yet — start monitoring or click Simulate Firework
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
