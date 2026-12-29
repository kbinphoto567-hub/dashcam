import type {CameraRole, SpeedUnit} from '../types/dashcam';
import {formatSpeed} from './settings';

export function pickSupportedVideoMimeType(): {mimeType: string; ext: string} {
  if (typeof MediaRecorder === 'undefined') {
    return {mimeType: 'video/webm', ext: 'webm'};
  }
  const candidates = [
    {mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4'},
    {mimeType: 'video/mp4;codecs=avc1', ext: 'mp4'},
    {mimeType: 'video/mp4', ext: 'mp4'},
    {mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm'},
    {mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm'},
    {mimeType: 'video/webm;codecs=h264', ext: 'webm'},
    {mimeType: 'video/webm', ext: 'webm'},
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Try next codec
    }
  }
  return {mimeType: '', ext: 'webm'};
}

export function captureVideoFrameBlob(
  video: HTMLVideoElement,
  options: {
    camera: CameraRole;
    mirror: boolean;
    burnWatermark: boolean;
    speedKmh: number;
    speedUnit: SpeedUnit;
    gForce: number;
    timestamp: number;
    maxWidth?: number;
    quality?: number;
  },
): Promise<{blob: Blob; width: number; height: number; thumbDataUrl: string}> {
  return new Promise((resolve, reject) => {
    const srcW = video.videoWidth || 1920;
    const srcH = video.videoHeight || 1080;
    const maxW = options.maxWidth ?? 1920;
    const scale = srcW > maxW ? maxW / srcW : 1;
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas context unavailable'));
      return;
    }

    ctx.save();
    if (options.mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();

    if (options.burnWatermark) {
      const stripH = Math.max(36, Math.round(height * 0.068));
      const grad = ctx.createLinearGradient(0, height - stripH * 1.4, 0, height);
      grad.addColorStop(0, 'rgba(7,8,10,0)');
      grad.addColorStop(1, 'rgba(7,8,10,0.82)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, height - stripH * 1.4, width, stripH * 1.4);

      const fontSize = Math.max(14, Math.round(height * 0.026));
      ctx.font = `600 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = '#f4f5f7';
      ctx.textBaseline = 'bottom';

      const pad = Math.round(width * 0.025);
      const bottomY = height - Math.round(stripH * 0.3);
      const d = new Date(options.timestamp);
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
      const camLabel = options.camera === 'front' ? 'FRONT CAM' : 'REAR CAM';
      const unitLabel = options.speedUnit === 'mph' ? 'MPH' : 'KM/H';
      const speedVal = formatSpeed(options.speedKmh, options.speedUnit);

      ctx.textAlign = 'left';
      ctx.fillText(`BLACKBOX DUAL  ${camLabel}  ${stamp}`, pad, bottomY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(`${speedVal} ${unitLabel}  ${options.gForce.toFixed(2)} G  NO-GPS`, width - pad, bottomY);
    }

    // Generate lightweight thumbnail (320px wide)
    const thumbW = 320;
    const thumbH = Math.max(1, Math.round((height / width) * thumbW));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const tCtx = thumbCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(canvas, 0, 0, thumbW, thumbH);
    }
    const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode JPEG photo'));
          return;
        }
        resolve({blob, width, height, thumbDataUrl});
      },
      'image/jpeg',
      options.quality ?? 0.92,
    );
  });
}

export function captureVideoThumbnail(video: HTMLVideoElement | null, mirror = false): string | undefined {
  if (!video || !video.videoWidth || !video.videoHeight) return undefined;
  const thumbW = 320;
  const thumbH = Math.max(1, Math.round((video.videoHeight / video.videoWidth) * thumbW));
  const canvas = document.createElement('canvas');
  canvas.width = thumbW;
  canvas.height = thumbH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.save();
  if (mirror) {
    ctx.translate(thumbW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, thumbW, thumbH);
  ctx.restore();
  return canvas.toDataURL('image/jpeg', 0.6);
}

/**
 * Generates a paired stream keyframe preview inside a camera fallback when a device
 * only has one webcam or runs in a sandboxed preview without real hardware.
 */
export function getCameraLabel(device: MediaDeviceInfo, index: number): string {
  if (device.label && device.label.trim().length > 0) return device.label.trim();
  return `Camera ${index + 1}`;
}

export function pickFrontAndRearDevices(devices: MediaDeviceInfo[]): {
  frontId: string;
  rearId: string;
} {
  const cams = devices.filter((d) => d.kind === 'videoinput');
  if (cams.length === 0) return {frontId: '', rearId: ''};
  if (cams.length === 1) return {frontId: '', rearId: cams[0].deviceId};

  const frontMatch = cams.find((d) => /front|user|selfie|facing front/i.test(d.label));
  const rearMatch = cams.find((d) => /back|rear|environment|wide|main/i.test(d.label));

  if (frontMatch && rearMatch && frontMatch.deviceId !== rearMatch.deviceId) {
    return {frontId: frontMatch.deviceId, rearId: rearMatch.deviceId};
  }
  if (rearMatch) {
    const other = cams.find((d) => d.deviceId !== rearMatch.deviceId);
    return {frontId: other?.deviceId ?? '', rearId: rearMatch.deviceId};
  }
  if (frontMatch) {
    const other = cams.find((d) => d.deviceId !== frontMatch.deviceId);
    return {frontId: frontMatch.deviceId, rearId: other?.deviceId ?? ''};
  }
  return {frontId: cams[1].deviceId, rearId: cams[0].deviceId};
}
