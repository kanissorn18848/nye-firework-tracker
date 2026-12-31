# NYE Firework Tracker

A local-first web application that listens to your microphone (with optional camera + audio recording), detects firework launches in real time while filtering out indoor human voices, visualizes live audio at 60fps, and plots firework frequency against local wall-clock time.

All audio, video recordings, and session logs stay on your device — no backend or external APIs required.

## Core Features

- **Audio & Optional Video Capture:** Start/Stop microphone monitoring using native Web Audio API (`AudioContext`, `AnalyserNode`), plus an optional toggle for camera preview and `MediaRecorder` `.webm` clip capture and download.
- **Indoor Voice-Resistant Detection Engine:** Triggers only when all conditions pass:
  - Loudness crosses the adjustable relative dBFS threshold.
  - Sudden transient jump of at least `+10 dB` above the rolling 2-second noise floor.
  - Low-frequency energy (`20–250 Hz`) meets the configurable Voice Filter Sensitivity cutoff (with Open Window / Balanced / Closed Window presets).
  - Configurable refractory cooldown (`200–2000 ms`, default `600 ms`) prevents echo/crackle double-counts.
- **5-Second Room Calibration:** Samples normal indoor background noise and talking for 5 seconds, then automatically sets the trigger threshold to `+12 dB` above the recorded peak.
- **Simulate & Manual Controls:** Test visuals and charts before midnight with **Simulate Firework**, or use manual **+1** and **Undo** controls.
- **60fps Night-Mode Visuals:** HTML5 Canvas oscilloscope with gold/crimson launch flash, segmented dBFS meter with peak-hold and synced threshold line, and live stats bar (total, local clock, current rate `/min`, peak minute).
- **Local-Time Frequency Chart & Export:** Recharts bar chart with `1m` / `5m` bucket toggle, `localStorage` persistence, JSON/CSV timestamp export, and two-step reset confirmation.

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
