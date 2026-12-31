export type FireworkSource = 'detected' | 'simulated' | 'manual';

export type VideoQuality = '720p' | '480p';

export interface FireworkEvent {
  id: string;
  timestamp: number; // epoch ms
  peakDb: number;    // relative dBFS (-90..0)
  lfShare: number;   // 0..1 bass-vs-voice spectral ratio (70-350 Hz vs 600-3500 Hz)
  source: FireworkSource;
}

export type BucketSizeMinutes = 1 | 5;

export interface DetectorSettings {
  thresholdDb: number;              // default -32 dBFS, range -72..-4
  minLfShare: number;               // default 0.55 (55% bass-vs-voice ratio), range 0.20..0.85
  cooldownMs: number;               // default 350, range 150..2000
  bucketMinutes: BucketSizeMinutes; // default 1
  cameraEnabled: boolean;           // default false
  videoQuality: VideoQuality;       // default '720p'
  showPeakDbOverlay: boolean;       // default true
}

export interface GateStatus {
  levelOk: boolean;
  transientOk: boolean;
  voiceOk: boolean;
  cooldownOk: boolean;
}

export interface LiveAudioFrame {
  currentDb: number;          // -90..0
  peakHoldDb: number;         // -90..0 with 1.5s hold + decay
  noiseFloorDb: number;       // asymmetric slow ambient floor dBFS
  recentMinDb: number;        // short-window (200ms) local dip dBFS
  lfShare: number;            // 0..1 (70-350 Hz vs 600-3500 Hz ratio)
  waveform: Float32Array;     // 512 normalized samples (-1..1) for 60fps oscilloscope
  lastFlashAt: number;        // performance.now() timestamp of last firework flash
  lastTriggerDeltaDb: number; // jump above slow ambient floor at trigger time
  gates: GateStatus;          // live detection gate status
}

export interface TimeBucketPoint {
  bucketStart: number;
  timeLabel: string;      // local HH:MM
  count: number;
  maxPeakDb: number | null;
}

export interface CalibrationState {
  active: boolean;
  remainingMs: number;
  observedPeakDb: number;
  lastResult?: {
    peakDb: number;
    newThresholdDb: number;
    completedAt: number;
  };
}

export interface AudioHudReadout {
  currentDb: number;
  noiseFloorDb: number;
  lfShare: number;
  gates: GateStatus;
}
