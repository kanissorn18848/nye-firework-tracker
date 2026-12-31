import { useEffect, useRef, type MutableRefObject } from 'react';
import type { LiveAudioFrame } from '../types';

interface WaveformCanvasProps {
  audioFrameRef: MutableRefObject<LiveAudioFrame>;
  isMonitoring: boolean;
}

const FLASH_DURATION_MS = 600;

export function WaveformCanvas({ audioFrameRef, isMonitoring }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const monitoringRef = useRef(isMonitoring);
  const displayGainRef = useRef(4.0);

  useEffect(() => {
    monitoringRef.current = isMonitoring;
  }, [isMonitoring]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 640;
    let height = container.clientHeight || 150;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(120, Math.floor(rect.width));
      height = Math.max(90, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;

    const render = (nowPerf: number) => {
      const frame = audioFrameRef.current;
      const elapsedFlash = nowPerf - frame.lastFlashAt;
      const flashRatio =
        elapsedFlash >= 0 && elapsedFlash < FLASH_DURATION_MS
          ? 1 - elapsedFlash / FLASH_DURATION_MS
          : 0;
      const flashIntensity = flashRatio * flashRatio;

      // Smooth adaptive auto-gain visual zoom (1x-12x) so indoor -35dB blasts fill the scope
      const samples = frame.waveform;
      const len = samples.length;
      let framePeakAbs = 0;
      for (let i = 0; i < len; i++) {
        const a = Math.abs(samples[i]);
        if (a > framePeakAbs) framePeakAbs = a;
      }

      const targetGain =
        framePeakAbs > 0.0015
          ? Math.max(1, Math.min(12, 0.7 / framePeakAbs))
          : 4.0;
      const currGain = displayGainRef.current;
      const rate = targetGain < currGain ? 0.28 : 0.035;
      const nextGain = currGain + (targetGain - currGain) * rate;
      displayGainRef.current = nextGain;

      // Clear background
      ctx.fillStyle = '#0c1015';
      ctx.fillRect(0, 0, width, height);

      // Gold/crimson wash on firework launch trigger
      if (flashIntensity > 0.005) {
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, `rgba(251, 191, 36, ${flashIntensity * 0.28})`);
        grad.addColorStop(0.5, `rgba(239, 68, 68, ${flashIntensity * 0.30})`);
        grad.addColorStop(1, `rgba(251, 191, 36, ${flashIntensity * 0.24})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      const midY = height / 2;

      // Subtle amplitude guide lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(0, height * 0.25);
      ctx.lineTo(width, height * 0.25);
      ctx.moveTo(0, height * 0.75);
      ctx.lineTo(width, height * 0.75);
      ctx.stroke();
      ctx.setLineDash([]);

      // Zero-crossing center line
      ctx.strokeStyle =
        flashIntensity > 0.05
          ? `rgba(251, 191, 36, ${0.28 + flashIntensity * 0.35})`
          : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();

      // Waveform oscilloscope trace with auto-gain scaling
      const amplitude = height * 0.43;

      ctx.beginPath();
      for (let i = 0; i < len; i++) {
        const x = (i / (len - 1)) * width;
        const scaled = Math.max(-0.98, Math.min(0.98, samples[i] * nextGain));
        const y = midY - scaled * amplitude;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      if (flashIntensity > 0.08) {
        const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
        strokeGrad.addColorStop(0, '#fbbf24');
        strokeGrad.addColorStop(0.5, '#ef4444');
        strokeGrad.addColorStop(1, '#fbbf24');
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = 2.1 + flashIntensity * 1.4;
      } else if (monitoringRef.current) {
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.75;
      } else {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Subtle auto-gain indicator inside bottom-left corner
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(152, 162, 179, 0.78)';
      ctx.fillText(`Auto ${nextGain.toFixed(1)}×`, 10, height - 8);

      // Corner launch-detected flash label
      if (flashIntensity > 0.05) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, flashIntensity * 1.3);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1;
        const label = 'FIREWORK DETECTED';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const textWidth = ctx.measureText(label).width;
        const pillW = textWidth + 16;
        const pillH = 20;
        const px = width - pillW - 10;
        const py = 10;
        ctx.beginPath();
        ctx.roundRect(px, py, pillW, pillH, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, px + 8, py + pillH / 2 + 0.5);
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [audioFrameRef]);

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#12161c] p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cfd6e0]">
            Waveform Analyzer
          </h2>
          <span className="text-[11px] text-[#7b8494]">60fps Auto-Gain Scope</span>
        </div>
        <span className="font-mono-tabular text-[11px] text-[#7b8494]">
          {isMonitoring ? 'Live Mic (65 Hz HPF)' : 'Idle · Ready to Simulate'}
        </span>
      </div>
      <div
        ref={containerRef}
        className="relative h-[120px] sm:h-[136px] w-full overflow-hidden rounded-lg border border-white/[0.07] bg-[#0c1015]"
      >
        <canvas
          id="canvas-waveform"
          ref={canvasRef}
          className="block h-full w-full"
          aria-label="Live audio waveform oscilloscope with auto-gain scaling"
        />
      </div>
    </section>
  );
}
