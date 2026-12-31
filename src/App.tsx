import { useCallback } from 'react';
import { CaptureAndDetectorPanel } from './components/CaptureAndDetectorPanel';
import { DecibelMeterCanvas } from './components/DecibelMeterCanvas';
import { FrequencyChart } from './components/FrequencyChart';
import { HeaderStatsBar } from './components/HeaderStatsBar';
import { WaveformCanvas } from './components/WaveformCanvas';
import { useFireworkEngine } from './hooks/useFireworkEngine';
import { useFireworkSession } from './hooks/useFireworkSession';

export function App() {
  const {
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
  } = useFireworkSession();

  const {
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
  } = useFireworkEngine({
    settings,
    updateSettings,
    onFireworkDetected: addEvent,
  });

  const handleToggleMonitor = useCallback(() => {
    if (isMonitoring) {
      stopMonitoring();
    } else {
      void startMonitoring();
    }
  }, [isMonitoring, startMonitoring, stopMonitoring]);

  const handleRetryAudioOnly = useCallback(() => {
    updateSettings({ cameraEnabled: false });
    clearMediaError();
    void startMonitoring(false);
  }, [clearMediaError, startMonitoring, updateSettings]);

  const handleManualThresholdChange = useCallback(
    (thresholdDb: number) => {
      updateSettings({ thresholdDb });
      clearCalibrationResult();
    },
    [clearCalibrationResult, updateSettings]
  );

  const handleTogglePeakDbOverlay = useCallback(() => {
    updateSettings({ showPeakDbOverlay: !settings.showPeakDbOverlay });
  }, [settings.showPeakDbOverlay, updateSettings]);

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#0b0d10] text-[#ebeef2] lg:overflow-hidden">
      <HeaderStatsBar
        totalCount={events.length}
        localClock={localClock}
        timeZone={timeZone}
        currentRatePerMin={currentRatePerMin}
        peakMinute={peakMinute}
        isMonitoring={isMonitoring}
        isCalibrating={calibration.active}
        isRecordingVideo={isRecordingVideo}
        onManualAdd={addManualEvent}
        onUndo={undoLastEvent}
      />

      <main className="flex-1 min-h-0 w-full px-4 py-3 lg:px-5 lg:py-3.5 overflow-y-auto lg:overflow-hidden">
        <div className="mx-auto grid h-full max-w-[1600px] grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left acoustic visuals + chart */}
          <div className="flex flex-col gap-3 min-h-0 lg:col-span-8">
            <WaveformCanvas audioFrameRef={audioFrameRef} isMonitoring={isMonitoring} />
            <DecibelMeterCanvas
              audioFrameRef={audioFrameRef}
              thresholdDb={settings.thresholdDb}
              minLfShare={settings.minLfShare}
              hudReadout={hudReadout}
            />
            <FrequencyChart
              data={chartData}
              bucketMinutes={settings.bucketMinutes}
              totalCount={events.length}
              showPeakDbOverlay={settings.showPeakDbOverlay}
              onTogglePeakDbOverlay={handleTogglePeakDbOverlay}
              onChangeBucket={(bucketMinutes) => updateSettings({ bucketMinutes })}
              onExport={exportSession}
              onReset={resetSession}
            />
          </div>

          {/* Right capture & detector controls */}
          <div className="flex flex-col min-h-0 lg:col-span-4 lg:overflow-y-auto">
            <CaptureAndDetectorPanel
              settings={settings}
              isMonitoring={isMonitoring}
              isStarting={isStarting}
              isRecordingVideo={isRecordingVideo}
              hasCameraStream={hasCameraStream}
              recordingElapsedMs={recordingElapsedMs}
              recordingLiveBytes={recordingLiveBytes}
              recordedVideoUrl={recordedVideoUrl}
              recordedVideoSize={recordedVideoSize}
              recordedFileExt={recordedFileExt}
              recordedFilename={recordedFilename}
              mediaError={mediaError}
              calibration={calibration}
              videoPreviewRef={videoPreviewRef}
              onToggleMonitor={handleToggleMonitor}
              onRetryAudioOnly={handleRetryAudioOnly}
              onClearError={clearMediaError}
              onUpdateSettings={updateSettings}
              onManualThresholdChange={handleManualThresholdChange}
              onStartCalibration={() => void startCalibration()}
              onCancelCalibration={cancelCalibration}
              onSimulateFirework={simulateFirework}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
