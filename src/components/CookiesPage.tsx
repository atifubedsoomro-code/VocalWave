import { useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import type { CookiePreferences } from '../types/briefing';
import { GlassButton } from './liquid-glass/glass-button';
import { Switch } from './liquid-glass/controls/Switch';

interface CookiesPageProps {
  cookies: CookiePreferences;
  onSaveCookies: (next: CookiePreferences) => void;
  onDone: () => void;
}

export function CookiesPage({ cookies, onSaveCookies, onDone }: CookiesPageProps) {
  const [preferences, setPreferences] = useState(cookies.preferences);
  const [analytics, setAnalytics] = useState(cookies.analytics);

  const handleSave = (prefsVal: boolean, analyticsVal: boolean) => {
    onSaveCookies({
      essential: true,
      preferences: prefsVal,
      analytics: analyticsVal,
      consentTimestamp: Date.now(),
    });
    onDone();
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-2 sm:py-4">
      <section className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-7">
        <div className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black text-white">
                <ShieldCheck className="size-5" />
              </div>
              <div>
                <h1 className="font-display text-lg sm:text-xl font-semibold text-white">
                  Cookies & Local Storage
                </h1>
                <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">
                  Simple, transparent control over what stays saved in your browser.
                </p>
              </div>
            </div>

            {cookies.consentTimestamp && (
              <span className="font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                Saved {new Date(cookies.consentTimestamp).toLocaleDateString()}
              </span>
            )}
          </div>

          <div className="divide-y divide-white/10">
            {/* Essential */}
            <div className="flex items-center justify-between gap-4 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white">
                  Essential Audio & Offline Storage
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Always active. Keeps your synthesized WAV audio tracks, active queue order, and saved offline playlists stored locally in IndexedDB so playback works even without internet.
                </p>
              </div>
              <Switch
                size="md"
                checked={true}
                disabled
                color="#ffffff"
                label="Always on"
                labelSide="left"
                theme="dark"
              />
            </div>

            {/* Preferences */}
            <div className="flex items-center justify-between gap-4 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white">
                  Playback & Voice Preferences
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Remembers your preferred playback speed, chosen narrator voice, language, and default briefing length between visits.
                </p>
              </div>
              <Switch
                size="md"
                checked={preferences}
                onChange={setPreferences}
                color="#ffffff"
                label={preferences ? 'Enabled' : 'Off'}
                labelSide="left"
                theme="dark"
              />
            </div>

            {/* Feedback / Referral */}
            <div className="flex items-center justify-between gap-4 py-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white">
                  Product Feedback & Referral Notes
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Stores your answer to &ldquo;Where did you hear about us?&rdquo; and preferred topic category locally so you never get asked twice.
                </p>
              </div>
              <Switch
                size="md"
                checked={analytics}
                onChange={setAnalytics}
                color="#ffffff"
                label={analytics ? 'Enabled' : 'Off'}
                labelSide="left"
                theme="dark"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-200 border border-white/15"
              onClick={() => handleSave(preferences, analytics)}
            >
              Save My Choices
            </GlassButton>

            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              icon={<Check />}
              iconPosition="start"
              onClick={() => handleSave(true, true)}
            >
              Accept All
            </GlassButton>
          </div>
        </div>
      </section>
    </div>
  );
}
