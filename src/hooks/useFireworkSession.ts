import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BucketSizeMinutes,
  DetectorSettings,
  FireworkEvent,
  FireworkSource,
  TimeBucketPoint,
} from '../types';

const STORAGE_KEY = 'nye-firework-tracker:v1';

export const DEFAULT_SETTINGS: DetectorSettings = {
  thresholdDb: -26,
  minLfShare: 0.36,
  cooldownMs: 600,
  bucketMinutes: 1,
  cameraEnabled: false,
};

interface StoredSession {
  events: FireworkEvent[];
  settings: DetectorSettings;
}

function isValidEvent(value: unknown): value is FireworkEvent {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.timestamp === 'number' &&
    Number.isFinite(e.timestamp) &&
    typeof e.peakDb === 'number' &&
    Number.isFinite(e.peakDb) &&
    typeof e.lfShare === 'number' &&
    Number.isFinite(e.lfShare) &&
    (e.source === 'detected' || e.source === 'simulated' || e.source === 'manual')
  );
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function loadSession(): StoredSession {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { events: [], settings: DEFAULT_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    const events = Array.isArray(parsed.events) ? parsed.events.filter(isValidEvent) : [];
    const s = parsed.settings;
    const bucketMinutes: BucketSizeMinutes = s?.bucketMinutes === 5 ? 5 : 1;
    const settings: DetectorSettings = {
      thresholdDb:
        typeof s?.thresholdDb === 'number' && Number.isFinite(s.thresholdDb)
          ? clamp(Math.round(s.thresholdDb), -72, -4)
          : DEFAULT_SETTINGS.thresholdDb,
      minLfShare:
        typeof s?.minLfShare === 'number' && Number.isFinite(s.minLfShare)
          ? clamp(s.minLfShare, 0.15, 0.7)
          : DEFAULT_SETTINGS.minLfShare,
      cooldownMs:
        typeof s?.cooldownMs === 'number' && Number.isFinite(s.cooldownMs)
          ? clamp(Math.round(s.cooldownMs), 200, 2000)
          : DEFAULT_SETTINGS.cooldownMs,
      bucketMinutes,
      cameraEnabled: typeof s?.cameraEnabled === 'boolean' ? s.cameraEnabled : false,
    };
    return { events, settings };
  } catch {
    return { events: [], settings: DEFAULT_SETTINGS };
  }
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fw-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const clockFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const bucketFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function formatCsvField(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function useFireworkSession() {
  const [initial] = useState<StoredSession>(() => loadSession());
  const [events, setEvents] = useState<FireworkEvent[]>(initial.events);
  const [settings, setSettings] = useState<DetectorSettings>(initial.settings);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const timeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    } catch {
      return 'Local';
    }
  }, []);

  // Persist session changes to localStorage
  useEffect(() => {
    try {
      const payload: StoredSession = { events, settings };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, [events, settings]);

  // 1-second local wall-clock ticker for clock display, rate decay, and chart window
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const addEvent = useCallback(
    (source: FireworkSource, peakDb: number, lfShare: number): FireworkEvent => {
      const ts = Date.now();
      const event: FireworkEvent = {
        id: createId(),
        timestamp: ts,
        peakDb: Math.round(peakDb * 10) / 10,
        lfShare: Math.round(clamp(lfShare, 0, 1) * 1000) / 1000,
        source,
      };
      setEvents((prev) => [...prev, event]);
      setNowMs(ts);
      return event;
    },
    []
  );

  const addManualEvent = useCallback(() => {
    return addEvent('manual', settings.thresholdDb, settings.minLfShare);
  }, [addEvent, settings.minLfShare, settings.thresholdDb]);

  const undoLastEvent = useCallback(() => {
    setEvents((prev) => (prev.length === 0 ? prev : prev.slice(0, -1)));
  }, []);

  const resetSession = useCallback(() => {
    setEvents([]);
  }, []);

  const updateSettings = useCallback((patch: Partial<DetectorSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const localClock = useMemo(() => clockFormatter.format(nowMs), [nowMs]);

  const currentRatePerMin = useMemo(() => {
    const cutoff = nowMs - 60_000;
    let count = 0;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].timestamp >= cutoff) {
        count++;
      }
    }
    return count;
  }, [events, nowMs]);

  const peakMinute = useMemo<{ label: string; count: number } | null>(() => {
    if (events.length === 0) return null;
    const counts = new Map<number, number>();
    let bestBucket = 0;
    let bestCount = 0;
    for (const e of events) {
      const bucket = Math.floor(e.timestamp / 60_000) * 60_000;
      const next = (counts.get(bucket) ?? 0) + 1;
      counts.set(bucket, next);
      if (next > bestCount || (next === bestCount && bucket > bestBucket)) {
        bestCount = next;
        bestBucket = bucket;
      }
    }
    return {
      label: bucketFormatter.format(bestBucket),
      count: bestCount,
    };
  }, [events]);

  const chartData = useMemo<TimeBucketPoint[]>(() => {
    const bucketMs = settings.bucketMinutes * 60_000;
    const currentBucket = Math.floor(nowMs / bucketMs) * bucketMs;

    let earliestBucket: number | null = null;
    const bucketCounts = new Map<number, number>();
    for (const e of events) {
      const b = Math.floor(e.timestamp / bucketMs) * bucketMs;
      bucketCounts.set(b, (bucketCounts.get(b) ?? 0) + 1);
      if (earliestBucket === null || b < earliestBucket) {
        earliestBucket = b;
      }
    }

    const minWindowStart = currentBucket - 11 * bucketMs;
    const maxHistoryStart = currentBucket - 179 * bucketMs;
    const rawStart = earliestBucket !== null ? Math.min(earliestBucket, minWindowStart) : minWindowStart;
    const startBucket = Math.max(rawStart, maxHistoryStart);

    const points: TimeBucketPoint[] = [];
    for (let ts = startBucket; ts <= currentBucket; ts += bucketMs) {
      points.push({
        bucketStart: ts,
        timeLabel: bucketFormatter.format(ts),
        count: bucketCounts.get(ts) ?? 0,
      });
    }
    return points;
  }, [events, nowMs, settings.bucketMinutes]);

  const exportSession = useCallback(
    (format: 'json' | 'csv') => {
      const dateStr = new Date().toISOString().slice(0, 10);
      let blob: Blob;
      let filename: string;

      if (format === 'json') {
        const payload = {
          app: 'NYE Firework Tracker',
          exportedAt: new Date().toISOString(),
          timeZone,
          totalCount: events.length,
          settings,
          events: events.map((e) => ({
            ...e,
            isoTimestamp: new Date(e.timestamp).toISOString(),
            localTime: new Intl.DateTimeFormat(undefined, {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
            }).format(e.timestamp),
          })),
        };
        blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        filename = `nye-fireworks-session-${dateStr}.json`;
      } else {
        const header = 'id,epoch_ms,iso_timestamp,local_time,source,peak_dbfs,lf_share_pct';
        const rows = events.map((e) => {
          const localStr = new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          }).format(e.timestamp);
          return [
            formatCsvField(e.id),
            e.timestamp,
            new Date(e.timestamp).toISOString(),
            formatCsvField(localStr),
            e.source,
            e.peakDb.toFixed(1),
            (e.lfShare * 100).toFixed(1),
          ].join(',');
        });
        blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
        filename = `nye-fireworks-session-${dateStr}.csv`;
      }

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    [events, settings, timeZone]
  );

  return {
    events,
    settings,
    timeZone,
    localClock,
    currentRatePerMin,
    peakMinute,
    chartData,
    addEvent,
    addManualEvent,
    undoLastEvent,
    resetSession,
    updateSettings,
    exportSession,
  };
}
