import { useState } from 'react';
import { Download, MonitorSmartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { toast } from './liquid-glass/glass-toast';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        toast.success('VocalWave installed', {
          description: 'Launch it anytime from your home screen or dock.',
        });
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Download App"
        title="Install VocalWave on this device"
        className="vw-btn-sheen inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="size-3.5 shrink-0" />
        <span className="hidden @[480px]:inline">Download App</span>
      </button>

      {guideOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Download VocalWave App"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="vw-glass w-full max-w-sm rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white">
                  <MonitorSmartphone className="size-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    Download VocalWave
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Runs standalone with local offline storage
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="flex size-7 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-white/30 hover:text-white"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/40 p-3.5 text-xs text-zinc-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-[10px] text-zinc-500 mt-0.5">01</span>
                  <span>
                    Tap the <strong className="text-white inline-flex items-center gap-1"><Share className="size-3" /> Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-[10px] text-zinc-500 mt-0.5">02</span>
                  <span>
                    Scroll down and select <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/40 p-3.5 text-xs text-zinc-300 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-[10px] text-zinc-500 mt-0.5">01</span>
                  <span>
                    Open your browser&apos;s menu or look for the <strong className="text-white">Install</strong> icon in the address bar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-[10px] text-zinc-500 mt-0.5">02</span>
                  <span>
                    Choose <strong className="text-white">Install VocalWave</strong> (or <strong className="text-white">Add to Dock</strong> on Safari).
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="w-full rounded-xl bg-white py-2 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
