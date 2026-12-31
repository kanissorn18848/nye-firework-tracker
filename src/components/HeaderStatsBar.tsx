import { Flame, Plus, Undo2 } from 'lucide-react';

interface HeaderStatsBarProps {
  totalCount: number;
  localClock: string;
  timeZone: string;
  currentRatePerMin: number;
  peakMinute: { label: string; count: number } | null;
  isMonitoring: boolean;
  isCalibrating: boolean;
  isRecordingVideo: boolean;
  onManualAdd: () => void;
  onUndo: () => void;
}

export function HeaderStatsBar({
  totalCount,
  localClock,
  timeZone,
  currentRatePerMin,
  peakMinute,
  isMonitoring,
  isCalibrating,
  isRecordingVideo,
  onManualAdd,
  onUndo,
}: HeaderStatsBarProps) {
  const statusLabel = isCalibrating
    ? 'Calibrating Room'
    : isRecordingVideo
      ? 'Recording Video'
      : isMonitoring
        ? 'Listening Live'
        : 'Standby';

  const statusDotClass = isCalibrating
    ? 'bg-amber-400'
    : isRecordingVideo
      ? 'bg-red-500'
      : isMonitoring
        ? 'bg-emerald-500'
        : 'bg-zinc-500';

  const statusTextClass = isCalibrating
    ? 'text-amber-300'
    : isRecordingVideo
      ? 'text-red-300'
      : isMonitoring
        ? 'text-emerald-300'
        : 'text-[#98a2b3]';

  return (
    <header className="shrink-0 border-b border-white/[0.08] bg-[#101419]/95 px-4 py-2.5 lg:px-5">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        {/* Title & live status */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Flame className="h-4.5 w-4.5" strokeWidth={2.2} />
            </div>
            <div>
              <h1 className="text-[17px] font-semibold tracking-tight text-[#ebeef2] leading-tight">
                NYE Firework Tracker
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] leading-tight mt-0.5">
                <span className={`inline-block h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
                <span className={`font-medium ${statusTextClass}`}>{statusLabel}</span>
                <span className="text-[#667085]">·</span>
                <span className="text-[#7b8494] truncate max-w-[160px] sm:max-w-none">
                  {timeZone}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Stats Bar */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex xl:items-stretch xl:gap-2.5">
          {/* Total Fireworks + Manual +1 / Undo */}
          <div className="col-span-2 sm:col-span-1 xl:min-w-[210px] flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#141920] px-3 py-1.5">
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wider text-[#848d9d]">
                Total Fireworks
              </div>
              <div
                id="stat-total-fireworks"
                className="font-mono-tabular text-2xl font-semibold leading-tight text-amber-400"
              >
                {totalCount}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                id="btn-manual-add"
                type="button"
                onClick={onManualAdd}
                title="Manually add 1 firework"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[#1d242f] px-2 text-xs font-medium text-[#ebeef2] transition-colors hover:bg-[#27303e] hover:border-amber-500/40 active:scale-[0.97] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-amber-400" />
                1
              </button>
              <button
                id="btn-undo"
                type="button"
                onClick={onUndo}
                disabled={totalCount === 0}
                title="Undo last firework event"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#181e27] px-2 text-xs font-medium text-[#b5bcc7] transition-colors hover:bg-[#222a36] hover:text-[#ebeef2] disabled:opacity-35 disabled:pointer-events-none active:scale-[0.97] cursor-pointer"
              >
                <Undo2 className="h-3 w-3" />
                Undo
              </button>
            </div>
          </div>

          {/* Local Wall-Clock Time */}
          <div className="xl:min-w-[138px] rounded-lg border border-white/[0.08] bg-[#141920] px-3 py-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#848d9d]">
              Local Clock
            </div>
            <div
              id="stat-local-clock"
              className="font-mono-tabular text-xl font-semibold leading-tight text-[#ebeef2] mt-0.5"
            >
              {localClock}
            </div>
          </div>

          {/* Current Rate */}
          <div className="xl:min-w-[126px] rounded-lg border border-white/[0.08] bg-[#141920] px-3 py-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#848d9d]">
              Current Rate
            </div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span
                id="stat-current-rate"
                className="font-mono-tabular text-xl font-semibold leading-tight text-emerald-400"
              >
                {currentRatePerMin}
              </span>
              <span className="text-[11px] text-[#7b8494]">/ min</span>
            </div>
          </div>

          {/* Peak Minute */}
          <div className="col-span-2 sm:col-span-1 xl:min-w-[144px] rounded-lg border border-white/[0.08] bg-[#141920] px-3 py-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#848d9d]">
              Peak Minute
            </div>
            <div
              id="stat-peak-minute"
              className="font-mono-tabular text-xl font-semibold leading-tight text-[#ebeef2] mt-0.5"
            >
              {peakMinute ? (
                <>
                  {peakMinute.label}{' '}
                  <span className="text-sm font-medium text-amber-400">
                    ({peakMinute.count})
                  </span>
                </>
              ) : (
                <span className="text-[#667085]">—</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
