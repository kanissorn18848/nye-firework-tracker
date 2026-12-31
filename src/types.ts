export type FireworkSource = 'detected' | 'simulated' | 'manual';

export interface FireworkEvent {
  id: string;
  timestamp: number; // epoch ms
  peakDb: number;    // relative dBFS (-90..0)
  lfShare: number;   // 0..1 ratio of 20-250 Hz energy
  source: FireworkSource;
}

export type BucketSizeMinutes = 1 | 5;

export interface DetectorSettings {
  thresholdDb: number;              // default -26 dBFS, range -72..-4
  minLfShare: number;               // default 0.36 (36%), range 0.15..0.70
  cooldownMs: number;               // default 600, range 200..2000
  bucketMinutes: BucketSizeMinutes; // default 1
  cameraEnabled: boolean;           // default false
}

export interface LiveAudioFrame {
  currentDb: number;          // -90..0
  peakHoldDb: number;         // -90..0 with 1.5s hold + decay
  noiseFloorDb: number;       // rolling 2s baseline dBFS
  lfShare: number;            // 0..1 (20-250 Hz energy share)
  waveform: Float32Array;     // 512 normalized samples (-1..1) for 60fps oscilloscope
  lastFlashAt: number;        // performance.now() timestamp of last firework flash
  lastTriggerDeltaDb: number; // jump above rolling floor at trigger time
}

export interface TimeBucketPoint {
  bucketStart: number;
  timeLabel: string; // local HH:MM
  count: number;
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
}
