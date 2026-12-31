import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioHudReadout,
  CalibrationState,
  DetectorSettings,
  FireworkSource,
  LiveAudioFrame,
} from '../types';

const DB_MIN = -90;
const DB_MAX = 0;
const RMS_FLOOR = 3.16227766e-5; // ~ -90 dBFS
const WAVEFORM_SIZE = 512;
const CALIBRATION_DURATION_MS = 5000;
const TRANSIENT_JUMP_DB = 10;
const FLOOR_WINDOW_MS = 2080;
const FLOOR_EXCLUDE_RECENT_MS = 80;
const PEAK_HOLD_MS = 1500;
const PEAK_DECAY_DB_PER_FRAME = 0.45;
const SIMULATION_DURATION_MS = 500;

interface FloorSample {
  t: number;
  db: number;
}

interface UseFireworkEngineOptions {
  settings: DetectorSettings;
  updateSettings: (patch: Partial<DetectorSettings>) => void;
  onFireworkDetected: (source: FireworkSource, peakDb: number, lfShare: number) => void;
}

function selectSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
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
  // Decaying low-frequency firework boom (48-85 Hz) + high-frequency crackle burst
  const attack = Math.min(1, progress / 0.04);
  const boomEnv = attack * Math.exp(-progress * 5.2);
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
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedVideoSize, setRecordedVideoSize] = useState<number>(0);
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
  });

  // High-frequency mutable state read directly by 60fps HTML5 Canvases
  const audioFrameRef = useRef<LiveAudioFrame>({
    currentDb: DB_MIN,
    peakHoldDb: DB_MIN,
    noiseFloorDb: DB_MIN,
    lfShare: 0,
    waveform: new Float32Array(WAVEFORM_SIZE),
    lastFlashAt: -10_000,
    lastTriggerDeltaDb: 0,
  });

  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const settingsRef = useRef<DetectorSettings>(settings);
  const updateSettingsRef = useRef(updateSettings);
  const onDetectedRef = useRef(onFireworkDetected);

  // Media / Web Audio handles
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordedMimeRef = useRef<string>('video/webm');
  const recordedUrlRef = useRef<string | null>(null);

  // Loop & detection bookkeeping refs
  const rafIdRef = useRef<number | null>(null);
  const simRafIdRef = useRef<number | null>(null);
  const timeDomainBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const freqDomainBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const floorHistoryRef = useRef<FloorSample[]>([]);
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

  const releaseMediaResources = useCallback(
    (preserveVideoBlob: boolean) => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      // Finalize recorder safely before stopping tracks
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

      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        sourceNodeRef.current = null;
      }

      analyserRef.current = null;
      timeDomainBufRef.current = null;
      freqDomainBufRef.current = null;
      floorHistoryRef.current = [];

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
        setCalibration((prev) => ({
          ...prev,
          active: false,
          remainingMs: 0,
        }));
        setHudReadout({
          currentDb: DB_MIN,
          noiseFloorDb: DB_MIN,
          lfShare: 0,
        });
      }
    },
    []
  );

  const stopMonitoring = useCallback(() => {
    releaseMediaResources(true);
    // Reset visual frame gently to idle
    audioFrameRef.current.currentDb = DB_MIN;
    audioFrameRef.current.noiseFloorDb = DB_MIN;
    audioFrameRef.current.lfShare = 0;
    audioFrameRef.current.waveform.fill(0);
  }, [releaseMediaResources]);

  const beginCalibrationWindow = useCallback(() => {
    const nowPerf = performance.now();
    calibrationRef.current = {
      active: true,
      endsAt: nowPerf + CALIBRATION_DURATION_MS,
      observedPeakDb: DB_MIN,
    };
    setCalibration((prev) => ({
      ...prev,
      active: true,
      remainingMs: CALIBRATION_DURATION_MS,
      observedPeakDb: DB_MIN,
    }));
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

      // Compute low-frequency power share (20-250 Hz / 20-8000 Hz)
      const binHz = audioCtx.sampleRate / analyser.fftSize;
      const minBin = Math.max(1, Math.floor(20 / binHz));
      const lfMaxBin = Math.min(fdBuf.length - 1, Math.ceil(250 / binHz));
      const totalMaxBin = Math.min(fdBuf.length - 1, Math.ceil(8000 / binHz));

      let lfPower = 0;
      let totalPower = 0;
      for (let i = minBin; i <= totalMaxBin; i++) {
        const dbVal = fdBuf[i];
        const linear = Number.isFinite(dbVal) ? Math.pow(10, dbVal / 10) : 0;
        totalPower += linear;
        if (i <= lfMaxBin) {
          lfPower += linear;
        }
      }
      let lfShare = totalPower > 1e-12 ? Math.min(1, lfPower / totalPower) : 0;

      // Update rolling 2s noise floor excluding immediate 80ms transient rise window
      const history = floorHistoryRef.current;
      history.push({ t: nowPerf, db: currentDb });
      const pruneBefore = nowPerf - FLOOR_WINDOW_MS;
      while (history.length > 0 && history[0].t < pruneBefore) {
        history.shift();
      }
      const baselineBefore = nowPerf - FLOOR_EXCLUDE_RECENT_MS;
      let floorSum = 0;
      let floorCount = 0;
      for (let i = 0; i < history.length; i++) {
        if (history[i].t <= baselineBefore) {
          floorSum += history[i].db;
          floorCount++;
        }
      }
      const noiseFloorDb = floorCount > 0 ? floorSum / floorCount : currentDb;

      // Handle active 5-second room calibration (suppresses false detections)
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
        // Real-time 4-condition firework trigger gate
        const cfg = settingsRef.current;
        const deltaDb = currentDb - noiseFloorDb;
        const passesThreshold = currentDb >= cfg.thresholdDb;
        const passesTransient = deltaDb >= TRANSIENT_JUMP_DB;
        const passesVoiceFilter = lfShare >= cfg.minLfShare;
        const passesCooldown = nowPerf - lastDetectionPerfRef.current >= cfg.cooldownMs;

        if (passesThreshold && passesTransient && passesVoiceFilter && passesCooldown) {
          lastDetectionPerfRef.current = nowPerf;
          frame.lastFlashAt = nowPerf;
          frame.lastTriggerDeltaDb = deltaDb;
          onDetectedRef.current(
            'detected',
            Math.round(currentDb * 10) / 10,
            Math.round(lfShare * 1000) / 1000
          );
        }
      }

      // Overlay active simulation burst if user clicks "Simulate Firework" while monitoring
      if (nowPerf < simulationUntilRef.current) {
        const progress = Math.min(
          1,
          (nowPerf - simulationStartRef.current) / SIMULATION_DURATION_MS
        );
        fillSimulationWaveform(frame.waveform, progress, nowPerf);
        const simDb = -6 - progress * 74;
        if (simDb > currentDb) {
          currentDb = simDb;
          lfShare = Math.max(lfShare, 0.64 - progress * 0.25);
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
      frame.noiseFloorDb = noiseFloorDb;
      frame.lfShare = lfShare;

      // Throttle React numeric HUD updates (~12 Hz)
      if (nowPerf - lastHudSyncRef.current >= 80) {
        lastHudSyncRef.current = nowPerf;
        setHudReadout({
          currentDb,
          noiseFloorDb,
          lfShare,
        });
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, []);

  const startMonitoring = useCallback(
    async (overrideCameraEnabled?: boolean): Promise<boolean> => {
      const wantVideo =
        typeof overrideCameraEnabled === 'boolean'
          ? overrideCameraEnabled
          : settingsRef.current.cameraEnabled;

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
            video: wantVideo
              ? {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  facingMode: 'environment',
                }
              : false,
          });
        } catch (constraintErr) {
          const name = (constraintErr as DOMException)?.name;
          if (name === 'OverconstrainedError') {
            // Fallback to basic constraints if device rejects ideal settings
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

        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextCtor();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0.15;
        // Do NOT connect to destination to avoid speaker feedback loops
        source.connect(analyser);

        audioCtxRef.current = audioCtx;
        sourceNodeRef.current = source;
        analyserRef.current = analyser;
        floorHistoryRef.current = [];
        isMonitoringRef.current = true;

        const hasVideoTrack = stream.getVideoTracks().length > 0;
        setHasCameraStream(hasVideoTrack);

        if (hasVideoTrack && videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          void videoPreviewRef.current.play().catch(() => {
            // Autoplay muted preview may resolve silently
          });
        }

        // Start optional MediaRecorder when video+audio capture is enabled
        if (hasVideoTrack && typeof MediaRecorder !== 'undefined') {
          const mimeType = selectSupportedMimeType();
          recordedChunksRef.current = [];
          recordedMimeRef.current = mimeType || 'video/webm';
          try {
            const recorder = mimeType
              ? new MediaRecorder(stream, { mimeType })
              : new MediaRecorder(stream);

            recorder.ondataavailable = (ev: BlobEvent) => {
              if (ev.data && ev.data.size > 0) {
                recordedChunksRef.current.push(ev.data);
              }
            };

            recorder.onstop = () => {
              if (recordedChunksRef.current.length === 0) return;
              const blob = new Blob(recordedChunksRef.current, {
                type: recordedMimeRef.current || 'video/webm',
              });
              recordedChunksRef.current = [];
              if (recordedUrlRef.current) {
                URL.revokeObjectURL(recordedUrlRef.current);
              }
              const nextUrl = URL.createObjectURL(blob);
              recordedUrlRef.current = nextUrl;
              if (isMountedRef.current) {
                setRecordedVideoUrl(nextUrl);
                setRecordedVideoSize(blob.size);
                setIsRecordingVideo(false);
              }
            };

            recorder.start(500);
            mediaRecorderRef.current = recorder;
            setIsRecordingVideo(true);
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
    [beginCalibrationWindow, releaseMediaResources, runLiveLoop, stopIdleSimLoop]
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

  // If cameraEnabled changes while monitoring is active, restart capture cleanly
  useEffect(() => {
    if (!isMonitoringRef.current || isStarting) return;
    if (activeCameraSettingRef.current !== settings.cameraEnabled) {
      void startMonitoring(settings.cameraEnabled);
    }
  }, [isStarting, settings.cameraEnabled, startMonitoring]);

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

  const simulateFirework = useCallback(() => {
    const nowPerf = performance.now();
    simulationStartRef.current = nowPerf;
    simulationUntilRef.current = nowPerf + SIMULATION_DURATION_MS;

    const frame = audioFrameRef.current;
    frame.lastFlashAt = nowPerf;
    frame.lastTriggerDeltaDb = 24;
    frame.peakHoldDb = -6.2;
    frame.currentDb = -6.2;
    frame.lfShare = 0.64;
    peakHoldUntilRef.current = nowPerf + PEAK_HOLD_MS;

    onDetectedRef.current('simulated', -6.2, 0.64);

    // If microphone monitoring is idle, drive a short self-terminating animation loop
    // so the waveform oscilloscope and dB meter animate vividly for the simulated blast.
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
          activeFrame.lfShare = Math.max(0, 0.64 * (1 - progress * 0.72));
        } else {
          activeFrame.waveform.fill(0);
          activeFrame.currentDb = DB_MIN;
          activeFrame.lfShare = 0;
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
            noiseFloorDb: -76,
            lfShare: activeFrame.lfShare,
          });
        }

        if (elapsed < 2200 || activeFrame.peakHoldDb > DB_MIN + 1) {
          simRafIdRef.current = requestAnimationFrame(simLoop);
        } else {
          activeFrame.peakHoldDb = DB_MIN;
          activeFrame.currentDb = DB_MIN;
          activeFrame.lfShare = 0;
          setHudReadout({
            currentDb: DB_MIN,
            noiseFloorDb: DB_MIN,
            lfShare: 0,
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

  // Strict cleanup on unmount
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
    recordedVideoUrl,
    recordedVideoSize,
    mediaError,
    calibration,
    hudReadout,
    startMonitoring,
    stopMonitoring,
    startCalibration,
    cancelCalibration,
    simulateFirework,
    clearMediaError,
    clearRecording,
  };
}
