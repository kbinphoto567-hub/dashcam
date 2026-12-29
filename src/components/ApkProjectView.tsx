import {Check, Copy, Download, FileCode, ShieldCheck} from 'lucide-react';
import {useState} from 'react';
import {ANDROID_PROJECT_FILES, downloadAndroidProjectZip} from '../lib/androidProjectZip';

export function ApkProjectView() {
  const [selectedPath, setSelectedPath] = useState(ANDROID_PROJECT_FILES[4].path);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const selectedFile =
    ANDROID_PROJECT_FILES.find((f) => f.path === selectedPath) ?? ANDROID_PROJECT_FILES[0];

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      await downloadAndroidProjectZip();
    } finally {
      window.setTimeout(() => setDownloading(false), 600);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-8">
      {/* Honest APK Export Header */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#0f1115] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#f4f5f7]">
              Native Android APK Project
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#c6cbd5]">
              This browser preview cannot compile a binary <span className="font-mono text-amber-400">.apk</span> directly,
              so you have two real ways to run Blackbox Dual on your phone: install this offline app right from Chrome
              today, or download the complete native <span className="font-mono text-[#f4f5f7]">Kotlin + CameraX ConcurrentCamera</span>{' '}
              Android Studio project below — it includes a ready-to-run GitHub Actions workflow that builds your real{' '}
              <span className="font-mono text-[#f4f5f7]">app-debug.apk</span> automatically in about 2 minutes.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#9aa1ae]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                Zero INTERNET permission
              </span>
              <span>·</span>
              <span>Zero GPS / Location permission</span>
              <span>·</span>
              <span>Hardware simultaneous FRONT + REAR MP4</span>
            </div>
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadZip()}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 text-sm font-semibold text-[#07080a] transition-colors hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {downloading ? 'Packaging Zip...' : 'Download Android Project (.zip)'}
          </button>
        </div>

        {/* 3 Build Steps */}
        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-white/[0.08] pt-5 md:grid-cols-3">
          <div>
            <p className="font-mono text-xs text-amber-400">01</p>
            <h2 className="mt-1 text-sm font-semibold text-[#f4f5f7]">Unzip &amp; push or open</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9aa1ae]">
              Open the unzipped folder in Android Studio Ladybug+, or push it to a GitHub repository.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-amber-400">02</p>
            <h2 className="mt-1 text-sm font-semibold text-[#f4f5f7]">Compile the real APK</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9aa1ae]">
              Run Build → Build APK(s) locally, or click Actions → Build Android APK on GitHub for zero-setup compilation.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-amber-400">03</p>
            <h2 className="mt-1 text-sm font-semibold text-[#f4f5f7]">Sideload offline</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9aa1ae]">
              Install <span className="font-mono text-[#c6cbd5]">app-debug.apk</span> on Android 11+ (API 30+). Works completely offline in airplane mode.
            </p>
          </div>
        </div>
      </section>

      {/* Source Browser */}
      <section className="grid grid-cols-1 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0f1115] lg:grid-cols-[290px_1fr]">
        <div className="border-b border-white/[0.08] p-3 lg:border-b-0 lg:border-r">
          <p className="px-2 pb-2 text-xs font-medium text-[#9aa1ae]">
            Included files ({ANDROID_PROJECT_FILES.length})
          </p>
          <div className="flex flex-col gap-1">
            {ANDROID_PROJECT_FILES.map((file) => (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`flex items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  file.path === selectedPath
                    ? 'bg-white/[0.1] text-[#f4f5f7]'
                    : 'text-[#9aa1ae] hover:bg-white/[0.04] hover:text-[#f4f5f7]'
                }`}
              >
                <FileCode className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/80" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs">{file.path.split('/').pop()}</p>
                  <p className="truncate text-[11px] text-[#7c8494]">{file.summary}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 flex-col bg-[#090b0f]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
            <span className="truncate font-mono text-xs text-[#c6cbd5]">{selectedFile.path}</span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-white/[0.06] px-2.5 text-xs text-[#c6cbd5] hover:bg-white/[0.12] hover:text-white"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-amber-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="max-h-[520px] overflow-auto p-4 font-mono text-xs leading-relaxed text-[#d4d9e2]">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
