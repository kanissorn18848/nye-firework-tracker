# NYE Firework Tracker

A local-first web application that listens to your microphone (with optional camera + audio recording), detects firework launches in real time while filtering out indoor human voices, visualizes live audio at 60fps, and plots firework frequency against local wall-clock time.

All audio, video recordings, and session logs stay on your device — no backend or external APIs required.

## Core Features

- **Audio-Only Detection Engine (Tuned for Real NYE Barrages):**
  - Dual cascaded **65 Hz high-pass filters** (`BiquadFilterNode`) strip out indoor 50/60 Hz AC/fan hum before analysis without altering video recordings.
  - **Asymmetric ambient floor** (fast downward release, slow `+0.4 dB/s` upward drift) + **200 ms local onset dip** & **3-frame peak-picking** so continuous midnight barrages don't blind the detector or double-count tails.
  - **Bass-vs-Voice ratio (`70–350 Hz` vs. `600–3500 Hz`)** resists both indoor human speech and high-frequency firework crackles (Open Window / Balanced / Closed Window presets).
  - Configurable refractory cooldown (`150–2000 ms`, default `350 ms`).
- **5-Second Room Calibration:** Samples indoor background noise and talking (after the 65 Hz hum filter) for 5 seconds and automatically sets the trigger threshold to `+12 dB` above the peak.
- **Simulate & Manual Controls:** Test visuals and charts before midnight with **Simulate Firework**, or use manual **+1** and **Undo** controls.
- **60fps Night-Mode Visuals & Diagnostics:** Auto-gain oscilloscope (`1×–12×`) with gold/crimson launch flash, threshold-relative dBFS meter with dashed `+10 dB` effective gate marker, 4-gate diagnostic strip (`Level`, `Onset`, `Voice`, `Ready`), and live stats bar.
- **Optional Camera + Clip Recording:** Preview and record video alongside monitoring (`720p` / `480p Saver`), preferring seekable MP4 when supported by the browser with WebM fallback, live `REC` timer & file size, and local-timezone filenames.
- **Local-Time Frequency Chart & Export:** Recharts `ComposedChart` with clean rounded ticks, toggleable **Peak dB** loudness overlay, `1m` / `5m` buckets, `localStorage` persistence, local-timestamped JSON/CSV export, and two-step reset confirmation.

## Local Development

```bash
npm install
npm run dev
```

To build for production:

```bash
npm run build
npm run preview
```

## Privacy Note

Browsers require a secure context (`https://` or `http://localhost`) for microphone and camera access. Open this app via GitHub Pages (HTTPS) or a local dev server on your own machine — all media processing happens strictly inside your browser tab.
