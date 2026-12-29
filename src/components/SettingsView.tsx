import {getCameraLabel} from '../lib/cameraHelpers';
import type {DashcamSettings, ImpactSensitivity, ResolutionPreset} from '../types/dashcam';

interface SettingsViewProps {
  settings: DashcamSettings;
  devices: MediaDeviceInfo[];
  onChange: (partial: Partial<DashcamSettings>) => void;
  onResetDefaults: () => void;
}

export function SettingsView({settings, devices, onChange, onResetDefaults}: SettingsViewProps) {
  const videoDevices = devices.filter((d) => d.kind === 'videoinput');

  return (
    <div className="space-y-6 pb-20 lg:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#f4f5f7]">
            Dashcam Settings
          </h1>
          <p className="mt-0.5 text-sm text-[#9aa1ae]">
            All settings persist offline on this device. No internet or GPS is ever used.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetDefaults}
          className="h-10 rounded-lg border border-white/10 px-3.5 text-xs font-medium text-[#c6cbd5] hover:bg-white/[0.06] hover:text-white whitespace-nowrap"
        >
          Reset Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Loop & Storage */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">Loop Recording</h2>

          <div>
            <p className="text-xs font-medium text-[#c6cbd5]">Segment length (auto-cuts separate Front &amp; Rear files)</p>
            <div className="mt-2.5 grid grid-cols-5 gap-1.5">
              {([1, 2, 3, 5, 10] as const).map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => onChange({loopMinutes: min})}
                  className={`h-11 rounded-lg font-mono text-xs font-medium tabular-nums transition-colors ${
                    settings.loopMinutes === min
                      ? 'bg-amber-500 text-[#07080a]'
                      : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                  }`}
                >
                  {min}m
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[#c6cbd5]">Max offline loop storage cap</p>
            <div className="mt-2.5 grid grid-cols-5 gap-1.5">
              {([500, 1024, 2048, 4096, 8192] as const).map((mb) => (
                <button
                  key={mb}
                  type="button"
                  onClick={() => onChange({maxStorageMB: mb})}
                  className={`h-11 rounded-lg font-mono text-xs font-medium tabular-nums transition-colors ${
                    settings.maxStorageMB === mb
                      ? 'bg-amber-500 text-[#07080a]'
                      : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                  }`}
                >
                  {mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`}
                </button>
              ))}
            </div>
          </div>

          <ToggleRow
            title="Auto-save segments to Phone Downloads"
            description="Automatically triggers file download of each FRONT and REAR clip after every loop cut."
            checked={settings.autoDownloadSegments}
            onChange={(v) => onChange({autoDownloadSegments: v})}
          />
          <ToggleRow
            title="Auto-save Full HD photos to Downloads"
            description="Immediately writes snapped JPEG files to your phone Downloads folder."
            checked={settings.autoDownloadPhotos}
            onChange={(v) => onChange({autoDownloadPhotos: v})}
          />
        </section>

        {/* Camera & Quality */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">Dual Cameras &amp; Video</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-medium text-[#c6cbd5]">Resolution target</p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {(['1080p', '720p', '480p'] as ResolutionPreset[]).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => onChange({resolution: res})}
                    className={`h-10 rounded-lg font-mono text-xs tabular-nums ${
                      settings.resolution === res
                        ? 'bg-white text-[#07080a]'
                        : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-[#c6cbd5]">Frame rate</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {([30, 60] as const).map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => onChange({fps})}
                    className={`h-10 rounded-lg font-mono text-xs tabular-nums ${
                      settings.fps === fps
                        ? 'bg-white text-[#07080a]'
                        : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                    }`}
                  >
                    {fps} fps
                  </button>
                ))}
              </div>
            </div>
          </div>

          {videoDevices.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-[#c6cbd5]">Rear / Road Camera</span>
                <select
                  value={settings.rearDeviceId}
                  onChange={(e) => onChange({rearDeviceId: e.target.value})}
                  className="mt-1.5 h-11 w-full rounded-lg border border-white/10 bg-[#07080a] px-3 text-xs text-[#f4f5f7]"
                >
                  <option value="">Auto-detect rear</option>
                  {videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {getCameraLabel(d, i)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-[#c6cbd5]">Front / Cabin Camera</span>
                <select
                  value={settings.frontDeviceId}
                  onChange={(e) => onChange({frontDeviceId: e.target.value})}
                  className="mt-1.5 h-11 w-full rounded-lg border border-white/10 bg-[#07080a] px-3 text-xs text-[#f4f5f7]"
                >
                  <option value="">Auto-detect front</option>
                  {videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {getCameraLabel(d, i)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <ToggleRow
            title="Record cabin audio"
            description="Embeds microphone audio into video files."
            checked={settings.recordAudio}
            onChange={(v) => onChange({recordAudio: v})}
          />
          <ToggleRow
            title="Burn timestamp &amp; speed on HD photos"
            description="Stamps date, camera label, speed, and G-force onto Full HD snapshots."
            checked={settings.burnWatermark}
            onChange={(v) => onChange({burnWatermark: v})}
          />
          <ToggleRow
            title="Mirror front camera preview"
            description="Flips the cabin camera horizontally so it reads naturally."
            checked={settings.mirrorFront}
            onChange={(v) => onChange({mirrorFront: v})}
          />
        </section>

        {/* No-GPS Motion & Safety */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">
            Impact Auto-Lock &amp; Motion Sensor
          </h2>

          <div>
            <p className="text-xs font-medium text-[#c6cbd5]">G-force auto-lock sensitivity</p>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {(
                [
                  {id: 'off', label: 'Off'},
                  {id: 'low', label: 'Low · 2.8G'},
                  {id: 'medium', label: 'Med · 2.2G'},
                  {id: 'high', label: 'High · 1.6G'},
                ] as {id: ImpactSensitivity; label: string}[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChange({impactSensitivity: item.id})}
                  className={`h-11 rounded-lg px-2 text-xs font-medium tabular-nums transition-colors ${
                    settings.impactSensitivity === item.id
                      ? 'bg-amber-500 text-[#07080a]'
                      : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs font-medium text-[#c6cbd5]">Speed units</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {(['kmh', 'mph'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => onChange({speedUnit: unit})}
                    className={`h-10 rounded-lg font-mono text-xs uppercase ${
                      settings.speedUnit === unit
                        ? 'bg-white text-[#07080a]'
                        : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                    }`}
                  >
                    {unit === 'kmh' ? 'KM/H' : 'MPH'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#c6cbd5]">Mount forward axis</p>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {(['x', 'y', 'z'] as const).map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    onClick={() => onChange({forwardAxis: ax})}
                    className={`h-10 rounded-lg font-mono text-xs uppercase ${
                      settings.forwardAxis === ax
                        ? 'bg-white text-[#07080a]'
                        : 'bg-white/[0.05] text-[#c6cbd5] hover:bg-white/[0.1]'
                    }`}
                  >
                    {ax}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#c6cbd5]">Accelerometer speed trim</span>
              <span className="font-mono text-amber-400 tabular-nums">{settings.motionScale.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.1}
              value={settings.motionScale}
              onChange={(e) => onChange({motionScale: parseFloat(e.target.value)})}
              className="mt-2 h-2 w-full accent-amber-500"
            />
            <p className="mt-1 text-xs text-[#9aa1ae]">
              No GPS is used — speed is estimated from linear acceleration while driving.
            </p>
          </div>
        </section>

        {/* Display & Cockpit Behavior */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5 space-y-5">
          <h2 className="font-display text-xl font-semibold text-[#f4f5f7]">Display &amp; Alerts</h2>
          <ToggleRow
            title="Keep screen awake while recording"
            description="Uses the Screen Wake Lock API to stop your phone screen from sleeping on the mount."
            checked={settings.keepScreenAwake}
            onChange={(v) => onChange({keepScreenAwake: v})}
          />
          <ToggleRow
            title="Night exposure boost"
            description="Increases live preview brightness and contrast for dark roads."
            checked={settings.nightBoost}
            onChange={(v) => onChange({nightBoost: v})}
          />
          <ToggleRow
            title="Audio confirmation chimes"
            description="Plays subtle offline tones for start, stop, photo shutter, loop cut, and SOS lock."
            checked={settings.soundChimes}
            onChange={(v) => onChange({soundChimes: v})}
          />
        </section>
      </div>
    </div>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-white/[0.06] pt-4 first:border-t-0 first:pt-0">
      <div>
        <p className="text-sm font-medium text-[#f4f5f7]">{title}</p>
        <p className="mt-0.5 text-xs text-[#9aa1ae]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-amber-500' : 'bg-white/15'
        }`}
      >
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-[#07080a] transition-transform ${
            checked ? 'left-6' : 'left-1'
          }`}
        />
      </button>
    </div>
  );
}
