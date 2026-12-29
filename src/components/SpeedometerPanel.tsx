import {Crosshair, Play, Square, Zap} from 'lucide-react';
import {formatSpeed} from '../lib/settings';
import type {ImpactSensitivity, MotionTelemetry, SpeedUnit} from '../types/dashcam';

interface SpeedometerPanelProps {
  telemetry: MotionTelemetry;
  speedUnit: SpeedUnit;
  impactSensitivity: ImpactSensitivity;
  onToggleUnit: () => void;
  onEnableSensors: () => void;
  onCalibrate: () => void;
  onToggleSimulate: () => void;
  onTriggerTestImpact: () => void;
}

export function SpeedometerPanel({
  telemetry,
  speedUnit,
  impactSensitivity,
  onToggleUnit,
  onEnableSensors,
  onCalibrate,
  onToggleSimulate,
  onTriggerTestImpact,
}: SpeedometerPanelProps) {
  const maxSpeed = speedUnit === 'mph' ? 120 : 180;
  const speedValue = formatSpeed(telemetry.speedKmh, speedUnit);
  const progress = Math.min(1, speedValue / maxSpeed);

  // 240-degree sweep arc centered at bottom gap
  const r = 74;
  const circumference = 2 * Math.PI * r;
  const arcFraction = 240 / 360;
  const arcLength = circumference * arcFraction;
  const dashOffset = arcLength * (1 - progress);

  const gDotX = Math.max(-24, Math.min(24, telemetry.ax * 18));
  const gDotY = Math.max(-24, Math.min(24, telemetry.ay * 18));
  const highG = telemetry.gForce >= 2.0;

  return (
    <section
      aria-label="Offline speedometer and G-force sensor"
      className="flex flex-col justify-between gap-5 rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5"
    >
      {/* Top unboxed header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-wide text-[#f4f5f7]">
            Speedometer
          </h2>
          <p className="mt-0.5 text-xs text-[#9aa1ae]">
            {telemetry.simulating
              ? 'Demo simulation active'
              : telemetry.sensorActive
                ? 'Accelerometer estimate · No GPS'
                : 'No-GPS sensor standby'}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleUnit}
          className="h-9 min-w-[60px] rounded-lg border border-white/10 bg-white/[0.04] px-3 font-mono text-xs font-medium text-[#f4f5f7] transition-colors hover:bg-white/[0.08] tabular-nums"
          title="Switch speed unit"
        >
          {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
        </button>
      </div>

      {/* Radial Gauge */}
      <div className="relative mx-auto flex h-48 w-52 items-center justify-center">
        <svg viewBox="0 0 180 180" className="h-full w-full" aria-hidden="true">
          <g transform="rotate(150 90 90)">
            <circle
              cx="90"
              cy="90"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${arcLength} ${circumference}`}
            />
            <circle
              cx="90"
              cy="90"
              r={r}
              fill="none"
              stroke={speedValue >= (speedUnit === 'mph' ? 85 : 135) ? '#ef4444' : '#f59e0b'}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${arcLength} ${circumference}`}
              strokeDashoffset={dashOffset}
              style={{transition: 'stroke-dashoffset 140ms cubic-bezier(0.16,1,0.3,1)'}}
            />
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pt-2 text-center">
          <span className="font-mono text-5xl font-semibold tracking-tight text-[#f4f5f7] tabular-nums">
            {speedValue}
          </span>
          <span className="mt-1 font-mono text-xs tracking-wider text-[#9aa1ae]">
            {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
          </span>
        </div>
      </div>

      {/* G-Force Vector Plot + Metrics */}
      <div className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-4">
        <div className="flex items-center gap-3.5">
          <div className="relative h-14 w-14 shrink-0 rounded-full border border-white/12 bg-[#07080a]">
            <div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.08]" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-white/[0.08]" />
            <div
              className={`absolute left-1/2 top-1/2 h-2.5 w-2.5 rounded-full transition-transform duration-100 ${
                highG ? 'bg-red-500' : 'bg-amber-500'
              }`}
              style={{transform: `translate(calc(-50% + ${gDotX}px), calc(-50% + ${gDotY}px))`}}
            />
          </div>
          <div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`font-mono text-xl font-semibold tabular-nums ${
                  highG ? 'text-red-400' : 'text-[#f4f5f7]'
                }`}
              >
                {telemetry.gForce.toFixed(2)}
              </span>
              <span className="font-mono text-xs text-[#9aa1ae]">G</span>
            </div>
            <p className="mt-0.5 text-xs text-[#9aa1ae] tabular-nums">
              Peak {telemetry.peakG.toFixed(2)} G · Auto-lock {impactSensitivity === 'off' ? 'off' : impactSensitivity}
            </p>
          </div>
        </div>
      </div>

      {/* Sensor Controls */}
      <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-4">
        {!telemetry.sensorActive && telemetry.permissionState === 'prompt' ? (
          <button
            type="button"
            onClick={onEnableSensors}
            className="col-span-2 flex h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.07] px-3 text-xs font-medium text-[#f4f5f7] transition-colors hover:bg-white/[0.12]"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            Enable Motion Sensor
          </button>
        ) : (
          <button
            type="button"
            onClick={onCalibrate}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3 text-xs font-medium text-[#f4f5f7] transition-colors hover:bg-white/[0.11] whitespace-nowrap"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            Zero Calibrate
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSimulate}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
            telemetry.simulating
              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
              : 'bg-white/[0.06] text-[#c6cbd5] hover:bg-white/[0.11] hover:text-white'
          } ${!telemetry.sensorActive && telemetry.permissionState === 'prompt' ? 'col-span-2 sm:col-span-1' : ''}`}
        >
          {telemetry.simulating ? (
            <>
              <Square className="h-3 w-3" aria-hidden="true" />
              Stop Demo
            </>
          ) : (
            <>
              <Play className="h-3 w-3" aria-hidden="true" />
              Test Gauge
            </>
          )}
        </button>

        {telemetry.sensorActive || telemetry.permissionState !== 'prompt' ? (
          <button
            type="button"
            onClick={onTriggerTestImpact}
            className="col-span-2 flex h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.08] text-xs font-medium text-[#9aa1ae] transition-colors hover:bg-white/[0.05] hover:text-amber-300"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            Test Impact Auto-Lock
          </button>
        ) : null}
      </div>
    </section>
  );
}
