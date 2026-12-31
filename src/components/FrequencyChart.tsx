import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RotateCcw } from 'lucide-react';
import type { BucketSizeMinutes, TimeBucketPoint } from '../types';

interface FrequencyChartProps {
  data: TimeBucketPoint[];
  bucketMinutes: BucketSizeMinutes;
  totalCount: number;
  onChangeBucket: (bucket: BucketSizeMinutes) => void;
  onExport: (format: 'json' | 'csv') => void;
  onReset: () => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: number; payload?: TimeBucketPoint }>;
  label?: string;
  bucketMinutes: BucketSizeMinutes;
}

function CustomTooltip({ active, payload, label, bucketMinutes }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const count = Number(payload[0]?.value ?? 0);
  return (
    <div className="rounded-lg border border-white/[0.12] bg-[#0e1217] px-3 py-2 shadow-xl">
      <div className="font-mono-tabular text-[11px] text-[#98a2b3]">
        {label} ({bucketMinutes}m window)
      </div>
      <div className="font-mono-tabular text-sm font-semibold text-amber-400 mt-0.5">
        {count} {count === 1 ? 'firework' : 'fireworks'}
      </div>
    </div>
  );
}

export function FrequencyChart({
  data,
  bucketMinutes,
  totalCount,
  onChangeBucket,
  onExport,
  onReset,
}: FrequencyChartProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  const handleConfirmReset = () => {
    onReset();
    setConfirmingReset(false);
  };

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3 flex flex-col gap-2.5 flex-1 min-h-[250px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
            Firework Frequency vs. Local Time
          </h2>
          <span className="text-[11px] text-[#7b8494]">
            ({bucketMinutes}-min intervals)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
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
              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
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
              title="Export session timestamps as JSON"
            >
              <Download className="h-3 w-3 text-[#98a2b3]" />
              JSON
            </button>
            <button
              id="btn-export-csv"
              type="button"
              onClick={() => onExport('csv')}
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#181e27] px-2 py-1 text-[11px] font-medium text-[#cfd6e0] transition-colors hover:bg-[#222a36] hover:border-white/[0.16] cursor-pointer"
              title="Export session timestamps as CSV"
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

      <div className="relative flex-1 min-h-[185px] w-full rounded-lg border border-white/[0.06] bg-[#0c1015] pt-2 pr-2 pb-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 2 }}>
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
              allowDecimals={false}
              tick={{ fill: '#848d9d', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
              domain={[0, (dataMax: number) => Math.max(4, dataMax + 1)]}
            />
            <Tooltip
              cursor={{ fill: 'rgba(251, 191, 36, 0.08)' }}
              content={<CustomTooltip bucketMinutes={bucketMinutes} />}
            />
            <Bar
              dataKey="count"
              name="Fireworks"
              fill="#f59e0b"
              radius={[4, 4, 0, 0]}
              maxBarSize={42}
              isAnimationActive={false}
            />
          </BarChart>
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
