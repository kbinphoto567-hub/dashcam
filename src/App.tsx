import {
  Camera,
  Code2,
  FolderOpen,
  Lock,
  Mic,
  MicOff,
  Moon,
  RefreshCw,
  Settings,
  ShieldAlert,
  Square,
  Sun,
  Video,
  VideoOff,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {ApkProjectView} from './components/ApkProjectView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SettingsView} from './components/SettingsView';
import {SpeedometerPanel} from './components/SpeedometerPanel';
import {VaultView} from './components/VaultView';
import {
  captureVideoFrameBlob,
  captureVideoThumbnail,
  pickFrontAndRearDevices,
  pickSupportedVideoMimeType,
} from './lib/cameraHelpers';
import {playChime} from './lib/chimes';
import {NoGpsMotionEngine} from './lib/motionSensors';
import {
  DEFAULT_SETTINGS,
  formatClockTime,
  formatDuration,
  formatFileTimestamp,
  formatSpeed,
  getImpactThresholdG,
  getResolutionDimensions,
  loadSettings,
  saveSettings,
} from './lib/settings';
import {
  clearUnlockedRecords,
  deleteRecord,
  enforceLoopQuota,
  getStorageSummary,
  listRecords,
  putRecord,
  setPairLocked,
  toggleRecordLock,
  triggerFileDownload,
} from './lib/vaultDb';
import type {
  AppTab,
  CameraRole,
  DashcamSettings,
  MotionTelemetry,
  StorageSummary,
  VaultRecord,
  ViewLayout,
} from './types/dashcam';

const EMPTY_TELEMETRY: MotionTelemetry = {
  speedKmh: 0,
  gForce: 1.0,
  ax: 0,
  ay: 0,
  az: 0,
  peakG: 1.0,
  sensorActive: false,
  permissionState: 'prompt',
  simulating: false,
};

const EMPTY_STORAGE: StorageSummary = {
  usedByVaultBytes: 0,
  lockedBytes: 0,
  unlockedBytes: 0,
  clipCount: 0,
  photoCount: 0,
  lockedCount: 0,
  browserQuotaBytes: null,
  browserUsageBytes: null,
};

interface ActiveRecorderSlot {
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  width: number;
  height: number;
  ext: string;
  mimeType: string;
  thumb?: string;
}

export default function App() {
  const [tab, setTab] = useState<AppTab>('cockpit');
  const [settings, setSettings] = useState<DashcamSettings>(() => loadSettings());
  const [layout, setLayout] = useState<ViewLayout>('split');
  const [nightDim, setNightDim] = useState(false);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [rearActive, setRearActive] = useState(false);
  const [frontActive, setFrontActive] = useState(false);
  const [rearError, setRearError] = useState<string | null>(null);
  const [frontError, setFrontError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [segmentElapsed, setSegmentElapsed] = useState(0);
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const [activePairLocked, setActivePairLocked] = useState(false);
  const [segmentsSaved, setSegmentsSaved] = useState(0);

  const [telemetry, setTelemetry] = useState<MotionTelemetry>(EMPTY_TELEMETRY);
  const [records, setRecords] = useState<VaultRecord[]>([]);
  const [storage, setStorage] = useState<StorageSummary>(EMPTY_STORAGE);
  const [toast, setToast] = useState<{message: string; tone: 'neutral' | 'amber' | 'red'} | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [shutterFlash, setShutterFlash] = useState(false);

  const rearVideoRef = useRef<HTMLVideoElement | null>(null);
  const frontVideoRef = useRef<HTMLVideoElement | null>(null);
  const rearStreamRef = useRef<MediaStream | null>(null);
  const frontStreamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);

  const rearSlotRef = useRef<ActiveRecorderSlot | null>(null);
  const frontSlotRef = useRef<ActiveRecorderSlot | null>(null);
  const activePairIdRef = useRef<string | null>(null);
  const lastCompletedPairIdRef = useRef<string | null>(null);
  const activePairLockedRef = useRef(false);
  const activePeakSpeedRef = useRef(0);
  const activeMaxGRef = useRef(1.0);
  const isRecordingRef = useRef(false);
  const settingsRef = useRef(settings);
  const telemetryRef = useRef(telemetry);
  const segmentTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const segmentStartedAtRef = useRef(0);
  const sessionStartedAtRef = useRef(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const motionEngineRef = useRef<NoGpsMotionEngine | null>(null);

  settingsRef.current = settings;
  telemetryRef.current = telemetry;
  isRecordingRef.current = isRecording;

  const showToast = useCallback((message: string, tone: 'neutral' | 'amber' | 'red' = 'neutral') => {
    setToast({message, tone});
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshVault = useCallback(async () => {
    try {
      const list = await listRecords();
      setRecords(list);
      const summary = await getStorageSummary(list);
      setStorage(summary);
    } catch {
      // IndexedDB unavailable
    }
  }, []);

  // Load vault on mount + live clock
  useEffect(() => {
    void refreshVault();
    const id = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [refreshVault]);

  // Persist settings
  const updateSettings = useCallback((partial: Partial<DashcamSettings>) => {
    setSettings((prev) => {
      const next = {...prev, ...partial};
      saveSettings(next);
      return next;
    });
  }, []);

  const lockActiveOrRecentPair = useCallback(
    async (reason: string) => {
      playChime('lock', settingsRef.current.soundChimes);
      if (isRecordingRef.current && activePairIdRef.current) {
        activePairLockedRef.current = true;
        setActivePairLocked(true);
        showToast(`${reason} — Active clips locked`, 'amber');
      } else if (lastCompletedPairIdRef.current) {
        const updated = await setPairLocked(lastCompletedPairIdRef.current, true);
        if (updated > 0) {
          await refreshVault();
          showToast(`${reason} — Last clip pair locked`, 'amber');
        } else {
          showToast(`${reason} — No active clip to lock`, 'amber');
        }
      } else {
        showToast(`${reason} — Start recording to lock clips`, 'amber');
      }
    },
    [refreshVault, showToast],
  );

  // Initialize zero-GPS accelerometer motion engine
  useEffect(() => {
    const engine = new NoGpsMotionEngine({
      forwardAxis: settingsRef.current.forwardAxis,
      motionScale: settingsRef.current.motionScale,
      impactThresholdG: getImpactThresholdG(settingsRef.current.impactSensitivity),
      onUpdate: (snap) => {
        setTelemetry(snap);
        if (isRecordingRef.current) {
          if (snap.speedKmh > activePeakSpeedRef.current) activePeakSpeedRef.current = snap.speedKmh;
          if (snap.gForce > activeMaxGRef.current) activeMaxGRef.current = snap.gForce;
        }
      },
      onImpact: (peakG) => {
        void lockActiveOrRecentPair(`Impact ${peakG.toFixed(1)}G detected`);
      },
    });
    motionEngineRef.current = engine;
    setTelemetry((prev) => ({...prev, permissionState: engine.getPermissionState()}));

    return () => {
      engine.stop();
      motionEngineRef.current = null;
    };
  }, [lockActiveOrRecentPair]);

  // Sync motion engine options when settings change
  useEffect(() => {
    motionEngineRef.current?.updateOptions({
      forwardAxis: settings.forwardAxis,
      motionScale: settings.motionScale,
      impactThresholdG: getImpactThresholdG(settings.impactSensitivity),
    });
  }, [settings.forwardAxis, settings.motionScale, settings.impactSensitivity]);

  // Screen Wake Lock while cockpit is active/recording
  useEffect(() => {
    let cancelled = false;
    const syncWakeLock = async () => {
      const nav = navigator as Navigator & {
        wakeLock?: {request: (type: 'screen') => Promise<WakeLockSentinel>};
      };
      if (!nav.wakeLock) return;
      if (settings.keepScreenAwake && isRecording) {
        try {
          if (!wakeLockRef.current && !cancelled) {
            wakeLockRef.current = await nav.wakeLock.request('screen');
          }
        } catch {
          // Wake lock denied or unsupported
        }
      } else if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // Already released
        }
        wakeLockRef.current = null;
      }
    };
    void syncWakeLock();
    return () => {
      cancelled = true;
    };
  }, [settings.keepScreenAwake, isRecording]);

  const stopStreams = useCallback(() => {
    [rearStreamRef.current, frontStreamRef.current, audioStreamRef.current].forEach((s) => {
      if (s) s.getTracks().forEach((t) => t.stop());
    });
    rearStreamRef.current = null;
    frontStreamRef.current = null;
    audioStreamRef.current = null;
    if (rearVideoRef.current) rearVideoRef.current.srcObject = null;
    if (frontVideoRef.current) frontVideoRef.current.srcObject = null;
    setRearActive(false);
    setFrontActive(false);
  }, []);

  const attachStreamsToVideos = useCallback(() => {
    if (rearVideoRef.current && rearStreamRef.current && rearVideoRef.current.srcObject !== rearStreamRef.current) {
      rearVideoRef.current.srcObject = rearStreamRef.current;
      void rearVideoRef.current.play().catch(() => undefined);
    }
    if (frontVideoRef.current && frontStreamRef.current && frontVideoRef.current.srcObject !== frontStreamRef.current) {
      frontVideoRef.current.srcObject = frontStreamRef.current;
      void frontVideoRef.current.play().catch(() => undefined);
    }
  }, []);

  // Re-attach video streams when switching back to cockpit tab or changing layout
  useEffect(() => {
    if (tab === 'cockpit') {
      attachStreamsToVideos();
    }
  }, [tab, layout, attachStreamsToVideos]);

  const startDualCameras = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setRearError('Camera API unavailable in this browser.');
      setFrontError('Camera API unavailable in this browser.');
      showToast('Camera API unavailable on this device', 'red');
      return;
    }

    setCameraStarting(true);
    setRearError(null);
    setFrontError(null);
    stopStreams();

    const {width, height} = getResolutionDimensions(settingsRef.current.resolution);
    const fps = settingsRef.current.fps;

    let enumerated: MediaDeviceInfo[] = [];
    try {
      enumerated = await navigator.mediaDevices.enumerateDevices();
      setDevices(enumerated);
    } catch {
      // Ignore enumeration errors before permission
    }

    const picked = pickFrontAndRearDevices(enumerated);
    const rearId = settingsRef.current.rearDeviceId || picked.rearId;
    const frontId = settingsRef.current.frontDeviceId || picked.frontId;

    // 1. Open Rear / Road Camera
    try {
      const rearConstraints: MediaStreamConstraints = {
        video: rearId
          ? {deviceId: {exact: rearId}, width: {ideal: width}, height: {ideal: height}, frameRate: {ideal: fps}}
          : {facingMode: {ideal: 'environment'}, width: {ideal: width}, height: {ideal: height}, frameRate: {ideal: fps}},
        audio: false,
      };
      const rearStream = await navigator.mediaDevices.getUserMedia(rearConstraints);
      rearStreamRef.current = rearStream;
      setRearActive(true);
      if (rearVideoRef.current) {
        rearVideoRef.current.srcObject = rearStream;
        void rearVideoRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      setRearError(err instanceof Error ? err.message : 'Unable to open rear camera');
    }

    // Re-enumerate after permission so labels appear for front camera selection
    try {
      const afterPerm = await navigator.mediaDevices.enumerateDevices();
      setDevices(afterPerm);
      const repicked = pickFrontAndRearDevices(afterPerm);
      const activeRearTrackId = rearStreamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
      const targetFrontId =
        settingsRef.current.frontDeviceId ||
        (repicked.frontId && repicked.frontId !== activeRearTrackId ? repicked.frontId : '') ||
        afterPerm.find((d) => d.kind === 'videoinput' && d.deviceId !== activeRearTrackId)?.deviceId ||
        frontId;

      if (targetFrontId && targetFrontId !== activeRearTrackId) {
        try {
          const frontStream = await navigator.mediaDevices.getUserMedia({
            video: {
              deviceId: {exact: targetFrontId},
              width: {ideal: width},
              height: {ideal: height},
              frameRate: {ideal: fps},
            },
            audio: false,
          });
          frontStreamRef.current = frontStream;
          setFrontActive(true);
          if (frontVideoRef.current) {
            frontVideoRef.current.srcObject = frontStream;
            void frontVideoRef.current.play().catch(() => undefined);
          }
        } catch {
          setFrontError('Browser or phone hardware blocked simultaneous second camera. Use Android APK (CameraX ConcurrentCamera) for guaranteed dual lenses.');
        }
      } else {
        try {
          const frontStream = await navigator.mediaDevices.getUserMedia({
            video: {facingMode: {ideal: 'user'}, width: {ideal: width}, height: {ideal: height}},
            audio: false,
          });
          const fTrackId = frontStream.getVideoTracks()[0]?.getSettings().deviceId;
          if (activeRearTrackId && fTrackId === activeRearTrackId) {
            frontStream.getTracks().forEach((t) => t.stop());
            setFrontError('Only one camera sensor detected on this device.');
          } else {
            frontStreamRef.current = frontStream;
            setFrontActive(true);
            if (frontVideoRef.current) {
              frontVideoRef.current.srcObject = frontStream;
              void frontVideoRef.current.play().catch(() => undefined);
            }
          }
        } catch {
          setFrontError('Second camera unavailable simultaneously in this browser.');
        }
      }
    } catch {
      setFrontError('Unable to probe second camera.');
    }

    // 3. Optional Audio Mic Track
    if (settingsRef.current.recordAudio) {
      try {
        audioStreamRef.current = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
      } catch {
        // Silent video fallback if mic permission denied
      }
    }

    setCameraStarting(false);
    const activeCount = (rearStreamRef.current ? 1 : 0) + (frontStreamRef.current ? 1 : 0);
    if (activeCount === 2) showToast('Dual cameras active (Front + Rear ready)');
    else if (activeCount === 1) showToast('1 camera active — ready to record', 'amber');
    else showToast('No camera access granted', 'red');
  }, [showToast, stopStreams]);

  const finalizeRecorderSlot = useCallback(
    async (
      role: CameraRole,
      slot: ActiveRecorderSlot,
      pairId: string,
      locked: boolean,
      peakSpeedKmh: number,
      maxG: number,
    ) => {
      if (slot.chunks.length === 0) return;
      const blob = new Blob(slot.chunks, {type: slot.mimeType || 'video/webm'});
      if (blob.size < 1024) return;
      const durationSec = Math.max(1, (Date.now() - slot.startedAt) / 1000);
      const prefix = role === 'front' ? 'FRONT' : 'REAR';
      const filename = `${prefix}_${formatFileTimestamp(slot.startedAt)}.${slot.ext}`;
      const record: VaultRecord = {
        id: `${pairId}_${role}`,
        pairId,
        camera: role,
        kind: 'video',
        filename,
        mimeType: blob.type || 'video/webm',
        createdAt: slot.startedAt,
        durationSec,
        sizeBytes: blob.size,
        width: slot.width,
        height: slot.height,
        locked,
        maxG,
        peakSpeedKmh,
        blob,
        thumbDataUrl: slot.thumb,
      };
      await putRecord(record);
      await enforceLoopQuota(settingsRef.current.maxStorageMB);
      if (settingsRef.current.autoDownloadSegments) {
        triggerFileDownload(blob, filename);
      }
    },
    [],
  );

  const createRecorderForRole = useCallback(
    (
      role: CameraRole,
      stream: MediaStream,
      videoEl: HTMLVideoElement | null,
      pairId: string,
      startedAt: number,
    ): ActiveRecorderSlot | null => {
      if (typeof MediaRecorder === 'undefined') return null;
      const {mimeType, ext} = pickSupportedVideoMimeType();
      const tracks: MediaStreamTrack[] = [...stream.getVideoTracks()];
      if (settingsRef.current.recordAudio && audioStreamRef.current) {
        audioStreamRef.current.getAudioTracks().forEach((t) => tracks.push(t.clone()));
      }
      const combined = new MediaStream(tracks);
      const options: MediaRecorderOptions = mimeType
        ? {mimeType, videoBitsPerSecond: settingsRef.current.resolution === '1080p' ? 5_500_000 : settingsRef.current.resolution === '720p' ? 3_000_000 : 1_500_000}
        : {};
      const recorder = new MediaRecorder(combined, options);
      const slot: ActiveRecorderSlot = {
        recorder,
        chunks: [],
        startedAt,
        width: videoEl?.videoWidth || 1280,
        height: videoEl?.videoHeight || 720,
        ext,
        mimeType: recorder.mimeType || mimeType || 'video/webm',
        thumb: captureVideoThumbnail(videoEl, role === 'front' && settingsRef.current.mirrorFront),
      };

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          slot.chunks.push(e.data);
        }
      };

      recorder.onstop = () => {
        // Stop cloned audio tracks so mic closes cleanly
        combined.getAudioTracks().forEach((t) => t.stop());
        const lockedSnapshot = activePairLockedRef.current;
        const speedSnapshot = activePeakSpeedRef.current;
        const maxGSnapshot = activeMaxGRef.current;
        void finalizeRecorderSlot(role, slot, pairId, lockedSnapshot, speedSnapshot, maxGSnapshot).then(() => {
          void refreshVault();
        });
      };

      recorder.start(1000);
      return slot;
    },
    [finalizeRecorderSlot, refreshVault],
  );

  const startSegmentPair = useCallback(() => {
    const rear = rearStreamRef.current;
    const front = frontStreamRef.current;
    if (!rear && !front) return false;

    const now = Date.now();
    const pairId = `pair_${now}`;
    activePairIdRef.current = pairId;
    activePairLockedRef.current = false;
    setActivePairLocked(false);
    activePeakSpeedRef.current = telemetryRef.current.speedKmh;
    activeMaxGRef.current = telemetryRef.current.gForce;
    segmentStartedAtRef.current = now;
    setSegmentElapsed(0);

    rearSlotRef.current = rear
      ? createRecorderForRole('rear', rear, rearVideoRef.current, pairId, now)
      : null;
    frontSlotRef.current = front
      ? createRecorderForRole('front', front, frontVideoRef.current, pairId, now)
      : null;
    return Boolean(rearSlotRef.current || frontSlotRef.current);
  }, [createRecorderForRole]);

  const stopSegmentPair = useCallback(() => {
    const finishedId = activePairIdRef.current;
    if (finishedId) lastCompletedPairIdRef.current = finishedId;

    if (rearSlotRef.current && rearSlotRef.current.recorder.state !== 'inactive') {
      rearSlotRef.current.recorder.stop();
    }
    if (frontSlotRef.current && frontSlotRef.current.recorder.state !== 'inactive') {
      frontSlotRef.current.recorder.stop();
    }
    rearSlotRef.current = null;
    frontSlotRef.current = null;
  }, []);

  const stopRecording = useCallback(() => {
    if (segmentTimerRef.current) {
      window.clearInterval(segmentTimerRef.current);
      segmentTimerRef.current = null;
    }
    if (elapsedTimerRef.current) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    stopSegmentPair();
    setIsRecording(false);
    setNightDim(false);
    playChime('stop', settingsRef.current.soundChimes);
    showToast('Saved separate recording file(s) to Vault');
  }, [showToast, stopSegmentPair]);

  const startRecording = useCallback(async () => {
    if (!rearStreamRef.current && !frontStreamRef.current) {
      await startDualCameras();
      if (!rearStreamRef.current && !frontStreamRef.current) return;
    }

    const ok = startSegmentPair();
    if (!ok) {
      showToast('Recording is not supported in this browser.', 'red');
      return;
    }

    // Attempt to start accelerometer automatically on user gesture
    void motionEngineRef.current?.start();

    sessionStartedAtRef.current = Date.now();
    setSessionElapsed(0);
    setSegmentsSaved(0);
    setIsRecording(true);
    playChime('start', settingsRef.current.soundChimes);
    const activeLabel =
      rearStreamRef.current && frontStreamRef.current ? 'Front + Rear separate files' : 'Single active camera';
    showToast(`Loop recording started · ${activeLabel}`);

    const loopMs = settingsRef.current.loopMinutes * 60 * 1000;
    segmentTimerRef.current = window.setInterval(() => {
      stopSegmentPair();
      setSegmentsSaved((c) => c + 1);
      playChime('loop', settingsRef.current.soundChimes);
      window.setTimeout(() => {
        if (isRecordingRef.current) {
          startSegmentPair();
          showToast(`Loop segment rotated (${settingsRef.current.loopMinutes}m)`);
        }
      }, 150);
    }, loopMs);

    elapsedTimerRef.current = window.setInterval(() => {
      const now = Date.now();
      setSegmentElapsed((now - segmentStartedAtRef.current) / 1000);
      setSessionElapsed((now - sessionStartedAtRef.current) / 1000);
    }, 500);
  }, [showToast, startDualCameras, startSegmentPair, stopSegmentPair]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (segmentTimerRef.current) window.clearInterval(segmentTimerRef.current);
      if (elapsedTimerRef.current) window.clearInterval(elapsedTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      stopSegmentPair();
      stopStreams();
    };
  }, [stopSegmentPair, stopStreams]);

  const snapDualFullHdPhoto = useCallback(async () => {
    if (!rearVideoRef.current?.videoWidth && !frontVideoRef.current?.videoWidth) {
      showToast('Connect camera first to capture Full HD photos', 'amber');
      return;
    }

    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 180);
    playChime('shutter', settingsRef.current.soundChimes);

    const ts = Date.now();
    const pairId = `photo_${ts}`;
    const savedNames: string[] = [];

    const roles: Array<{role: CameraRole; video: HTMLVideoElement | null; active: boolean}> = [
      {role: 'rear', video: rearVideoRef.current, active: rearActive},
      {role: 'front', video: frontVideoRef.current, active: frontActive},
    ];

    for (const item of roles) {
      if (!item.active || !item.video || !item.video.videoWidth) continue;
      try {
        const res = await captureVideoFrameBlob(item.video, {
          camera: item.role,
          mirror: item.role === 'front' && settingsRef.current.mirrorFront,
          burnWatermark: settingsRef.current.burnWatermark,
          speedKmh: telemetryRef.current.speedKmh,
          speedUnit: settingsRef.current.speedUnit,
          gForce: telemetryRef.current.gForce,
          timestamp: ts,
          maxWidth: 1920,
          quality: 0.93,
        });
        const prefix = item.role === 'front' ? 'FRONT' : 'REAR';
        const filename = `${prefix}_PHOTO_${formatFileTimestamp(ts)}.jpg`;
        await putRecord({
          id: `${pairId}_${item.role}`,
          pairId,
          camera: item.role,
          kind: 'photo',
          filename,
          mimeType: 'image/jpeg',
          createdAt: ts,
          durationSec: 0,
          sizeBytes: res.blob.size,
          width: res.width,
          height: res.height,
          locked: false,
          maxG: telemetryRef.current.gForce,
          peakSpeedKmh: telemetryRef.current.speedKmh,
          blob: res.blob,
          thumbDataUrl: res.thumbDataUrl,
        });
        if (settingsRef.current.autoDownloadPhotos) {
          triggerFileDownload(res.blob, filename);
        }
        savedNames.push(`${prefix} ${res.width}×${res.height}`);
      } catch {
        // Skip failed stream
      }
    }

    await refreshVault();
    if (savedNames.length > 0) {
      showToast(`Saved ${savedNames.join(' & ')} photo`);
    }
  }, [frontActive, rearActive, refreshVault, showToast]);

  const handleToggleLockRecord = useCallback(
    async (id: string, nextLocked: boolean) => {
      await toggleRecordLock(id, nextLocked);
      await refreshVault();
    },
    [refreshVault],
  );

  const handleDeleteRecord = useCallback(
    async (id: string) => {
      await deleteRecord(id);
      await refreshVault();
    },
    [refreshVault],
  );

  const handleClearUnlocked = useCallback(async () => {
    const removed = await clearUnlockedRecords();
    await refreshVault();
    showToast(`Cleared ${removed} unlocked file(s)`);
  }, [refreshVault, showToast]);

  const speedDisplay = formatSpeed(telemetry.speedKmh, settings.speedUnit);
  const unitLabel = settings.speedUnit === 'mph' ? 'MPH' : 'KM/H';
  const cameraFilterClass = settings.nightBoost ? 'brightness-125 contrast-125 saturate-90' : '';

  return (
    <div className="min-h-screen bg-[#07080a] text-[#f4f5f7]">
      {/* Top Bar Contract: 3 zones — Wordmark | 4 Nav Links | 1 Primary Action */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#07080a]/90 pt-safe backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setTab('cockpit')}
            className="font-display text-xl font-bold tracking-tight text-[#f4f5f7] whitespace-nowrap shrink-0"
          >
            Blackbox Dual
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#9aa1ae]" aria-label="Primary navigation">
            {(
              [
                {id: 'cockpit', label: 'Cockpit'},
                {id: 'vault', label: 'Recordings'},
                {id: 'settings', label: 'Settings'},
                {id: 'apk', label: 'Android APK'},
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id ? 'text-[#f4f5f7]' : 'hover:text-[#f4f5f7]'
                }`}
              >
                {item.label}
                {tab === item.id && (
                  <span className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-amber-500" />
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            {tab !== 'cockpit' && (
              <button
                type="button"
                onClick={() => (isRecording ? stopRecording() : void startRecording())}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isRecording
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-white/[0.08] text-[#f4f5f7] hover:bg-white/[0.14]'
                }`}
              >
                {isRecording ? <Square className="h-3 w-3" /> : <Video className="h-3.5 w-3.5" />}
                {isRecording ? `REC ${formatDuration(sessionElapsed)}` : 'Record'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-4 sm:px-6 sm:py-5">
        {tab === 'cockpit' && (
          <div className="space-y-4 pb-20 lg:pb-6">
            {/* Compact Live Telemetry Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9aa1ae] tabular-nums">
                <span className={isRecording ? 'font-semibold text-red-400' : 'text-[#c6cbd5]'}>
                  {isRecording ? `Recording ${formatDuration(sessionElapsed)}` : 'Standby'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Offline · No GPS</span>
                <span aria-hidden="true">·</span>
                <span>
                  Loop {settings.loopMinutes}m ({formatDuration(segmentElapsed)})
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatClockTime(clock)}</span>
                {activePairLocked && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-amber-400">Pair locked</span>
                  </>
                )}
                {segmentsSaved > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{segmentsSaved} loop cuts saved</span>
                  </>
                )}
              </div>

              {/* Layout Switcher */}
              <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0f1115] p-1">
                {(
                  [
                    {id: 'split', label: 'Split'},
                    {id: 'rear-pip', label: 'Rear+PiP'},
                    {id: 'front-pip', label: 'Front+PiP'},
                    {id: 'rear', label: 'Rear'},
                    {id: 'front', label: 'Front'},
                  ] as {id: ViewLayout; label: string}[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setLayout(mode.id)}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      layout === mode.id
                        ? 'bg-white text-[#07080a]'
                        : 'text-[#9aa1ae] hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dual-Camera Stage + Speedometer Rail */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_350px] items-stretch">
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0c10]">
                {shutterFlash && (
                  <div className="pointer-events-none absolute inset-0 z-20 bg-white/75 transition-opacity" />
                )}

                <div
                  className={`relative min-h-[260px] sm:min-h-[360px] lg:h-[500px] w-full ${
                    layout === 'split'
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-px bg-white/[0.08]'
                      : 'block'
                  }`}
                >
                  {/* Rear Camera Pane */}
                  <div
                    className={`relative overflow-hidden bg-[#0b0d12] ${
                      layout === 'front'
                        ? 'hidden'
                        : layout === 'front-pip'
                          ? 'absolute right-3 top-3 z-10 h-28 w-44 rounded-xl border border-white/25 shadow-2xl sm:h-36 sm:w-56'
                          : 'h-full min-h-[220px] w-full'
                    }`}
                  >
                    <video
                      ref={rearVideoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`h-full w-full object-cover ${cameraFilterClass} ${rearActive ? 'opacity-100' : 'opacity-0'}`}
                    />
                    {!rearActive && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                        <VideoOff className="h-7 w-7 text-[#5b6270]" aria-hidden="true" />
                        <p className="mt-2 font-display text-lg font-medium text-[#d4d9e2]">
                          Rear Camera (Road)
                        </p>
                        <p className="mt-1 max-w-xs text-xs text-[#8b93a2]">
                          {rearError ?? 'Tap Connect Cameras to activate simultaneous recording'}
                        </p>
                      </div>
                    )}
                    {/* Measured contrast scrim label */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 py-2">
                      <span className="font-mono text-[11px] font-semibold tracking-wider text-white">
                        REAR {isRecording && rearActive ? '· REC' : ''}
                      </span>
                      <span className="font-mono text-[11px] text-white/75 tabular-nums">
                        {settings.resolution}
                      </span>
                    </div>
                  </div>

                  {/* Front Camera Pane */}
                  <div
                    className={`relative overflow-hidden bg-[#0b0d12] ${
                      layout === 'rear'
                        ? 'hidden'
                        : layout === 'rear-pip'
                          ? 'absolute right-3 top-3 z-10 h-28 w-44 rounded-xl border border-white/25 shadow-2xl sm:h-36 sm:w-56'
                          : 'h-full min-h-[220px] w-full'
                    }`}
                  >
                    <video
                      ref={frontVideoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`h-full w-full object-cover ${cameraFilterClass} ${settings.mirrorFront ? '-scale-x-100' : ''} ${frontActive ? 'opacity-100' : 'opacity-0'}`}
                    />
                    {!frontActive && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                        <VideoOff className="h-7 w-7 text-[#5b6270]" aria-hidden="true" />
                        <p className="mt-2 font-display text-lg font-medium text-[#d4d9e2]">
                          Front Camera (Cabin)
                        </p>
                        <p className="mt-1 max-w-xs text-xs text-[#8b93a2]">
                          {frontError ?? 'Saves into a separate FRONT_*.webm file at the same time'}
                        </p>
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 py-2">
                      <span className="font-mono text-[11px] font-semibold tracking-wider text-white">
                        FRONT {isRecording && frontActive ? '· REC' : ''}
                      </span>
                      <span className="font-mono text-[11px] text-white/75 tabular-nums">
                        {settings.resolution}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Live recording frame accent */}
                {isRecording && (
                  <div className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-inset ring-red-500/75" />
                )}

                {/* Quick Connect CTA overlay when neither camera is active */}
                {!rearActive && !frontActive && (
                  <div className="absolute inset-x-0 bottom-6 z-10 flex justify-center px-4">
                    <button
                      type="button"
                      disabled={cameraStarting}
                      onClick={() => void startDualCameras()}
                      className="inline-flex h-12 items-center gap-2 rounded-xl bg-amber-500 px-6 text-sm font-semibold text-[#07080a] shadow-lg transition-colors hover:bg-amber-400 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-4 w-4 ${cameraStarting ? 'animate-spin' : ''}`} />
                      {cameraStarting ? 'Opening Cameras...' : 'Connect Dual Cameras'}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Rail: No-GPS Speedometer & G-Force Meter */}
              <SpeedometerPanel
                telemetry={telemetry}
                speedUnit={settings.speedUnit}
                impactSensitivity={settings.impactSensitivity}
                onToggleUnit={() =>
                  updateSettings({speedUnit: settings.speedUnit === 'mph' ? 'kmh' : 'mph'})
                }
                onEnableSensors={() => void motionEngineRef.current?.start()}
                onCalibrate={() => {
                  motionEngineRef.current?.calibrateZero({
                    ax: telemetry.ax,
                    ay: telemetry.ay,
                    az: telemetry.az,
                  });
                  showToast('Speedometer zeroed (No GPS)');
                }}
                onToggleSimulate={() =>
                  motionEngineRef.current?.toggleSimulation(!telemetry.simulating)
                }
                onTriggerTestImpact={() => motionEngineRef.current?.triggerTestImpact()}
              />
            </div>

            {/* Primary Hardware Control Bar */}
            <section
              aria-label="Dashcam primary controls"
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_0.85fr_0.85fr_0.85fr]"
            >
              <button
                type="button"
                onClick={() => (isRecording ? stopRecording() : void startRecording())}
                className={`col-span-2 flex h-14 items-center justify-center gap-2.5 rounded-xl text-sm font-semibold transition-colors active:scale-[0.98] sm:col-span-1 ${
                  isRecording
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-red-500 text-white hover:bg-red-400'
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    Stop REC · {formatDuration(sessionElapsed)}
                  </>
                ) : (
                  <>
                    <Video className="h-4 w-4" aria-hidden="true" />
                    Start Dual REC
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void snapDualFullHdPhoto()}
                className="flex h-14 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#12151c] text-sm font-medium text-[#f4f5f7] transition-colors hover:bg-[#1a1f29] active:scale-[0.98]"
              >
                <Camera className="h-4 w-4 text-amber-400" aria-hidden="true" />
                Photo HD
              </button>

              <button
                type="button"
                onClick={() => void lockActiveOrRecentPair('Manual SOS lock')}
                className={`flex h-14 items-center justify-center gap-2 rounded-xl border text-sm font-medium transition-colors active:scale-[0.98] ${
                  activePairLocked
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                    : 'border-white/10 bg-[#12151c] text-[#f4f5f7] hover:bg-[#1a1f29]'
                }`}
              >
                {activePairLocked ? (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                )}
                {activePairLocked ? 'Clip Locked' : 'Lock Clip'}
              </button>

              <button
                type="button"
                onClick={() => updateSettings({recordAudio: !settings.recordAudio})}
                className="flex h-14 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#12151c] text-xs font-medium text-[#c6cbd5] transition-colors hover:bg-[#1a1f29] hover:text-white"
              >
                {settings.recordAudio ? (
                  <>
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    Mic On
                  </>
                ) : (
                  <>
                    <MicOff className="h-4 w-4 text-red-400" aria-hidden="true" />
                    Muted
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setNightDim(true)}
                className="flex h-14 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#12151c] text-xs font-medium text-[#c6cbd5] transition-colors hover:bg-[#1a1f29] hover:text-white"
              >
                <Moon className="h-4 w-4" aria-hidden="true" />
                Dim Screen
              </button>

              <button
                type="button"
                onClick={() => void startDualCameras()}
                className="flex h-14 items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#12151c] text-xs font-medium text-[#c6cbd5] transition-colors hover:bg-[#1a1f29] hover:text-white"
              >
                <RefreshCw className={`h-4 w-4 ${cameraStarting ? 'animate-spin' : ''}`} aria-hidden="true" />
                {rearActive || frontActive ? 'Re-Sync' : 'Connect'}
              </button>
            </section>
          </div>
        )}

        {tab === 'vault' && (
          <VaultView
            records={records}
            storage={storage}
            maxStorageMB={settings.maxStorageMB}
            speedUnit={settings.speedUnit}
            onToggleLock={handleToggleLockRecord}
            onDelete={handleDeleteRecord}
            onClearUnlocked={handleClearUnlocked}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            devices={devices}
            onChange={updateSettings}
            onResetDefaults={() => {
              saveSettings(DEFAULT_SETTINGS);
              setSettings({...DEFAULT_SETTINGS});
              showToast('Settings reset to defaults');
            }}
          />
        )}

        {tab === 'apk' && <ApkProjectView />}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation (compact height <= 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-white/[0.08] bg-[#07080a]/95 pb-safe backdrop-blur-md md:hidden"
      >
        {(
          [
            {id: 'cockpit', label: 'Cockpit', icon: Video},
            {id: 'vault', label: 'Clips', icon: FolderOpen},
            {id: 'settings', label: 'Settings', icon: Settings},
            {id: 'apk', label: 'APK', icon: Code2},
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-amber-400' : 'text-[#8b93a2]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Night Stealth Dim Overlay (keeps cameras recording at full quality) */}
      {nightDim && (
        <button
          type="button"
          onClick={() => setNightDim(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#020203] p-6 text-center"
        >
          <span className="font-mono text-7xl font-semibold text-red-500/80 tabular-nums sm:text-8xl">
            {speedDisplay}
          </span>
          <span className="mt-2 font-mono text-sm tracking-widest text-red-500/60">
            {unitLabel} · {telemetry.gForce.toFixed(2)} G
          </span>
          <span className="mt-8 font-mono text-xs text-white/35 tabular-nums">
            {isRecording ? `Recording ${formatDuration(sessionElapsed)} · ` : ''}
            {formatClockTime(clock)}
          </span>
          <span className="mt-6 inline-flex items-center gap-1.5 text-xs text-white/40">
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            Tap anywhere to wake display
          </span>
        </button>
      )}

      {/* Subtle Transient Notification Toast */}
      {toast && (
        <div
          role="status"
          className={`pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-xl border px-4 py-2 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.tone === 'amber'
              ? 'border-amber-500/40 bg-[#1d170b]/95 text-amber-200'
              : toast.tone === 'red'
                ? 'border-red-500/40 bg-[#1e0d0d]/95 text-red-200'
                : 'border-white/15 bg-[#12151c]/95 text-[#f4f5f7]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
