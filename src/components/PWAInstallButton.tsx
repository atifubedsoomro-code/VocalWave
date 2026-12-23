import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MonitorSmartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { toast } from './liquid-glass/glass-toast';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (!guideOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setGuideOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [guideOpen]);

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
        className="vw-btn-sheen inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/[0.06] px-3 text-xs font-medium text-zinc-100 hover:border-white/45 hover:text-white transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="size-4 shrink-0" />
        <span className="hidden @[560px]:inline">Download App</span>
      </button>

      {guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Download VocalWave App"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
            onClick={() => setGuideOpen(false)}
          >
            <div
              className="vw-glass w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-white/20 bg-[#0d0d12]/98 p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white">
                    <MonitorSmartphone className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-semibold text-white">
                      Download VocalWave
                    </h2>
                    <p className="text-xs text-zinc-300">
                      Runs standalone and saves clips on your device
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  aria-label="Close install instructions"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/15 text-zinc-300 hover:border-white/40 hover:text-white transition-colors"
                >
                  <X className="size-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/40 p-3.5 text-xs text-zinc-200 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-zinc-400 mt-0.5 shrink-0">01</span>
                    <span>
                      Tap the{' '}
                      <strong className="text-white inline-flex items-center gap-1 align-middle">
                        <Share className="size-3.5" /> Share
                      </strong>{' '}
                      button in Safari&apos;s toolbar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-zinc-400 mt-0.5 shrink-0">02</span>
                    <span>
                      Scroll down and select <strong className="text-white">Add to Home Screen</strong>.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 rounded-xl border border-white/10 bg-black/40 p-3.5 text-xs text-zinc-200 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-zinc-400 mt-0.5 shrink-0">01</span>
                    <span>
                      Open your browser&apos;s menu or look for the{' '}
                      <strong className="text-white">Install</strong> icon in the address bar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-zinc-400 mt-0.5 shrink-0">02</span>
                    <span>
                      Choose <strong className="text-white">Install VocalWave</strong> (or{' '}
                      <strong className="text-white">Add to Dock</strong> on Safari).
                    </span>
                  </li>
                </ol>
              )}

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="min-h-[44px] w-full rounded-xl bg-white py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
