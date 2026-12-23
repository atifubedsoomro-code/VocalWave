import { useRef, useState, type ChangeEvent } from 'react';
import { Download, RotateCcw, Trash2, Upload, User, X } from 'lucide-react';
import {
  BACKGROUND_SOUND_OPTIONS,
  DELIVERY_STYLE_OPTIONS,
  EMOTION_OPTIONS,
  LANGUAGE_OPTIONS,
  VOICE_CATALOG,
} from '../data/presets';
import { formatBytes, type PlayerLayout, type UserPrefs } from '../lib/offlineDb';
import { LoadingWaveInline } from './LoadingWave';
import type {
  BackgroundSound,
  DeliveryStyle,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
  OnboardingState,
} from '../types/briefing';

interface StudioSettingsPanelProps {
  open: boolean;
  overWebGL?: boolean;
  prefs: UserPrefs;
  onboarding: OnboardingState;
  trackCount: number;
  totalOfflineBytes: number;
  playerLayout?: PlayerLayout;
  hasTrack?: boolean;
  onClose: () => void;
  onUpdatePrefs: (patch: Partial<UserPrefs>) => void;
  onUpdateOnboarding: (patch: Partial<OnboardingState>) => void;
  onReplayWelcome: () => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<void>;
  onClearAllTracks: () => void;
}

const REFERRAL_SOURCES = [
  'YouTube',
  'Instagram',
  'TikTok',
  'LinkedIn',
  'X (Twitter)',
  'Google Search',
  'Friend / Word of Mouth',
  'Other',
];

export function StudioSettingsPanel({
  open,
  overWebGL,
  prefs,
  onboarding,
  trackCount,
  totalOfflineBytes,
  playerLayout = 'center',
  hasTrack = false,
  onClose,
  onUpdatePrefs,
  onUpdateOnboarding,
  onReplayWelcome,
  onExportBackup,
  onImportBackup,
  onClearAllTracks,
}: StudioSettingsPanelProps) {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleExportClick = async () => {
    setExporting(true);
    try {
      await onExportBackup();
    } finally {
      setExporting(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      await onImportBackup(file);
    } finally {
      setImporting(false);
    }
  };

  // Reserve room below Studio Settings so it never collides with the bottom/corner player
  const bottomReserveClass = hasTrack
    ? playerLayout === 'corner'
      ? 'max-h-[calc(100dvh-14.5rem)]'
      : 'max-h-[calc(100dvh-14rem)]'
    : 'max-h-[calc(100dvh-9.5rem)]';

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[44] bg-black/25"
      />
      <div
        role="dialog"
        aria-label="Studio settings"
        className={`${
          overWebGL ? 'vw-glass-stage' : 'vw-glass'
        } cadence-scroll absolute top-16 right-4 z-[45] w-[min(92vw,340px)] ${bottomReserveClass} overflow-y-auto rounded-2xl p-4 pt-0 shadow-2xl space-y-4`}
      >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleFileChange}
      />

      <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between border-b border-white/10 bg-[#0d0d11]/90 px-4 py-3 backdrop-blur-md">
        <h2 className="text-xs font-mono uppercase tracking-wider text-white">
          Studio Settings
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:border-white/30"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Personal Profile (100% Local-First) */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-white">
          <User className="size-3.5" />
          <span>Personal Profile</span>
        </div>

        <label className="block text-xs space-y-1">
          <span className="text-zinc-300">Display Name</span>
          <input
            type="text"
            value={onboarding.userName || ''}
            onChange={(e) => onUpdateOnboarding({ userName: e.target.value })}
            placeholder="Your name"
            className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/40"
          />
        </label>

        <label className="block text-xs space-y-1">
          <span className="text-zinc-300">Heard About VocalWave On</span>
          <select
            value={onboarding.referralSource || 'YouTube'}
            onChange={(e) => onUpdateOnboarding({ referralSource: e.target.value })}
            className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-xs text-white outline-none focus:border-white/40"
          >
            {REFERRAL_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Personalized Studio Defaults */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2.5">
        <p className="text-xs font-medium text-white">Default Studio Preferences</p>

        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs space-y-1">
            <span className="text-zinc-300">Default Voice</span>
            <select
              value={prefs.voice}
              onChange={(e) => onUpdatePrefs({ voice: e.target.value as GeminiVoice })}
              className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-2 text-xs text-white outline-none"
            >
              {VOICE_CATALOG.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs space-y-1">
            <span className="text-zinc-300">Co-Host Voice</span>
            <select
              value={prefs.secondaryVoice}
              onChange={(e) => onUpdatePrefs({ secondaryVoice: e.target.value as GeminiVoice })}
              className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-2 text-xs text-white outline-none"
            >
              {VOICE_CATALOG.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs space-y-1">
            <span className="text-zinc-300">Language</span>
            <select
              value={prefs.language}
              onChange={(e) => onUpdatePrefs({ language: e.target.value as LanguageCode })}
              className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-2 text-xs text-white outline-none"
            >
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs space-y-1">
            <span className="text-zinc-300">Emotion</span>
            <select
              value={prefs.emotion}
              onChange={(e) => onUpdatePrefs({ emotion: e.target.value as EmotionTag })}
              className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-2 text-xs text-white outline-none"
            >
              {EMOTION_OPTIONS.map((em) => (
                <option key={em.value} value={em.value}>
                  {em.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block text-xs space-y-1">
          <span className="text-zinc-300">Delivery Style</span>
          <select
            value={prefs.deliveryStyle}
            onChange={(e) => onUpdatePrefs({ deliveryStyle: e.target.value as DeliveryStyle })}
            className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-xs text-white outline-none"
          >
            {DELIVERY_STYLE_OPTIONS.map((ds) => (
              <option key={ds.value} value={ds.value}>
                {ds.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs space-y-1">
          <span className="text-zinc-300">Default Background Sound</span>
          <select
            value={prefs.backgroundSound}
            onChange={(e) => onUpdatePrefs({ backgroundSound: e.target.value as BackgroundSound })}
            className="min-h-[44px] w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-2 text-xs text-white outline-none"
          >
            {BACKGROUND_SOUND_OPTIONS.map((bg) => (
              <option key={bg.value} value={bg.value}>
                {bg.label}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300">Default Stability</span>
            <span className="font-mono text-white">{prefs.stability}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={prefs.stability}
            onChange={(e) => onUpdatePrefs({ stability: Number(e.target.value) })}
            className="w-full accent-white h-1.5"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300">Default Playback Speed</span>
            <span className="font-mono text-white">{prefs.speed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.75}
            max={2}
            step={0.05}
            value={prefs.speed}
            onChange={(e) => onUpdatePrefs({ speed: Number(e.target.value) })}
            aria-label="Default playback speed"
            className="w-full accent-white h-1.5"
          />
        </div>

        <div className="space-y-1.5 pt-0.5">
          <span className="block text-xs text-zinc-300">Player Position</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'center', label: 'Bottom Center' },
                { id: 'corner', label: 'Right Corner' },
              ] as { id: PlayerLayout; label: string }[]
            ).map((opt) => {
              const active = (prefs.playerLayout || 'center') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdatePrefs({ playerLayout: opt.id })}
                  className={`min-h-[44px] rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-white bg-white text-black'
                      : 'border-[#27272a] bg-[#09090b] text-zinc-200 hover:border-white/40 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Local Library Storage & JSON Backup/Restore */}
      <div className="rounded-xl border border-[#27272a] bg-[#09090b] p-3 text-xs space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-zinc-300">Local Storage</span>
          <span className="font-mono text-white">{formatBytes(totalOfflineBytes)}</span>
        </div>
        <p className="text-xs text-zinc-300">
          {trackCount} clip{trackCount === 1 ? '' : 's'} saved privately on this device. Export a
          JSON backup to move settings &amp; clips between devices.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportClick}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] py-2 text-xs font-medium text-white hover:border-white/40 disabled:opacity-60"
          >
            {exporting ? <LoadingWaveInline tone="light" /> : <Download className="size-3.5" />}
            {exporting ? 'Exporting...' : 'Export Backup'}
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] py-2 text-xs font-medium text-white hover:border-white/40 disabled:opacity-60"
          >
            {importing ? <LoadingWaveInline tone="light" /> : <Upload className="size-3.5" />}
            {importing ? 'Importing...' : 'Import Backup'}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <button
          type="button"
          onClick={onReplayWelcome}
          className="vw-btn-sheen inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] py-2 text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
        >
          <RotateCcw className="size-3.5" />
          Replay Welcome Setup
        </button>

        {trackCount > 0 && (
          <button
            type="button"
            onClick={onClearAllTracks}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#27272a] py-2 text-xs font-medium text-zinc-200 hover:border-red-500/40 hover:text-red-300 transition-colors"
          >
            <Trash2 className="size-3.5" />
            Clear Saved Audio
          </button>
        )}
      </div>
    </div>
    </>
  );
}
