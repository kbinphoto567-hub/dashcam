import type {MotionTelemetry} from '../types/dashcam';

const GRAVITY = 9.80665;

export interface MotionEngineOptions {
  forwardAxis: 'x' | 'y' | 'z';
  motionScale: number;
  impactThresholdG: number;
  onUpdate: (data: MotionTelemetry) => void;
  onImpact: (peakG: number) => void;
}

/**
 * Offline, zero-GPS motion engine powered solely by device accelerometer
 * (DeviceMotionEvent). Provides:
 * - Total G-force reading & automatic impact/hard-brake lock detection
 * - Dead-reckoning estimated vehicle speed with drift damping & ZUPT zeroing
 *
 * Strictly zero geolocation or network calls.
 */
export class NoGpsMotionEngine {
  private opts: MotionEngineOptions;
  private listening = false;
  private lastTs = 0;
  private velocityMs = 0;
  private biasX = 0;
  private biasY = 0;
  private biasZ = 0;
  private gravX = 0;
  private gravY = 0;
  private gravZ = GRAVITY;
  private peakG = 1.0;
  private lastImpactAt = 0;
  private stationaryFrames = 0;
  private simulating = false;
  private simTimer: number | null = null;
  private simPhase = 0;
  private permissionState: MotionTelemetry['permissionState'] = 'prompt';

  constructor(opts: MotionEngineOptions) {
    this.opts = opts;
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      this.permissionState = 'unsupported';
    }
  }

  updateOptions(partial: Partial<MotionEngineOptions>): void {
    this.opts = {...this.opts, ...partial};
  }

  getPermissionState(): MotionTelemetry['permissionState'] {
    return this.permissionState;
  }

  async start(): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      this.permissionState = 'unsupported';
      this.emit(0, 1, 0, 0, 0, false);
      return false;
    }

    const DME = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof DME.requestPermission === 'function') {
      try {
        const res = await DME.requestPermission();
        if (res !== 'granted') {
          this.permissionState = 'denied';
          this.emit(0, 1, 0, 0, 0, false);
          return false;
        }
      } catch {
        this.permissionState = 'denied';
        this.emit(0, 1, 0, 0, 0, false);
        return false;
      }
    }

    this.permissionState = 'granted';
    if (!this.listening) {
      window.addEventListener('devicemotion', this.handleMotion, {passive: true});
      this.listening = true;
    }
    return true;
  }

  stop(): void {
    if (this.listening && typeof window !== 'undefined') {
      window.removeEventListener('devicemotion', this.handleMotion);
      this.listening = false;
    }
    this.stopSimulation();
  }

  calibrateZero(lastSample?: {ax: number; ay: number; az: number}): void {
    this.velocityMs = 0;
    this.peakG = 1.0;
    this.stationaryFrames = 0;
    if (lastSample) {
      this.biasX += lastSample.ax;
      this.biasY += lastSample.ay;
      this.biasZ += lastSample.az;
    }
    this.emit(0, 1.0, 0, 0, 0, this.listening);
  }

  resetPeakG(): void {
    this.peakG = 1.0;
  }

  toggleSimulation(enable: boolean): void {
    if (enable) this.startSimulation();
    else this.stopSimulation();
  }

  triggerTestImpact(): void {
    const simulatedG = 3.15;
    this.peakG = Math.max(this.peakG, simulatedG);
    this.opts.onImpact(simulatedG);
    this.emit(this.velocityMs * 3.6, simulatedG, 0.25, -2.9, 0.7, true);
  }

  private startSimulation(): void {
    if (this.simTimer !== null) return;
    this.simulating = true;
    this.simPhase = 0;
    this.simTimer = window.setInterval(() => {
      this.simPhase += 0.1;
      const targetKmh = 48 + Math.sin(this.simPhase * 0.45) * 24 + Math.cos(this.simPhase * 0.2) * 14;
      const speedKmh = Math.max(0, targetKmh);
      this.velocityMs = speedKmh / 3.6;
      const ax = Math.sin(this.simPhase * 1.1) * 0.14;
      const ay = Math.cos(this.simPhase * 0.45) * 0.24;
      const az = Math.sin(this.simPhase * 2.1) * 0.08;
      const g = Math.sqrt(ax * ax + ay * ay + (1 + az) * (1 + az));
      if (g > this.peakG) this.peakG = g;
      this.emit(speedKmh, g, ax, ay, az, true);
    }, 100);
  }

  private stopSimulation(): void {
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.simulating = false;
    this.velocityMs = 0;
    this.emit(0, 1.0, 0, 0, 0, this.listening);
  }

  private handleMotion = (event: DeviceMotionEvent): void => {
    if (this.simulating) return;
    const now = performance.now();
    const dt = this.lastTs > 0 ? Math.min(0.15, (now - this.lastTs) / 1000) : 0.016;
    this.lastTs = now;

    let rawAx = 0;
    let rawAy = 0;
    let rawAz = 0;

    if (event.acceleration && event.acceleration.x !== null && event.acceleration.y !== null) {
      rawAx = event.acceleration.x ?? 0;
      rawAy = event.acceleration.y ?? 0;
      rawAz = event.acceleration.z ?? 0;
    } else if (event.accelerationIncludingGravity) {
      const gx = event.accelerationIncludingGravity.x ?? 0;
      const gy = event.accelerationIncludingGravity.y ?? 0;
      const gz = event.accelerationIncludingGravity.z ?? 0;
      const alpha = 0.85;
      this.gravX = alpha * this.gravX + (1 - alpha) * gx;
      this.gravY = alpha * this.gravY + (1 - alpha) * gy;
      this.gravZ = alpha * this.gravZ + (1 - alpha) * gz;
      rawAx = gx - this.gravX;
      rawAy = gy - this.gravY;
      rawAz = gz - this.gravZ;
    } else {
      return;
    }

    const linX = rawAx - this.biasX;
    const linY = rawAy - this.biasY;
    const linZ = rawAz - this.biasZ;

    const gX = linX / GRAVITY;
    const gY = linY / GRAVITY;
    const gZ = linZ / GRAVITY;

    // Total magnitude includes nominal 1G resting baseline
    const totalG = Math.sqrt(gX * gX + gY * gY + (1 + gZ) * (1 + gZ));
    if (totalG > this.peakG) this.peakG = totalG;

    // Select forward acceleration axis for dead-reckoning speed estimate
    const forwardAccel =
      this.opts.forwardAxis === 'x' ? linX : this.opts.forwardAxis === 'z' ? linZ : linY;
    const deadzone = 0.22; // m/s^2 vibration rejection
    const filteredAccel = Math.abs(forwardAccel) < deadzone ? 0 : forwardAccel * this.opts.motionScale;

    if (filteredAccel === 0) {
      this.stationaryFrames += 1;
      // Adaptive aerodynamic/drift decay toward 0 when no linear thrust is detected
      this.velocityMs *= this.stationaryFrames > 18 ? 0.96 : 0.992;
      if (Math.abs(this.velocityMs) < 0.25) this.velocityMs = 0;
    } else {
      this.stationaryFrames = 0;
      this.velocityMs = Math.max(0, Math.min(62, this.velocityMs + filteredAccel * dt));
    }

    const impactDelta = Math.abs(totalG - 1.0) + 1.0;
    const threshold = this.opts.impactThresholdG;
    if (
      Number.isFinite(threshold) &&
      (totalG >= threshold || impactDelta >= threshold) &&
      now - this.lastImpactAt > 6000
    ) {
      this.lastImpactAt = now;
      this.opts.onImpact(totalG);
    }

    this.emit(this.velocityMs * 3.6, totalG, gX, gY, gZ, true);
  };

  private emit(speedKmh: number, gForce: number, ax: number, ay: number, az: number, sensorActive: boolean): void {
    this.opts.onUpdate({
      speedKmh,
      gForce,
      ax,
      ay,
      az,
      peakG: this.peakG,
      sensorActive,
      permissionState: this.permissionState,
      simulating: this.simulating,
    });
  }
}
