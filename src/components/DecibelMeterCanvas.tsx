import { useEffect, useRef, type MutableRefObject } from 'react';
import type { AudioHudReadout, LiveAudioFrame } from '../types';

interface DecibelMeterCanvasProps {
  audioFrameRef: MutableRefObject<LiveAudioFrame>;
  thresholdDb: number;
  minLfShare: number;
  hudReadout: AudioHudReadout;
}

const DB_MIN = -90;
const DB_MAX = 0;
const SCALE_TICKS = [-90, -72, -54, -36, -24, -12, 0];

function dbToNorm(db: number): number {
  return Math.max(0, Math.min(1, (db - DB_MIN) / (DB_MAX - DB_MIN)));
}

export function DecibelMeterCanvas({
  audioFrameRef,
  thresholdDb,
  minLfShare,
  hudReadout,
}: DecibelMeterCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const thresholdRef = useRef(thresholdDb);

  useEffect(() => {
    thresholdRef.current = thresholdDb;
  }, [thresholdDb]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 640;
    let height = container.clientHeight || 56;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(160, Math.floor(rect.width));
      height = Math.max(48, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;

    const render = () => {
      const frame = audioFrameRef.current;
      const padX = 12;
      const barW = Math.max(40, width - padX * 2);
      const barY = 18;
      const barH = 20;

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#0c1015';
      ctx.fillRect(0, 0, width, height);

      // Recessed track
      ctx.fillStyle = '#181e27';
      ctx.beginPath();
      ctx.roundRect(padX, barY, barW, barH, 5);
      ctx.fill();

      // Draw segmented color zones clipped to currentDb
      const levelNorm = dbToNorm(frame.currentDb);
      const fillW = levelNorm * barW;

      if (fillW > 0.5) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(padX, barY, barW, barH, 5);
        ctx.clip();

        const greenEnd = dbToNorm(-30) * barW;
        const amberEnd = dbToNorm(-12) * barW;

        const gWidth = Math.min(fillW, greenEnd);
        if (gWidth > 0) {
          ctx.fillStyle = '#10b981';
          ctx.fillRect(padX, barY, gWidth, barH);
        }

        if (fillW > greenEnd) {
          const aWidth = Math.min(fillW - greenEnd, amberEnd - greenEnd);
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(padX + greenEnd, barY, aWidth, barH);
        }

        if (fillW > amberEnd) {
          const rWidth = fillW - amberEnd;
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(padX + amberEnd, barY, rWidth, barH);
        }

        // Subtle segmented dividers like hardware LED meters
        ctx.fillStyle = 'rgba(11, 13, 16, 0.55)';
        const segmentStep = 8;
        for (let sx = segmentStep; sx < barW; sx += segmentStep) {
          ctx.fillRect(padX + sx, barY, 1.5, barH);
        }

        ctx.restore();
      }

      // Faint zone background ticks above bar indicating -30 and -12
      const floorX = padX + dbToNorm(frame.noiseFloorDb) * barW;
      if (frame.noiseFloorDb > DB_MIN + 1) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
        ctx.fillRect(floorX - 1, barY + 2, 2, barH - 4);
      }

      // Peak-hold indicator bar
      const peakX = padX + dbToNorm(frame.peakHoldDb) * barW;
      if (frame.peakHoldDb > DB_MIN + 1) {
        const peakColor =
          frame.peakHoldDb >= -12
            ? '#ef4444'
            : frame.peakHoldDb >= -30
              ? '#fbbf24'
              : '#34d399';
        ctx.fillStyle = peakColor;
        ctx.fillRect(peakX - 1.5, barY - 2, 3, barH + 4);
      }

      // Synced Threshold marker line + THR label
      const thrDb = thresholdRef.current;
      const thrX = padX + dbToNorm(thrDb) * barW;
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(thrX, barY - 5);
      ctx.lineTo(thrX, barY + barH + 5);
      ctx.stroke();

      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#fbbf24';
      const thrText = `THR ${thrDb} dB`;
      const thrTextW = ctx.measureText(thrText).width;
      const labelX = Math.max(padX, Math.min(width - padX - thrTextW, thrX - thrTextW / 2));
      ctx.fillText(thrText, labelX, 10.5);

      // dB scale ticks below bar
      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#7b8494';
      for (const tick of SCALE_TICKS) {
        const tx = padX + dbToNorm(tick) * barW;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(tx - 0.5, barY + barH + 2, 1, 4);
        ctx.fillStyle = '#7b8494';
        const txt = tick === 0 ? '0 dB' : `${tick}`;
        const tw = ctx.measureText(txt).width;
        const clampedX =
          tick === DB_MIN
            ? padX
            : tick === DB_MAX
              ? width - padX - tw
              : tx - tw / 2;
        ctx.fillText(txt, clampedX, height - 4);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [audioFrameRef]);

  const lfPct = Math.round(hudReadout.lfShare * 100);
  const cutoffPct = Math.round(minLfShare * 100);
  const lfPasses = hudReadout.lfShare >= minLfShare;

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3 flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
            Decibel Meter &amp; Voice Filter
          </h2>
          <span className="text-[11px] text-[#7b8494]">Relative dBFS</span>
        </div>
        <div className="flex items-center gap-3 font-mono-tabular text-[11px]">
          <span className="text-[#848d9d]">
            Floor:{' '}
            <span className="text-[#cfd6e0]">{hudReadout.noiseFloorDb.toFixed(0)} dB</span>
          </span>
          <span className="text-[#848d9d]">
            Live:{' '}
            <span
              className={
                hudReadout.currentDb >= thresholdDb
                  ? 'text-amber-400 font-semibold'
                  : 'text-[#ebeef2]'
              }
            >
              {hudReadout.currentDb.toFixed(1)} dB
            </span>
          </span>
        </div>
      </div>

      <div
        ref={containerRef}
        className="h-[58px] w-full overflow-hidden rounded-lg border border-white/[0.07] bg-[#0c1015]"
      >
        <canvas
          id="canvas-db-meter"
          ref={canvasRef}
          className="block h-full w-full"
          aria-label="Live decibel meter with threshold marker and peak hold"
        />
      </div>

      {/* Low-Frequency Energy Share (20-250 Hz) vs Voice Filter Cutoff */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-[#98a2b3]">
            Low-Freq Bass Share <span className="text-[#667085]">(20–250 Hz vs. voices)</span>
          </span>
          <span className="font-mono-tabular">
            <span className={lfPasses ? 'text-emerald-400 font-medium' : 'text-[#cfd6e0]'}>
              {lfPct}%
            </span>
            <span className="text-[#667085]"> / min {cutoffPct}%</span>
          </span>
        </div>
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#181e27] border border-white/[0.06]">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${Math.min(100, Math.max(0, lfPct))}%`,
              backgroundColor: lfPasses ? '#10b981' : '#f59e0b',
            }}
          />
          {/* Voice Filter Cutoff Marker */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-amber-300"
            style={{ left: `${Math.min(99, Math.max(1, cutoffPct))}%` }}
            title={`Voice filter cutoff: ${cutoffPct}%`}
          />
        </div>
      </div>
    </section>
  );
}
