import type {DashcamSettings, ImpactSensitivity, ResolutionPreset} from '../types/dashcam';

const STORAGE_KEY = 'blackbox_dual_settings_v1';

export const DEFAULT_SETTINGS: DashcamSettings = {
  loopMinutes: 3,
  maxStorageMB: 2048,
  resolution: '1080p',
  fps: 30,
  recordAudio: true,
  speedUnit: 'kmh',
  impactSensitivity: 'medium',
  burnWatermark: true,
  mirrorFront: true,
  autoDownloadSegments: false,
  autoDownloadPhotos: false,
  soundChimes: true,
  keepScreenAwake: true,
  nightBoost: false,
  motionScale: 1.0,
  forwardAxis: 'y',
  frontDeviceId: '',
  rearDeviceId: '',
};

export function loadSettings(): DashcamSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {...DEFAULT_SETTINGS};
    const parsed = JSON.parse(raw) as Partial<DashcamSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return {...DEFAULT_SETTINGS};
  }
}

export function saveSettings(settings: DashcamSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues for small preferences
  }
}

export function getResolutionDimensions(preset: ResolutionPreset): {width: number; height: number} {
  switch (preset) {
    case '1080p':
      return {width: 1920, height: 1080};
    case '720p':
      return {width: 1280, height: 720};
    case '480p':
      return {width: 854, height: 480};
  }
}

export function getImpactThresholdG(sensitivity: ImpactSensitivity): number {
  switch (sensitivity) {
    case 'off':
      return Number.POSITIVE_INFINITY;
    case 'low':
      return 2.8;
    case 'medium':
      return 2.2;
    case 'high':
      return 1.6;
  }
}

export function formatSpeed(speedKmh: number, unit: 'kmh' | 'mph'): number {
  const val = unit === 'mph' ? speedKmh * 0.621371 : speedKmh;
  return Math.max(0, Math.round(val));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatFileTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

export function formatClockTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false});
}

export function formatDateShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString([], {month: 'short', day: 'numeric'});
}
