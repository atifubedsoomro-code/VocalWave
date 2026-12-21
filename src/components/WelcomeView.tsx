import { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { CATEGORY_OPTIONS, REFERRAL_OPTIONS } from '../data/presets';
import type {
  BriefingCategory,
  CookiePreferences,
  OnboardingState,
} from '../types/briefing';
import { Switch } from './liquid-glass/controls/Switch';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs } from './liquid-glass/glass-tabs';

interface WelcomeViewProps {
  initialState: OnboardingState;
  initialCookies: CookiePreferences;
  onComplete: (onboarding: OnboardingState, cookies: CookiePreferences) => void;
  onSkip: () => void;
}

export function WelcomeView({
  initialState,
  initialCookies,
  onComplete,
  onSkip,
}: WelcomeViewProps) {
  const [referralSource, setReferralSource] = useState<string>(
    initialState.referralSource || 'GitHub'
  );
  const [referralDetail, setReferralDetail] = useState<string>(
    initialState.referralDetail || ''
  );
  const [preferredCategory, setPreferredCategory] = useState<BriefingCategory>(
    initialState.preferredCategory || 'Tech & AI'
  );

  const [prefStorage, setPrefStorage] = useState<boolean>(initialCookies.preferences);
  const [feedbackStorage, setFeedbackStorage] = useState<boolean>(initialCookies.analytics);

  const referralOptions = REFERRAL_OPTIONS.map((r) => ({ value: r, label: r }));
  const categoryOptions = CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label }));

  const handleFinish = (acceptAll = false) => {
    onComplete(
      {
        completed: true,
        referralSource,
        referralDetail: referralDetail.trim(),
        preferredCategory,
      },
      {
        essential: true,
        preferences: acceptAll ? true : prefStorage,
        analytics: acceptAll ? true : feedbackStorage,
        consentTimestamp: Date.now(),
      }
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-4 sm:py-8">
      <div className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        <div className="flex flex-col gap-6">
          {/* Header with transparent PNG VocalWave logo */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/vocalwave-logo.png"
                alt="VocalWave soundwave mark"
                className="size-11 shrink-0 object-contain"
              />
              <div>
                <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
                  Welcome to VocalWave
                </h1>
                <p className="mt-0.5 text-sm text-zinc-400">
                  First-time setup · Turn articles and notes into clear audio playlists.
                </p>
              </div>
            </div>

            <GlassButton
              size="sm"
              material="tinted"
              className="bg-zinc-900 text-zinc-300 border border-white/12 shrink-0 whitespace-nowrap"
              onClick={onSkip}
            >
              Skip Setup
            </GlassButton>
          </div>

          {/* 3-Step Intro */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-y border-white/10 py-4">
            <div>
              <p className="font-mono text-xs text-zinc-500">01. Paste</p>
              <p className="mt-1 text-sm font-medium text-white">Drop in any text</p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Articles, study notes, or technical memos in 12 languages.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs text-zinc-500">02. Listen</p>
              <p className="mt-1 text-sm font-medium text-white">Pick voice & speed</p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Single narrator or two-host dialogue from 0.75× to 2.5×.
              </p>
            </div>
            <div>
              <p className="font-mono text-xs text-zinc-500">03. Go Offline</p>
              <p className="mt-1 text-sm font-medium text-white">Save & export</p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Reorder tracks, sync playlists, or export WAV, SRT & Markdown.
              </p>
            </div>
          </div>

          {/* Question 1: Where did you hear about us? */}
          <div className="flex flex-col gap-3">
            <GlassSelect
              label="Where did you hear about us?"
              value={referralSource}
              onValueChange={(v) => {
                if (v) setReferralSource(v);
              }}
              options={referralOptions}
              className="!w-full"
            />

            {referralSource === 'Other' && (
              <GlassInput
                size="md"
                material="tinted"
                className="w-full bg-zinc-900 text-white border border-white/15"
                value={referralDetail}
                onValueChange={setReferralDetail}
                placeholder="Tell us where you found VocalWave (optional)"
                clearLabel="Clear"
              />
            )}
          </div>

          {/* Question 2: Main Topic Category */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-white">
              What do you listen to most?
            </span>
            <div className="overflow-x-auto pb-1">
              <GlassTabs
                aria-label="Preferred topic category"
                size="md"
                value={preferredCategory}
                onValueChange={(v) => setPreferredCategory(v as BriefingCategory)}
                highlightClassName="bg-white text-black"
                className="bg-zinc-900/90 border border-white/12"
                options={categoryOptions}
              />
            </div>
          </div>

          {/* Built-in First-Time Cookies & Local Storage Consent */}
          <div className="rounded-xl border border-white/10 bg-black/70 p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <ShieldCheck className="size-4 text-zinc-300 shrink-0" />
              <span>Cookies & Offline Storage (First-Time Choice)</span>
            </div>

            <div className="divide-y divide-white/10 text-xs">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-zinc-200">Essential Offline Audio</p>
                  <p className="text-zinc-500">
                    Keeps generated WAV files and queue order in your browser. Always active.
                  </p>
                </div>
                <Switch
                  size="sm"
                  checked={true}
                  disabled
                  color="#ffffff"
                  theme="dark"
                  label="Required"
                  labelSide="left"
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-zinc-200">Voice & Speed Preferences</p>
                  <p className="text-zinc-500">
                    Remembers playback speed, narrator voice, and chosen language.
                  </p>
                </div>
                <Switch
                  size="sm"
                  checked={prefStorage}
                  onChange={setPrefStorage}
                  color="#ffffff"
                  theme="dark"
                  label={prefStorage ? 'On' : 'Off'}
                  labelSide="left"
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-2.5">
                <div className="min-w-0">
                  <p className="font-medium text-zinc-200">Referral & Category Memory</p>
                  <p className="text-zinc-500">
                    Saves your setup choices so we never ask again on future visits.
                  </p>
                </div>
                <Switch
                  size="sm"
                  checked={feedbackStorage}
                  onChange={setFeedbackStorage}
                  color="#ffffff"
                  theme="dark"
                  label={feedbackStorage ? 'On' : 'Off'}
                  labelSide="left"
                />
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <GlassButton
              size="md"
              material="tinted"
              className="bg-zinc-900 text-zinc-200 border border-white/15"
              onClick={() => handleFinish(false)}
            >
              Save My Choices
            </GlassButton>

            <GlassButton
              size="lg"
              material="tinted"
              className="bg-white text-black"
              icon={<ArrowRight />}
              iconPosition="end"
              onClick={() => handleFinish(true)}
            >
              Accept & Enter VocalWave
            </GlassButton>
          </div>
        </div>
      </div>
    </div>
  );
}
