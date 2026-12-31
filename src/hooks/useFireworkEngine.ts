import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioHudReadout,
  CalibrationState,
  DetectorSettings,
  FireworkSource,
  GateStatus,
  LiveAudioFrame,
  VideoQuality,
} from '../types';
import { formatLocalFileTimestamp } from './useFireworkSession';

const DB_MIN = -90;
const DB_MAX = 0;
const RMS_FLOOR = 3.16227766e-5; // ~ -90 dBFS
const WAVEFORM_SIZE = 512;
const CALIBRATION_DURATION_MS = 5000;
const AMBIENT_JUMP_DB = 10;
const LOCAL_ONSET_DB = 3.5;
const RECENT_MIN_WINDOW_MS = 200;
const AMBIENT_UP_RATE_DB_PER_SEC = 0.4;
const AMBIENT_DOWN_RATE = 3.5;
const PEAK_HOLD_MS = 1500;
const PEAK_DECAY_DB_PER_FRAME = 0.45;
const SIMULATION_DURATION_MS = 520;

const IDLE_GATES: GateStatus = {
  levelOk: false,
  transientOk: false,
  voiceOk: false,
  cooldownOk: true,
};

interface RecentSample {
  t: number;
  db: number;
}

interface UseFireworkEngineOptions {
  settings: DetectorSettings;
  updateSettings: (patch: Partial<DetectorSettings>) => void;
  onFireworkDetected: (source: FireworkSource, peakDb: number, lfShare: number) => void;
}

interface SelectedRecorderFormat {
  mimeType: string;
  ext: 'mp4' | 'webm';
}

function selectSupportedRecorderFormat(): SelectedRecorderFormat {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates: SelectedRecorderFormat[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function getVideoConstraints(quality: VideoQuality): MediaTrackConstraints {
  if (quality === '480p') {
    return {
      width: { ideal: 854 },
      height: { ideal: 480 },
      facingMode: 'environment',
    };
  }
  return {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: 'environment',
  };
}

function getVideoBitrate(quality: VideoQuality): number {
  return quality === '480p' ? 1_000_000 : 2_500_000;
}

function formatMediaError(err: unknown, withVideo: boolean): string {
  const error = err as DOMException | Error | undefined;
  const name = error && 'name' in error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return withVideo
      ? 'Microphone or camera permission was denied. Allow access in your browser settings or turn off Camera + Clip Recording to monitor audio only.'
      : 'Microphone permission was denied. Allow microphone access in your browser settings to detect fireworks live.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return withVideo
      ? 'No microphone or camera device was found. Connect a device or turn off Camera + Clip Recording to use audio only.'
      : 'No microphone was found on this device. Connect a microphone and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return withVideo
      ? 'Your microphone or camera is already in use by another application. Close the other app or try audio-only monitoring.'
      : 'Your microphone is currently busy in another application. Close the other app and try again.';
  }
  if (name === 'OverconstrainedError') {
    return 'The requested camera or microphone constraints are not supported on this device.';
  }
  return error?.message
    ? `Unable to start capture: ${error.message}`
    : 'Unable to access microphone or camera. Check browser permissions and try again.';
}

function fillSimulationWaveform(target: Float32Array, progress: number, nowPerf: number): number {
  const attack = Math.min(1, progress / 0.04);
  const boomEnv = attack * Math.exp(-progress * 5.0);
  const crackleEnv = progress > 0.08 ? Math.exp(-(progress - 0.08) * 6.5) * 0.42 : 0;
  const phaseBase = nowPerf * 0.015;

  let peakAbs = 0;
  for (let i = 0; i < target.length; i++) {
    const x = i / target.length;
    const boom =
      Math.sin((x * 11 + phaseBase) * Math.PI * 2) * 0.65 +
      Math.sin((x * 5.5 + phaseBase * 0.6) * Math.PI * 2) * 0.35;
    const pseudoRand = Math.sin((i + 1) * 12.9898 + phaseBase * 43.1) * 43758.5453;
    const noise = (pseudoRand - Math.floor(pseudoRand)) * 2 - 1;
    const sample = Math.max(-1, Math.min(1, boom * boomEnv + noise * crackleEnv));
    target[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peakAbs) peakAbs = abs;
  }
  return peakAbs;
}

export function useFireworkEngine({
  settings,
  updateSettings,
  onFireworkDetected,
}: UseFireworkEngineOptions) {
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState(false);
  const [hasCameraStream, setHasCameraStream] = useState(false);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [recordingLiveBytes, setRecordingLiveBytes] = useState(0);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedVideoSize, setRecordedVideoSize] = useState<number>(0);
  const [recordedFileExt, setRecordedFileExt] = useState<'mp4' | 'webm'>('webm');
  const [recordedFilename, setRecordedFilename] = useState<string>('nye-fireworks-clip.webm');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<CalibrationState>({
    active: false,
    remainingMs: 0,
    observedPeakDb: DB_MIN,
  });
  const [hudReadout, setHudReadout] = useState<AudioHudReadout>({
    currentDb: DB_MIN,
    noiseFloorDb: DB_MIN,
    lfShare: 0,
    gates: IDLE_GATES,
  });

  // High-frequency mutable state read directly by 60fps HTML5 Canvases
  const audioFrameRef = useRef<LiveAudioFrame>({
    currentDb: DB_MIN,
    peakHoldDb: DB_MIN,
    noiseFloorDb: DB_MIN,
    recentMinDb: DB_MIN,
    lfShare: 0,
    waveform: new Float32Array(WAVEFORM_SIZE),
    lastFlashAt: -10_000,
    lastTriggerDeltaDb: 0,
    gates: { ...IDLE_GATES },
  });

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const settingsRef = useRef<DetectorSettings>(settings);
  const updateSettingsRef = useRef(updateSettings);
  const onDetectedRef = useRef(onFireworkDetected);

  // Media / Web Audio handles
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const hpFilter1Ref = useRef<BiquadFilterNode | null>(null);
  const hpFilter2Ref = useRef<BiquadFilterNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordedMimeRef = useRef<string>('video/webm');
  const recordedExtRef = useRef<'mp4' | 'webm'>('webm');
  const recordedFilenameRef = useRef<string>('nye-fireworks-clip.webm');
  const recordedUrlRef = useRef<string | null>(null);
  const recordingStartMsRef = useRef<number>(0);
  const recordingBytesRef = useRef<number>(0);
  const recordingTimerRef = useRef<number | null>(null);

  // Loop & detection bookkeeping refs
  const rafIdRef = useRef<number | null>(null);
  const simRafIdRef = useRef<number | null>(null);
  const timeDomainBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const freqDomainBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const recentHistoryRef = useRef<RecentSample[]>([]);
  const ambientFloorDbRef = useRef<number | null>(null);
  const lastFramePerfRef = useRef<number>(0);
  const prevDbRef = useRef<number>(DB_MIN);
  const prevPrevDbRef = useRef<number>(DB_MIN);
  const prevLfShareRef = useRef<number>(0);
  const prevRecentMinDbRef = useRef<number>(DB_MIN);
  const peakHoldUntilRef = useRef<number>(0);
  const lastDetectionPerfRef = useRef<number>(-10_000);
  const lastHudSyncRef = useRef<number>(0);
  const simulationStartRef = useRef<number>(-10_000);
  const simulationUntilRef = useRef<number>(-10_000);
  const calibrationRef = useRef<{
    active: boolean;
    endsAt: number;
    observedPeakDb: number;
  }>({
    active: false,
    endsAt: 0,
    observedPeakDb: DB_MIN,
  });
  const pendingCalibrationRef = useRef(false);
  const isMountedRef = useRef(true);
  const isMonitoringRef = useRef(false);
  const activeCameraSettingRef = useRef<boolean>(false);
  const activeQualitySettingRef = useRef<VideoQuality>('720p');

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    updateSettingsRef.current = updateSettings;
  }, [updateSettings]);

  useEffect(() => {
    onDetectedRef.current = onFireworkDetected;
  }, [onFireworkDetected]);

  useEffect(() => {
    recordedUrlRef.current = recordedVideoUrl;
  }, [recordedVideoUrl]);

  const stopIdleSimLoop = useCallback(() => {
    if (simRafIdRef.current !== null) {
      cancelAnimationFrame(simRafIdRef.current);
      simRafIdRef.current = null;
    }
  }, []);

  const stopRecordingTimer = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, []);

  const releaseMediaResources = useCallback(
    (preserveVideoBlob: boolean) => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      stopRecordingTimer();

      const recorder = mediaRecorderRef.current;
      if (recorder) {
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Recorder may already be stopping
          }
        }
        mediaRecorderRef.current = null;
      }

      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }

      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = null;
      }

      for (const node of [sourceNodeRef.current, hpFilter1Ref.current, hpFilter2Ref.current]) {
        if (node) {
          try {
            node.disconnect();
          } catch {
            // Ignore disconnect errors
          }
        }
      }
      sourceNodeRef.current = null;
      hpFilter1Ref.current = null;
      hpFilter2Ref.current = null;

      analyserRef.current = null;
      timeDomainBufRef.current = null;
      freqDomainBufRef.current = null;
      recentHistoryRef.current = [];
      ambientFloorDbRef.current = null;
      lastFramePerfRef.current = 0;
      prevDbRef.current = DB_MIN;
      prevPrevDbRef.current = DB_MIN;
      prevLfShareRef.current = 0;
      prevRecentMinDbRef.current = DB_MIN;

      if (audioCtxRef.current) {
        const ctx = audioCtxRef.current;
        audioCtxRef.current = null;
        void ctx.close().catch(() => {
          // Ignore close errors
        });
      }

      calibrationRef.current.active = false;
      pendingCalibrationRef.current = false;
      isMonitoringRef.current = false;

      if (!preserveVideoBlob && recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }

      if (isMountedRef.current) {
        setIsMonitoring(false);
        setIsStarting(false);
        setIsRecordingVideo(false);
        setHasCameraStream(false);
        setRecordingElapsedMs(0);
        setRecordingLiveBytes(0);
        setCalibration((prev) => ({
          ...prev,
          active: false,
          remainingMs: 0,
        }));
        setHudReadout({
          currentDb: DB_MIN,
          noiseFloorDb: DB_MIN,
          lfShare: 0,
          gates: { ...IDLE_GATES },
        });
      }
    },
    [stopRecordingTimer]
  );

  const stopMonitoring = useCallback(() => {
    releaseMediaResources(true);
    const frame = audioFrameRef.current;
    frame.currentDb = DB_MIN;
    frame.noiseFloorDb = DB_MIN;
    frame.recentMinDb = DB_MIN;
    frame.lfShare = 0;
    frame.gates = { ...IDLE_GATES };
    frame.waveform.fill(0);
  }, [releaseMediaResources]);

  const beginCalibrationWindow = useCallback(() => {
    const nowPerf = performance.now();
    calibrationRef.current = {
      active: true,
      endsAt: nowPerf + CALIBRATION_DURATION_MS,
      observedPeakDb: DB_MIN,
    };
    setCalibration({
      active: true,
      remainingMs: CALIBRATION_DURATION_MS,
      observedPeakDb: DB_MIN,
      lastResult: undefined,
    });
  }, []);

  const runLiveLoop = useCallback(() => {
    const tick = (nowPerf: number) => {
      if (!isMonitoringRef.current || !analyserRef.current || !audioCtxRef.current) {
        return;
      }

      const analyser = analyserRef.current;
      const audioCtx = audioCtxRef.current;
      let tdBuf = timeDomainBufRef.current;
      let fdBuf = freqDomainBufRef.current;
      if (!tdBuf || tdBuf.length !== analyser.fftSize) {
        tdBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
        timeDomainBufRef.current = tdBuf;
      }
      if (!fdBuf || fdBuf.length !== analyser.frequencyBinCount) {
        fdBuf = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4));
        freqDomainBufRef.current = fdBuf;
      }

      analyser.getFloatTimeDomainData(tdBuf);
      analyser.getFloatFrequencyData(fdBuf);

      const dtSec =
        lastFramePerfRef.current > 0
          ? Math.min(0.1, Math.max(0.005, (nowPerf - lastFramePerfRef.current) / 1000))
          : 1 / 60;
      lastFramePerfRef.current = nowPerf;

      // Compute peak short-window RMS across last 1024 samples (four 256-sample windows)
      const tailStart = Math.max(0, tdBuf.length - 1024);
      let maxWindowRms = 0;
      for (let w = tailStart; w < tdBuf.length; w += 256) {
        const end = Math.min(tdBuf.length, w + 256);
        let sumSq = 0;
        const count = end - w;
        for (let i = w; i < end; i++) {
          const s = tdBuf[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, count));
        if (rms > maxWindowRms) maxWindowRms = rms;
      }

      let currentDb = Math.max(
        DB_MIN,
        Math.min(DB_MAX, 20 * Math.log10(Math.max(maxWindowRms, RMS_FLOOR)))
      );

      // Copy latest 512 samples into waveform buffer
      const frame = audioFrameRef.current;
      const waveStart = Math.max(0, tdBuf.length - WAVEFORM_SIZE);
      for (let i = 0; i < WAVEFORM_SIZE; i++) {
        frame.waveform[i] = tdBuf[waveStart + i] ?? 0;
      }

      // Compute Bass-vs-Voice spectral ratio (70-350 Hz vs 600-3500 Hz)
      // Immune to <65 Hz AC/fan hum AND immune to >3.5 kHz firework crackle
      const binHz = audioCtx.sampleRate / analyser.fftSize;
      const bassMinBin = Math.max(1, Math.floor(70 / binHz));
      const bassMaxBin = Math.min(fdBuf.length - 1, Math.ceil(350 / binHz));
      const voiceMinBin = Math.max(1, Math.floor(600 / binHz));
      const voiceMaxBin = Math.min(fdBuf.length - 1, Math.ceil(3500 / binHz));

      let bassPower = 0;
      let voicePower = 0;
      for (let i = bassMinBin; i <= bassMaxBin; i++) {
        const dbVal = fdBuf[i];
        if (Number.isFinite(dbVal)) {
          bassPower += Math.pow(10, dbVal / 10);
        }
      }
      for (let i = voiceMinBin; i <= voiceMaxBin; i++) {
        const dbVal = fdBuf[i];
        if (Number.isFinite(dbVal)) {
          voicePower += Math.pow(10, dbVal / 10);
        }
      }
      const denom = bassPower + voicePower;
      let lfShare = denom > 1e-12 ? Math.min(1, bassPower / denom) : 0;

      // Update asymmetric ambient floor (fast release down, capped +0.4 dB/s climb up)
      // Prevents continuous midnight barrages from blinding the detector
      let ambientFloorDb = ambientFloorDbRef.current;
      if (ambientFloorDb === null) {
        ambientFloorDb = currentDb;
      } else if (currentDb < ambientFloorDb) {
        ambientFloorDb = ambientFloorDb + (currentDb - ambientFloorDb) * Math.min(1, dtSec * AMBIENT_DOWN_RATE);
      } else {
        ambientFloorDb = Math.min(currentDb, ambientFloorDb + AMBIENT_UP_RATE_DB_PER_SEC * dtSec);
      }
      ambientFloorDbRef.current = ambientFloorDb;

      // Short-window local dip over prior 200ms (excluding current frame) for barrage onset detection
      const history = recentHistoryRef.current;
      const pruneBefore = nowPerf - RECENT_MIN_WINDOW_MS;
      while (history.length > 0 && history[0].t < pruneBefore) {
        history.shift();
      }
      let recentMinDb = currentDb;
      for (let i = 0; i < history.length; i++) {
        if (history[i].db < recentMinDb) {
          recentMinDb = history[i].db;
        }
      }
      history.push({ t: nowPerf, db: currentDb });

      const cfg = settingsRef.current;
      const cooldownOkNow = nowPerf - lastDetectionPerfRef.current >= cfg.cooldownMs;

      // Handle active 5-second room calibration (suppresses detections)
      if (calibrationRef.current.active) {
        if (currentDb > calibrationRef.current.observedPeakDb) {
          calibrationRef.current.observedPeakDb = currentDb;
        }
        const remaining = calibrationRef.current.endsAt - nowPerf;
        if (remaining <= 0) {
          const peakObserved = calibrationRef.current.observedPeakDb;
          const nextThreshold = Math.max(-72, Math.min(-4, Math.round(peakObserved + 12)));
          calibrationRef.current.active = false;
          updateSettingsRef.current({ thresholdDb: nextThreshold });
          setCalibration({
            active: false,
            remainingMs: 0,
            observedPeakDb: peakObserved,
            lastResult: {
              peakDb: Math.round(peakObserved * 10) / 10,
              newThresholdDb: nextThreshold,
              completedAt: Date.now(),
            },
          });
        } else if (nowPerf - lastHudSyncRef.current >= 80) {
          setCalibration((prev) => ({
            ...prev,
            active: true,
            remainingMs: Math.max(0, remaining),
            observedPeakDb: calibrationRef.current.observedPeakDb,
          }));
        }
      } else {
        // 3-frame local peak-picking evaluated on the previous frame (candDb = prevDb)
        const candDb = prevDbRef.current;
        const prevPrevDb = prevPrevDbRef.current;
        const candLfShare = prevLfShareRef.current;
        const candRecentMinDb = prevRecentMinDbRef.current;

        const isLocalPeak = candDb >= prevPrevDb && candDb > currentDb;
        const levelOk = candDb >= cfg.thresholdDb;
        const aboveAmbientOk = candDb - ambientFloorDb >= AMBIENT_JUMP_DB;
        const localOnsetOk = candDb - candRecentMinDb >= LOCAL_ONSET_DB;
        const transientOk = aboveAmbientOk && localOnsetOk;
        const voiceOk = candLfShare >= cfg.minLfShare;

        if (isLocalPeak && levelOk && transientOk && voiceOk && cooldownOkNow) {
          lastDetectionPerfRef.current = nowPerf;
          frame.lastFlashAt = nowPerf;
          frame.lastTriggerDeltaDb = candDb - ambientFloorDb;
          onDetectedRef.current(
            'detected',
            Math.round(candDb * 10) / 10,
            Math.round(candLfShare * 1000) / 1000
          );
        }
      }

      // Shift 3-frame peak history BEFORE overlaying synthetic simulation visuals
      prevPrevDbRef.current = prevDbRef.current;
      prevDbRef.current = currentDb;
      prevLfShareRef.current = lfShare;
      prevRecentMinDbRef.current = recentMinDb;

      // Live gate status for diagnostic badges (current frame)
      const isSimulating = nowPerf < simulationUntilRef.current;
      let liveGates: GateStatus = {
        levelOk: currentDb >= cfg.thresholdDb,
        transientOk:
          currentDb - ambientFloorDb >= AMBIENT_JUMP_DB &&
          currentDb - recentMinDb >= LOCAL_ONSET_DB,
        voiceOk: lfShare >= cfg.minLfShare,
        cooldownOk: cooldownOkNow,
      };

      // Overlay active simulation burst if user clicks "Simulate Firework" while monitoring
      if (isSimulating) {
        const progress = Math.min(
          1,
          (nowPerf - simulationStartRef.current) / SIMULATION_DURATION_MS
        );
        fillSimulationWaveform(frame.waveform, progress, nowPerf);
        const simDb = -6.2 - progress * 74;
        if (simDb > currentDb) {
          currentDb = simDb;
          lfShare = Math.max(lfShare, 0.86 - progress * 0.2);
        }
        if (progress < 0.35) {
          liveGates = {
            levelOk: true,
            transientOk: true,
            voiceOk: true,
            cooldownOk: true,
          };
        }
      }

      // Peak-hold tracking
      if (currentDb >= frame.peakHoldDb) {
        frame.peakHoldDb = currentDb;
        peakHoldUntilRef.current = nowPerf + PEAK_HOLD_MS;
      } else if (nowPerf > peakHoldUntilRef.current) {
        frame.peakHoldDb = Math.max(currentDb, frame.peakHoldDb - PEAK_DECAY_DB_PER_FRAME);
      }

      frame.currentDb = currentDb;
      frame.noiseFloorDb = ambientFloorDb;
      frame.recentMinDb = recentMinDb;
      frame.lfShare = lfShare;
      frame.gates = liveGates;

      // Throttle React numeric HUD updates (~12 Hz)
      if (nowPerf - lastHudSyncRef.current >= 80) {
        lastHudSyncRef.current = nowPerf;
        setHudReadout({
          currentDb,
          noiseFloorDb: ambientFloorDb,
          lfShare,
          gates: liveGates,
        });
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, []);

  const startMonitoring = useCallback(
    async (overrideCameraEnabled?: boolean, overrideQuality?: VideoQuality): Promise<boolean> => {
      const wantVideo =
        typeof overrideCameraEnabled === 'boolean'
          ? overrideCameraEnabled
          : settingsRef.current.cameraEnabled;
      const quality = overrideQuality ?? settingsRef.current.videoQuality;

      setMediaError(null);
      setIsStarting(true);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setMediaError(
          'Your browser does not support Web Audio microphone capture (getUserMedia). Use a modern Chromium, Firefox, or Safari browser on HTTPS or localhost.'
        );
        setIsStarting(false);
        return false;
      }

      // Clean up any existing stream before acquiring a new one
      releaseMediaResources(true);
      setIsStarting(true);

      let stream: MediaStream | null = null;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
            video: wantVideo ? getVideoConstraints(quality) : false,
          });
        } catch (constraintErr) {
          const name = (constraintErr as DOMException)?.name;
          if (name === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: wantVideo,
            });
          } else {
            throw constraintErr;
          }
        }

        if (!isMountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }

        stopIdleSimLoop();
        streamRef.current = stream;
        activeCameraSettingRef.current = wantVideo;
        activeQualitySettingRef.current = quality;

        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }

        // Audio-only detection graph: Source -> 2x 65Hz High-Pass Biquads -> Analyser
        // (Removes 50/60 Hz indoor AC/fan hum while keeping MediaRecorder stream untouched)
        const source = audioCtx.createMediaStreamSource(stream);
        const hp1 = audioCtx.createBiquadFilter();
        hp1.type = 'highpass';
        hp1.frequency.value = 65;
        hp1.Q.value = 0.707;
        const hp2 = audioCtx.createBiquadFilter();
        hp2.type = 'highpass';
        hp2.frequency.value = 65;
        hp2.Q.value = 0.707;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0.12;

        source.connect(hp1);
        hp1.connect(hp2);
        hp2.connect(analyser);
        // Do NOT connect to destination to avoid speaker feedback loops

        audioCtxRef.current = audioCtx;
        sourceNodeRef.current = source;
        hpFilter1Ref.current = hp1;
        hpFilter2Ref.current = hp2;
        analyserRef.current = analyser;
        recentHistoryRef.current = [];
        ambientFloorDbRef.current = null;
        lastFramePerfRef.current = 0;
        prevDbRef.current = DB_MIN;
        prevPrevDbRef.current = DB_MIN;
        prevLfShareRef.current = 0;
        prevRecentMinDbRef.current = DB_MIN;
        isMonitoringRef.current = true;

        const hasVideoTrack = stream.getVideoTracks().length > 0;
        setHasCameraStream(hasVideoTrack);

        if (hasVideoTrack && videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          void videoPreviewRef.current.play().catch(() => {});
        }

        // Start optional MediaRecorder when video+audio capture is enabled
        if (hasVideoTrack && typeof MediaRecorder !== 'undefined') {
          const selected = selectSupportedRecorderFormat();
          recordedChunksRef.current = [];
          recordedMimeRef.current = selected.mimeType || `video/${selected.ext}`;
          recordedExtRef.current = selected.ext;
          recordedFilenameRef.current = `nye-fireworks-clip-${formatLocalFileTimestamp(new Date())}.${selected.ext}`;
          recordingBytesRef.current = 0;
          recordingStartMsRef.current = Date.now();
          setRecordingElapsedMs(0);
          setRecordingLiveBytes(0);

          try {
            const recorderOptions: MediaRecorderOptions = {
              videoBitsPerSecond: getVideoBitrate(quality),
            };
            if (selected.mimeType) {
              recorderOptions.mimeType = selected.mimeType;
            }
            const recorder = new MediaRecorder(stream, recorderOptions);
            const clipMime = recordedMimeRef.current;
            const clipExt = recordedExtRef.current;
            const clipFilename = recordedFilenameRef.current;

            recorder.ondataavailable = (ev: BlobEvent) => {
              if (ev.data && ev.data.size > 0) {
                recordedChunksRef.current.push(ev.data);
                recordingBytesRef.current += ev.data.size;
                if (isMountedRef.current) {
                  setRecordingLiveBytes(recordingBytesRef.current);
                }
              }
            };

            recorder.onstop = () => {
              if (recordedChunksRef.current.length === 0) return;
              const blob = new Blob(recordedChunksRef.current, { type: clipMime });
              recordedChunksRef.current = [];
              if (recordedUrlRef.current) {
                URL.revokeObjectURL(recordedUrlRef.current);
              }
              const nextUrl = URL.createObjectURL(blob);
              recordedUrlRef.current = nextUrl;
              if (isMountedRef.current) {
                setRecordedVideoUrl(nextUrl);
                setRecordedVideoSize(blob.size);
                setRecordedFileExt(clipExt);
                setRecordedFilename(clipFilename);
                setIsRecordingVideo(false);
                setRecordingElapsedMs(0);
                setRecordingLiveBytes(0);
              }
            };

            recorder.start(1000);
            mediaRecorderRef.current = recorder;
            setIsRecordingVideo(true);

            stopRecordingTimer();
            recordingTimerRef.current = window.setInterval(() => {
              if (isMountedRef.current) {
                setRecordingElapsedMs(Date.now() - recordingStartMsRef.current);
              }
            }, 1000);
          } catch {
            setMediaError('Camera preview is active, but MediaRecorder could not start in this browser.');
          }
        }

        setIsMonitoring(true);
        setIsStarting(false);

        if (pendingCalibrationRef.current) {
          pendingCalibrationRef.current = false;
          beginCalibrationWindow();
        }

        runLiveLoop();
        return true;
      } catch (err) {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        if (isMountedRef.current) {
          setMediaError(formatMediaError(err, wantVideo));
          setIsStarting(false);
          setIsMonitoring(false);
          setHasCameraStream(false);
          setIsRecordingVideo(false);
        }
        pendingCalibrationRef.current = false;
        return false;
      }
    },
    [beginCalibrationWindow, releaseMediaResources, runLiveLoop, stopIdleSimLoop, stopRecordingTimer]
  );

  // Sync video element when stream attaches after React mounts <video>
  useEffect(() => {
    if (hasCameraStream && videoPreviewRef.current && streamRef.current) {
      if (videoPreviewRef.current.srcObject !== streamRef.current) {
        videoPreviewRef.current.srcObject = streamRef.current;
        void videoPreviewRef.current.play().catch(() => {});
      }
    }
  }, [hasCameraStream]);

  // Restart capture cleanly if cameraEnabled or videoQuality changes while monitoring
  useEffect(() => {
    if (!isMonitoringRef.current || isStarting) return;
    const cameraChanged = activeCameraSettingRef.current !== settings.cameraEnabled;
    const qualityChanged =
      settings.cameraEnabled && activeQualitySettingRef.current !== settings.videoQuality;
    if (cameraChanged || qualityChanged) {
      void startMonitoring(settings.cameraEnabled, settings.videoQuality);
    }
  }, [isStarting, settings.cameraEnabled, settings.videoQuality, startMonitoring]);

  const startCalibration = useCallback(async () => {
    if (calibrationRef.current.active) return;
    setMediaError(null);
    if (!isMonitoringRef.current) {
      pendingCalibrationRef.current = true;
      const started = await startMonitoring();
      if (!started) {
        pendingCalibrationRef.current = false;
      }
      return;
    }
    beginCalibrationWindow();
  }, [beginCalibrationWindow, startMonitoring]);

  const cancelCalibration = useCallback(() => {
    calibrationRef.current.active = false;
    pendingCalibrationRef.current = false;
    setCalibration((prev) => ({
      ...prev,
      active: false,
      remainingMs: 0,
    }));
  }, []);

  const clearCalibrationResult = useCallback(() => {
    setCalibration((prev) => (prev.lastResult ? { ...prev, lastResult: undefined } : prev));
  }, []);

  const simulateFirework = useCallback(() => {
    const nowPerf = performance.now();
    simulationStartRef.current = nowPerf;
    simulationUntilRef.current = nowPerf + SIMULATION_DURATION_MS;

    const frame = audioFrameRef.current;
    frame.lastFlashAt = nowPerf;
    frame.lastTriggerDeltaDb = 24;
    frame.peakHoldDb = -6.2;
    frame.currentDb = -6.2;
    frame.lfShare = 0.86;
    frame.gates = {
      levelOk: true,
      transientOk: true,
      voiceOk: true,
      cooldownOk: true,
    };
    peakHoldUntilRef.current = nowPerf + PEAK_HOLD_MS;

    onDetectedRef.current('simulated', -6.2, 0.86);

    if (!isMonitoringRef.current) {
      stopIdleSimLoop();
      const simLoop = (ts: number) => {
        if (isMonitoringRef.current) {
          stopIdleSimLoop();
          return;
        }
        const elapsed = ts - simulationStartRef.current;
        const progress = Math.min(1, Math.max(0, elapsed / SIMULATION_DURATION_MS));
        const activeFrame = audioFrameRef.current;

        if (elapsed < SIMULATION_DURATION_MS) {
          fillSimulationWaveform(activeFrame.waveform, progress, ts);
          const simDb = -6.2 - progress * 76;
          activeFrame.currentDb = Math.max(DB_MIN, simDb);
          activeFrame.lfShare = Math.max(0, 0.86 * (1 - progress * 0.6));
          activeFrame.noiseFloorDb = -74;
          activeFrame.gates = {
            levelOk: progress < 0.45,
            transientOk: progress < 0.4,
            voiceOk: progress < 0.55,
            cooldownOk: true,
          };
        } else {
          activeFrame.waveform.fill(0);
          activeFrame.currentDb = DB_MIN;
          activeFrame.lfShare = 0;
          activeFrame.gates = { ...IDLE_GATES };
        }

        if (ts > peakHoldUntilRef.current) {
          activeFrame.peakHoldDb = Math.max(
            activeFrame.currentDb,
            activeFrame.peakHoldDb - PEAK_DECAY_DB_PER_FRAME * 1.6
          );
        }

        if (ts - lastHudSyncRef.current >= 60) {
          lastHudSyncRef.current = ts;
          setHudReadout({
            currentDb: activeFrame.currentDb,
            noiseFloorDb: activeFrame.noiseFloorDb,
            lfShare: activeFrame.lfShare,
            gates: activeFrame.gates,
          });
        }

        if (elapsed < 2200 || activeFrame.peakHoldDb > DB_MIN + 1) {
          simRafIdRef.current = requestAnimationFrame(simLoop);
        } else {
          activeFrame.peakHoldDb = DB_MIN;
          activeFrame.currentDb = DB_MIN;
          activeFrame.noiseFloorDb = DB_MIN;
          activeFrame.lfShare = 0;
          activeFrame.gates = { ...IDLE_GATES };
          setHudReadout({
            currentDb: DB_MIN,
            noiseFloorDb: DB_MIN,
            lfShare: 0,
            gates: { ...IDLE_GATES },
          });
          simRafIdRef.current = null;
        }
      };
      simRafIdRef.current = requestAnimationFrame(simLoop);
    }
  }, [stopIdleSimLoop]);

  const clearMediaError = useCallback(() => {
    setMediaError(null);
  }, []);

  const clearRecording = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
    setRecordedVideoUrl(null);
    setRecordedVideoSize(0);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopIdleSimLoop();
      releaseMediaResources(false);
    };
  }, [releaseMediaResources, stopIdleSimLoop]);

  return {
    audioFrameRef,
    videoPreviewRef,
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
    hudReadout,
    startMonitoring,
    stopMonitoring,
    startCalibration,
    cancelCalibration,
    clearCalibrationResult,
    simulateFirework,
    clearMediaError,
    clearRecording,
  };
}
