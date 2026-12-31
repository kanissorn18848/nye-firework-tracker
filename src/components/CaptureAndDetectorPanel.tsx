import type { RefObject } from 'react';
import {
  AlertCircle,
  Camera,
  Download,
  Mic,
  MicOff,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { CalibrationState, DetectorSettings, VideoQuality } from '../types';

interface CaptureAndDetectorPanelProps {
  settings: DetectorSettings;
  isMonitoring: boolean;
  isStarting: boolean;
  isRecordingVideo: boolean;
  hasCameraStream: boolean;
  recordingElapsedMs: number;
  recordingLiveBytes: number;
  recordedVideoUrl: string | null;
  recordedVideoSize: number;
  recordedFileExt: 'mp4' | 'webm';
  recordedFilename: string;
  mediaError: string | null;
  calibration: CalibrationState;
  videoPreviewRef: RefObject<HTMLVideoElement | null>;
  onToggleMonitor: () => void;
  onRetryAudioOnly: () => void;
  onClearError: () => void;
  onUpdateSettings: (patch: Partial<DetectorSettings>) => void;
  onManualThresholdChange: (thresholdDb: number) => void;
  onStartCalibration: () => void;
  onCancelCalibration: () => void;
  onSimulateFirework: () => void;
}

const VOICE_PRESETS = [
  { label: 'Open Window', value: 0.4 },
  { label: 'Balanced', value: 0.55 },
  { label: 'Closed Window', value: 0.68 },
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function CaptureAndDetectorPanel({
  settings,
  isMonitoring,
  isStarting,
  isRecordingVideo,
  hasCameraStream,
  recordingElapsedMs,
  recordingLiveBytes,
  recordedVideoUrl,
  recordedVideoSize,
  recordedFileExt,
  recordedFilename,
  mediaError,
  calibration,
  videoPreviewRef,
  onToggleMonitor,
  onRetryAudioOnly,
  onClearError,
  onUpdateSettings,
  onManualThresholdChange,
  onStartCalibration,
  onCancelCalibration,
  onSimulateFirework,
}: CaptureAndDetectorPanelProps) {
  const calProgressPct = calibration.active
    ? Math.min(100, Math.max(0, ((5000 - calibration.remainingMs) / 5000) * 100))
    : 0;
  const isLargeRecording = recordingLiveBytes > 250 * 1024 * 1024;

  const setQuality = (videoQuality: VideoQuality) => {
    onUpdateSettings({ videoQuality });
  };

  return (
    <aside className="flex flex-col gap-3 min-h-0">
      {/* Capture Card */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3.5 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
            Capture &amp; Recording
          </h2>
          {isRecordingVideo && (
            <span
              id="status-recording-live"
              className={`inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-medium ${
                isLargeRecording ? 'text-amber-300' : 'text-red-400'
              }`}
            >
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              REC {formatDuration(recordingElapsedMs)} · {formatBytes(recordingLiveBytes)}
            </span>
          )}
        </div>

        {/* Start / Stop Monitoring Button */}
        <button
          id="btn-toggle-monitor"
          type="button"
          onClick={onToggleMonitor}
          disabled={isStarting}
          className={`flex h-10 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
            isMonitoring
              ? 'bg-red-600/90 text-white hover:bg-red-500'
              : 'bg-amber-500 text-[#0b0d10] hover:bg-amber-400'
          }`}
        >
          {isMonitoring ? (
            <>
              <Square className="h-4 w-4 fill-current" />
              Stop Monitoring
            </>
          ) : (
            <>
              <Mic className="h-4 w-4" />
              {isStarting ? 'Requesting Permission...' : 'Start Monitoring'}
            </>
          )}
        </button>

        {/* Optional Camera + MediaRecorder Toggle */}
        <label
          htmlFor="toggle-camera"
          className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#161b23] px-3 py-2 cursor-pointer select-none"
        >
          <span className="flex items-center gap-2 text-xs font-medium text-[#d4dae3]">
            <Camera className="h-3.5 w-3.5 text-[#98a2b3]" />
            Camera + Clip Recording
          </span>
          <span className="relative inline-flex h-5 w-9 shrink-0 items-center">
            <input
              id="toggle-camera"
              type="checkbox"
              checked={settings.cameraEnabled}
              onChange={(e) => onUpdateSettings({ cameraEnabled: e.target.checked })}
              className="peer sr-only"
            />
            <span className="h-5 w-9 rounded-full bg-[#2a3340] transition-colors peer-checked:bg-amber-500 peer-focus-visible:ring-2 peer-focus-visible:ring-amber-400/60" />
            <span className="absolute left-0.5 h-4 w-4 rounded-full bg-[#ebeef2] shadow transition-transform peer-checked:translate-x-4 peer-checked:bg-[#0b0d10]" />
          </span>
        </label>

        {/* Video Quality Selector + Preview */}
        {settings.cameraEnabled && (
          <>
            <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
              <span className="text-[#848d9d]">Video quality (preview/clip only)</span>
              <div
                className="inline-flex rounded border border-white/[0.08] bg-[#161b23] p-0.5"
                role="group"
                aria-label="Recording video quality"
              >
                <button
                  id="btn-quality-720p"
                  type="button"
                  onClick={() => setQuality('720p')}
                  className={`rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                    settings.videoQuality === '720p'
                      ? 'bg-amber-500 text-[#0b0d10]'
                      : 'text-[#98a2b3] hover:text-[#ebeef2]'
                  }`}
                >
                  720p
                </button>
                <button
                  id="btn-quality-480p"
                  type="button"
                  onClick={() => setQuality('480p')}
                  className={`rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                    settings.videoQuality === '480p'
                      ? 'bg-amber-500 text-[#0b0d10]'
                      : 'text-[#98a2b3] hover:text-[#ebeef2]'
                  }`}
                >
                  480p Saver
                </button>
              </div>
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#0c1015]">
              <video
                ref={videoPreviewRef}
                muted
                playsInline
                autoPlay
                className={`h-full w-full object-cover ${hasCameraStream ? 'opacity-100' : 'opacity-0'}`}
              />
              {!hasCameraStream && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center px-3">
                  <Camera className="h-5 w-5 text-[#586272]" />
                  <span className="text-[11px] text-[#7b8494]">
                    Camera preview starts with monitoring
                  </span>
                </div>
              )}
            </div>
          </>
        )}

        {/* Download Recorded Clip (clearly distinguishes Previous Clip during active REC) */}
        {recordedVideoUrl && (
          <a
            id="btn-download-recording"
            href={recordedVideoUrl}
            download={recordedFilename}
            className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
              isRecordingVideo
                ? 'border-white/[0.1] bg-[#161b23] text-[#98a2b3] hover:text-[#ebeef2] hover:bg-[#1d242f]'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            {isRecordingVideo
              ? `Previous Clip (.${recordedFileExt} · ${formatBytes(recordedVideoSize)})`
              : `Download Clip (.${recordedFileExt} · ${formatBytes(recordedVideoSize)})`}
          </a>
        )}

        {/* Graceful Permission Error Banner */}
        {mediaError && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-200 flex flex-col gap-2"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
              <p className="leading-relaxed flex-1">{mediaError}</p>
              <button
                type="button"
                onClick={onClearError}
                aria-label="Dismiss error"
                className="text-red-300/70 hover:text-red-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {settings.cameraEnabled && (
              <button
                type="button"
                onClick={onRetryAudioOnly}
                className="inline-flex self-start items-center gap-1.5 rounded border border-red-400/35 bg-red-500/15 px-2 py-1 text-[11px] font-medium text-red-100 hover:bg-red-500/25 cursor-pointer"
              >
                <MicOff className="h-3 w-3" />
                Switch to Audio-Only
              </button>
            )}
          </div>
        )}
      </section>

      {/* Detector Tuning & Calibration Card */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3.5 flex flex-col gap-2.5 flex-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
              Detection &amp; Voice Filter
            </h2>
          </div>
          <span className="text-[10.5px] text-[#7b8494]">Audio-Only</span>
        </div>

        {/* Calibration + Simulate Action Buttons */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <button
            id="btn-calibrate-room"
            type="button"
            onClick={calibration.active ? onCancelCalibration : onStartCalibration}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              calibration.active
                ? 'border-amber-400/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                : 'border-white/[0.1] bg-[#181e27] text-[#ebeef2] hover:bg-[#222a36]'
            }`}
          >
            {calibration.active
              ? `Cancel (${Math.ceil(calibration.remainingMs / 1000)}s)`
              : 'Calibrate Room (5s)'}
          </button>

          <button
            id="btn-simulate-firework"
            type="button"
            onClick={onSimulateFirework}
            className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/22 active:scale-[0.98] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulate Firework
          </button>
        </div>

        {/* Calibration Progress / Last Result */}
        {calibration.active && (
          <div className="rounded-lg border border-amber-500/25 bg-[#161b23] p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-amber-300 font-medium">
                Talk normally to sample indoor noise...
              </span>
              <span className="font-mono-tabular text-[#cfd6e0]">
                Peak {calibration.observedPeakDb.toFixed(0)} dB
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#252d3a]">
              <div
                className="h-full bg-amber-400 transition-[width] duration-75"
                style={{ width: `${calProgressPct}%` }}
              />
            </div>
          </div>
        )}

        {!calibration.active && calibration.lastResult && (
          <div
            id="calibration-result-banner"
            className="text-[11px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-md px-2.5 py-1.5 font-mono-tabular"
          >
            Calibrated: room peak {calibration.lastResult.peakDb} dB → threshold set to{' '}
            {calibration.lastResult.newThresholdDb} dB (+12 dB)
          </div>
        )}

        {/* Threshold Slider */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-threshold" className="font-medium text-[#cfd6e0]">
              Trigger Threshold
            </label>
            <span
              id="readout-threshold"
              className="font-mono-tabular font-semibold text-amber-400"
            >
              {settings.thresholdDb} dB
            </span>
          </div>
          <input
            id="slider-threshold"
            type="range"
            min={-72}
            max={-4}
            step={1}
            value={settings.thresholdDb}
            onChange={(e) => onManualThresholdChange(Number(e.target.value))}
            className="studio-slider"
          />
          <p className="text-[11px] text-[#7b8494] leading-snug">
            Needs +10 dB above ambient floor &amp; +3.5 dB sharp onset (barrage-safe).
          </p>
        </div>

        {/* Voice Filter Sensitivity Slider */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-voice-filter" className="font-medium text-[#cfd6e0]">
              Voice Filter (Bass vs. Voice)
            </label>
            <span
              id="readout-voice-filter"
              className="font-mono-tabular font-semibold text-emerald-400"
            >
              {Math.round(settings.minLfShare * 100)}% bass
            </span>
          </div>
          <input
            id="slider-voice-filter"
            type="range"
            min={0.2}
            max={0.85}
            step={0.01}
            value={settings.minLfShare}
            onChange={(e) => onUpdateSettings({ minLfShare: Number(e.target.value) })}
            className="studio-slider"
          />
          <div className="flex items-center gap-1.5 pt-0.5">
            {VOICE_PRESETS.map((preset) => {
              const active = Math.abs(settings.minLfShare - preset.value) < 0.015;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onUpdateSettings({ minLfShare: preset.value })}
                  className={`flex-1 rounded border px-1.5 py-1 text-[10.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                      : 'border-white/[0.08] bg-[#161b23] text-[#98a2b3] hover:text-[#ebeef2] hover:bg-[#1e2530]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cooldown / Refractory Slider */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-cooldown" className="font-medium text-[#cfd6e0]">
              Cooldown / Refractory
            </label>
            <span
              id="readout-cooldown"
              className="font-mono-tabular font-semibold text-[#ebeef2]"
            >
              {settings.cooldownMs} ms
            </span>
          </div>
          <input
            id="slider-cooldown"
            type="range"
            min={150}
            max={2000}
            step={25}
            value={settings.cooldownMs}
            onChange={(e) => onUpdateSettings({ cooldownMs: Number(e.target.value) })}
            className="studio-slider"
          />
          <p className="text-[11px] text-[#7b8494] leading-snug">
            Peak-picking + cooldown prevents echoes from double-counting.
          </p>
        </div>

        <div className="mt-auto pt-1 text-[10.5px] text-[#667085] border-t border-white/[0.06]">
          65 Hz high-pass hum filter · Audio-only detection · Saved locally
        </div>
      </section>
    </aside>
  );
}
