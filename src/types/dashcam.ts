export type CameraRole = 'front' | 'rear';
export type MediaKind = 'video' | 'photo';
export type ViewLayout = 'split' | 'front-pip' | 'rear-pip' | 'front' | 'rear';
export type SpeedUnit = 'kmh' | 'mph';
export type ResolutionPreset = '1080p' | '720p' | '480p';
export type ImpactSensitivity = 'off' | 'low' | 'medium' | 'high';
export type AppTab = 'cockpit' | 'vault' | 'settings' | 'apk';

export interface DashcamSettings {
  loopMinutes: 1 | 2 | 3 | 5 | 10;
  maxStorageMB: 500 | 1024 | 2048 | 4096 | 8192;
  resolution: ResolutionPreset;
  fps: 30 | 60;
  recordAudio: boolean;
  speedUnit: SpeedUnit;
  impactSensitivity: ImpactSensitivity;
  burnWatermark: boolean;
  mirrorFront: boolean;
  autoDownloadSegments: boolean;
  autoDownloadPhotos: boolean;
  soundChimes: boolean;
  keepScreenAwake: boolean;
  nightBoost: boolean;
  motionScale: number; // 0.5 - 2.0 manual accelerometer trim (no GPS)
  forwardAxis: 'x' | 'y' | 'z';
  frontDeviceId: string;
  rearDeviceId: string;
}

export interface VaultRecord {
  id: string;
  pairId: string;
  camera: CameraRole;
  kind: MediaKind;
  filename: string;
  mimeType: string;
  createdAt: number;
  durationSec: number;
  sizeBytes: number;
  width: number;
  height: number;
  locked: boolean;
  maxG: number;
  peakSpeedKmh: number;
  blob: Blob;
  thumbDataUrl?: string;
}

export interface MotionTelemetry {
  speedKmh: number;
  gForce: number;
  ax: number;
  ay: number;
  az: number;
  peakG: number;
  sensorActive: boolean;
  permissionState: 'prompt' | 'granted' | 'denied' | 'unsupported';
  simulating: boolean;
}

export interface StorageSummary {
  usedByVaultBytes: number;
  lockedBytes: number;
  unlockedBytes: number;
  clipCount: number;
  photoCount: number;
  lockedCount: number;
  browserQuotaBytes: number | null;
  browserUsageBytes: number | null;
}
