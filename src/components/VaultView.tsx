import {
  Camera,
  Download,
  Film,
  HardDrive,
  Lock,
  LockOpen,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  formatBytes,
  formatClockTime,
  formatDateShort,
  formatDuration,
  formatSpeed,
} from '../lib/settings';
import {triggerFileDownload} from '../lib/vaultDb';
import type {SpeedUnit, StorageSummary, VaultRecord} from '../types/dashcam';

type VaultFilter = 'all' | 'videos' | 'photos' | 'locked';

interface VaultViewProps {
  records: VaultRecord[];
  storage: StorageSummary;
  maxStorageMB: number;
  speedUnit: SpeedUnit;
  onToggleLock: (id: string, nextLocked: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClearUnlocked: () => Promise<void>;
}

interface PairedGroup {
  pairId: string;
  createdAt: number;
  kind: 'video' | 'photo';
  locked: boolean;
  maxG: number;
  peakSpeedKmh: number;
  durationSec: number;
  totalBytes: number;
  front?: VaultRecord;
  rear?: VaultRecord;
}

export function VaultView({
  records,
  storage,
  maxStorageMB,
  speedUnit,
  onToggleLock,
  onDelete,
  onClearUnlocked,
}: VaultViewProps) {
  const [filter, setFilter] = useState<VaultFilter>('all');
  const [activeGroup, setActiveGroup] = useState<PairedGroup | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const groups = useMemo<PairedGroup[]>(() => {
    const map = new Map<string, PairedGroup>();
    for (const rec of records) {
      let group = map.get(rec.pairId);
      if (!group) {
        group = {
          pairId: rec.pairId,
          createdAt: rec.createdAt,
          kind: rec.kind,
          locked: rec.locked,
          maxG: rec.maxG,
          peakSpeedKmh: rec.peakSpeedKmh,
          durationSec: rec.durationSec,
          totalBytes: 0,
        };
        map.set(rec.pairId, group);
      }
      if (rec.camera === 'front') group.front = rec;
      else group.rear = rec;
      group.locked = group.locked || rec.locked;
      group.maxG = Math.max(group.maxG, rec.maxG);
      group.peakSpeedKmh = Math.max(group.peakSpeedKmh, rec.peakSpeedKmh);
      group.durationSec = Math.max(group.durationSec, rec.durationSec);
      group.totalBytes += rec.sizeBytes;
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [records]);

  const filtered = useMemo(() => {
    return groups.filter((g) => {
      if (filter === 'videos') return g.kind === 'video';
      if (filter === 'photos') return g.kind === 'photo';
      if (filter === 'locked') return g.locked;
      return true;
    });
  }, [groups, filter]);

  const maxBytes = maxStorageMB * 1024 * 1024;
  const usedPct = Math.min(100, (storage.usedByVaultBytes / Math.max(1, maxBytes)) * 100);
  const lockedPct = Math.min(100, (storage.lockedBytes / Math.max(1, maxBytes)) * 100);

  return (
    <div className="space-y-6 pb-20 lg:pb-8">
      {/* Storage Header */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <HardDrive className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-[#f4f5f7]">
                Offline Recordings Vault
              </h1>
              <p className="text-xs text-[#9aa1ae] tabular-nums">
                {formatBytes(storage.usedByVaultBytes)} used of {formatBytes(maxBytes)} loop cap ·{' '}
                {storage.clipCount} video files · {storage.photoCount} HD photos · {storage.lockedCount} locked
              </p>
            </div>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#c6cbd5]">Delete unlocked files?</span>
              <button
                type="button"
                onClick={async () => {
                  await onClearUnlocked();
                  setConfirmClear(false);
                }}
                className="h-10 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-500 whitespace-nowrap"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="h-10 rounded-lg bg-white/[0.06] px-3 text-xs font-medium text-[#c6cbd5] hover:bg-white/[0.1] whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={storage.unlockedBytes === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 px-3.5 text-xs font-medium text-[#c6cbd5] transition-colors hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Unlocked
            </button>
          )}
        </div>

        {/* Loop Quota Progress Bar */}
        <div className="mt-4">
          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className="h-full bg-white/35 transition-all duration-300"
              style={{width: `${usedPct}%`}}
            />
            <div
              className="absolute inset-y-0 left-0 bg-amber-500 transition-all duration-300"
              style={{width: `${lockedPct}%`}}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-[#9aa1ae] tabular-nums">
            <span>Amber = locked (protected from loop overwrite) · Gray = loop pool</span>
            <span>{usedPct.toFixed(1)}%</span>
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl bg-[#0f1115] p-1 border border-white/[0.08]">
          {(
            [
              {id: 'all', label: `All (${groups.length})`},
              {id: 'videos', label: 'Video Loops'},
              {id: 'photos', label: 'HD Photos'},
              {id: 'locked', label: 'Locked'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`h-9 rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === item.id
                  ? 'bg-white text-[#07080a]'
                  : 'text-[#9aa1ae] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-[#0f1115] px-6 py-16 text-center">
          <Film className="h-8 w-8 text-[#636b7a]" aria-hidden="true" />
          <h2 className="mt-3 font-display text-xl font-semibold text-[#f4f5f7]">
            No saved recordings here yet
          </h2>
          <p className="mt-1 max-w-md text-sm text-[#9aa1ae]">
            Start dual recording or snap a Full HD photo from the cockpit. Front and rear files save separately right inside your device offline.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((group) => {
            const primary = group.rear ?? group.front!;
            const hasBoth = Boolean(group.front && group.rear);
            return (
              <article
                key={group.pairId}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0f1115] transition-colors hover:border-white/20"
              >
                <button
                  type="button"
                  onClick={() => setActiveGroup(group)}
                  className="group relative aspect-video w-full overflow-hidden bg-[#07080a] text-left"
                >
                  <div className={`grid h-full w-full ${hasBoth ? 'grid-cols-2 gap-px bg-black' : 'grid-cols-1'}`}>
                    {group.rear && (
                      <div className="relative h-full w-full overflow-hidden bg-[#12151c]">
                        {group.rear.thumbDataUrl ? (
                          <img
                            src={group.rear.thumbDataUrl}
                            alt="Rear camera capture"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-[#636b7a]">
                            Rear
                          </div>
                        )}
                        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                          REAR
                        </span>
                      </div>
                    )}
                    {group.front && (
                      <div className="relative h-full w-full overflow-hidden bg-[#12151c]">
                        {group.front.thumbDataUrl ? (
                          <img
                            src={group.front.thumbDataUrl}
                            alt="Front camera capture"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-[#636b7a]">
                            Front
                          </div>
                        )}
                        <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                          FRONT
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/80 text-white">
                      {group.kind === 'video' ? <Play className="h-5 w-5" /> : <Camera className="h-5 w-5" />}
                    </span>
                  </div>
                </button>

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-mono text-sm font-medium text-[#f4f5f7] tabular-nums">
                        {formatDateShort(group.createdAt)} · {formatClockTime(group.createdAt)}
                      </h3>
                      {group.locked && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          Locked
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#9aa1ae] tabular-nums">
                      {group.kind === 'video'
                        ? `${formatDuration(group.durationSec)} loop`
                        : `${primary.width}×${primary.height} HD photo`}{' '}
                      · {formatBytes(group.totalBytes)} · {formatSpeed(group.peakSpeedKmh, speedUnit)}{' '}
                      {speedUnit === 'mph' ? 'mph' : 'km/h'} · {group.maxG.toFixed(1)}G
                    </p>
                  </div>

                  {/* Action Row for separate Front & Rear files */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                    <div className="flex items-center gap-1.5">
                      {group.rear && (
                        <button
                          type="button"
                          onClick={() => triggerFileDownload(group.rear!.blob, group.rear!.filename)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs font-medium text-[#f4f5f7] hover:bg-white/[0.12] whitespace-nowrap"
                          title={`Download ${group.rear.filename}`}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Rear
                        </button>
                      )}
                      {group.front && (
                        <button
                          type="button"
                          onClick={() => triggerFileDownload(group.front!.blob, group.front!.filename)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-xs font-medium text-[#f4f5f7] hover:bg-white/[0.12] whitespace-nowrap"
                          title={`Download ${group.front.filename}`}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Front
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={group.locked ? 'Unlock clip' : 'Lock clip'}
                        onClick={async () => {
                          if (group.front) await onToggleLock(group.front.id, !group.locked);
                          if (group.rear) await onToggleLock(group.rear.id, !group.locked);
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                          group.locked
                            ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                            : 'text-[#9aa1ae] hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        {group.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        aria-label="Delete recording pair"
                        onClick={async () => {
                          if (group.front) await onDelete(group.front.id);
                          if (group.rear) await onDelete(group.rear.id);
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9aa1ae] transition-colors hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeGroup && (
        <SyncedDualPlayerModal
          group={activeGroup}
          speedUnit={speedUnit}
          onClose={() => setActiveGroup(null)}
        />
      )}
    </div>
  );
}

function SyncedDualPlayerModal({
  group,
  speedUnit,
  onClose,
}: {
  group: PairedGroup;
  speedUnit: SpeedUnit;
  onClose: () => void;
}) {
  const rearRef = useRef<HTMLVideoElement | null>(null);
  const frontRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);

  const rearUrl = useMemo(() => (group.rear ? URL.createObjectURL(group.rear.blob) : null), [group.rear]);
  const frontUrl = useMemo(() => (group.front ? URL.createObjectURL(group.front.blob) : null), [group.front]);

  useEffect(() => {
    return () => {
      if (rearUrl) URL.revokeObjectURL(rearUrl);
      if (frontUrl) URL.revokeObjectURL(frontUrl);
    };
  }, [rearUrl, frontUrl]);

  const togglePlay = () => {
    const vids = [rearRef.current, frontRef.current].filter((v): v is HTMLVideoElement => v !== null);
    if (vids.length === 0) return;
    if (playing) {
      vids.forEach((v) => v.pause());
      setPlaying(false);
    } else {
      vids.forEach((v) => {
        v.playbackRate = rate;
        void v.play().catch(() => undefined);
      });
      setPlaying(true);
    }
  };

  const changeRate = (next: number) => {
    setRate(next);
    if (rearRef.current) rearRef.current.playbackRate = next;
    if (frontRef.current) frontRef.current.playbackRate = next;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0f1115]">
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h2 className="font-mono text-sm font-semibold text-[#f4f5f7] tabular-nums">
              {formatDateShort(group.createdAt)} · {formatClockTime(group.createdAt)}
            </h2>
            <p className="text-xs text-[#9aa1ae] tabular-nums">
              Peak {formatSpeed(group.peakSpeedKmh, speedUnit)} {speedUnit === 'mph' ? 'mph' : 'km/h'} · Max{' '}
              {group.maxG.toFixed(2)} G · {formatBytes(group.totalBytes)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close player"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#9aa1ae] hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className={`grid flex-1 gap-px overflow-auto bg-black ${rearUrl && frontUrl ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
          {rearUrl && group.rear && (
            <div className="relative bg-[#07080a]">
              {group.kind === 'video' ? (
                <video
                  ref={rearRef}
                  src={rearUrl}
                  playsInline
                  controls
                  onEnded={() => setPlaying(false)}
                  className="aspect-video w-full object-contain"
                />
              ) : (
                <img src={rearUrl} alt={group.rear.filename} className="max-h-[65vh] w-full object-contain" />
              )}
              <div className="flex items-center justify-between px-3 py-2 text-xs text-[#9aa1ae]">
                <span className="font-mono truncate">{group.rear.filename}</span>
                <button
                  type="button"
                  onClick={() => triggerFileDownload(group.rear!.blob, group.rear!.filename)}
                  className="inline-flex h-8 items-center gap-1 rounded px-2 text-amber-400 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" /> Save
                </button>
              </div>
            </div>
          )}

          {frontUrl && group.front && (
            <div className="relative bg-[#07080a]">
              {group.kind === 'video' ? (
                <video
                  ref={frontRef}
                  src={frontUrl}
                  playsInline
                  controls
                  className="aspect-video w-full object-contain"
                />
              ) : (
                <img src={frontUrl} alt={group.front.filename} className="max-h-[65vh] w-full object-contain" />
              )}
              <div className="flex items-center justify-between px-3 py-2 text-xs text-[#9aa1ae]">
                <span className="font-mono truncate">{group.front.filename}</span>
                <button
                  type="button"
                  onClick={() => triggerFileDownload(group.front!.blob, group.front!.filename)}
                  className="inline-flex h-8 items-center gap-1 rounded px-2 text-amber-400 hover:bg-white/[0.06] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" /> Save
                </button>
              </div>
            </div>
          )}
        </div>

        {group.kind === 'video' && rearUrl && frontUrl && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] px-5 py-3">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-semibold text-[#07080a] hover:bg-amber-400"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? 'Pause Both' : 'Play Both Synced'}
            </button>
            <div className="flex items-center gap-1">
              {[0.5, 1, 1.5, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => changeRate(s)}
                  className={`h-9 rounded-lg px-3 font-mono text-xs tabular-nums ${
                    rate === s ? 'bg-white text-[#07080a]' : 'bg-white/[0.06] text-[#c6cbd5] hover:bg-white/[0.12]'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
