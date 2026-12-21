import type {
  BackgroundSound,
  BriefingCategory,
  DeliveryStyle,
  GeminiVoice,
  LanguageCode,
} from '../types/briefing';

export const LANGUAGE_OPTIONS: { value: LanguageCode; label: string; nativeName: string }[] = [
  { value: 'en-US', label: 'English (US)', nativeName: 'English' },
  { value: 'en-GB', label: 'English (UK)', nativeName: 'English UK' },
  { value: 'es-ES', label: 'Spanish', nativeName: 'Español' },
  { value: 'fr-FR', label: 'French', nativeName: 'Français' },
  { value: 'de-DE', label: 'German', nativeName: 'Deutsch' },
  { value: 'ja-JP', label: 'Japanese', nativeName: '日本語' },
  { value: 'ko-KR', label: 'Korean', nativeName: '한국어' },
  { value: 'pt-BR', label: 'Portuguese', nativeName: 'Português' },
  { value: 'it-IT', label: 'Italian', nativeName: 'Italiano' },
  { value: 'hi-IN', label: 'Hindi', nativeName: 'हिन्दी' },
  { value: 'ar-XA', label: 'Arabic', nativeName: 'العربية' },
  { value: 'tr-TR', label: 'Turkish', nativeName: 'Türkçe' },
];

export const CATEGORY_OPTIONS: { value: BriefingCategory; label: string }[] = [
  { value: 'Tech & AI', label: 'Tech & AI' },
  { value: 'Research', label: 'Research' },
  { value: 'Business', label: 'Business' },
  { value: 'Culture', label: 'Culture' },
  { value: 'Notes', label: 'Notes' },
];

export const DELIVERY_STYLE_OPTIONS: { value: DeliveryStyle; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'documentary', label: 'Documentary' },
  { value: 'broadcast', label: 'Broadcast' },
  { value: 'storytelling', label: 'Storytelling' },
];

export const BACKGROUND_SOUND_OPTIONS: {
  value: BackgroundSound;
  label: string;
  description: string;
}[] = [
  { value: 'none', label: 'None (Pure Voice)', description: 'Clean studio speech with zero background' },
  { value: 'studio-pad', label: 'Warm Studio Pad', description: 'Soft ambient chord pad for voiceovers & ads' },
  { value: 'rain', label: 'Soft Rain', description: 'Gentle acoustic rain bed for stories & focus' },
  { value: 'cafe', label: 'Coffeehouse Ambience', description: 'Subtle warm room hush behind speech' },
  { value: 'lofi-pulse', label: 'Minimal Pulse', description: 'Calm atmospheric pulse for tech & YouTube' },
  { value: 'vinyl', label: 'Warm Vinyl', description: 'Cozy analog tape & vinyl crackle texture' },
];

export const REFERRAL_OPTIONS = [
  'GitHub',
  'X / Twitter',
  'YouTube',
  'Friend or Colleague',
  'Search Engine',
  'Community Forum',
  'Other',
] as const;

export const VOICE_OPTIONS: { value: GeminiVoice; label: string; description: string }[] = [
  { value: 'Kore', label: 'Kore', description: 'Warm Studio · Balanced, articulate narrator' },
  { value: 'Puck', label: 'Puck', description: 'Conversational · Upbeat pacing for transit' },
  { value: 'Charon', label: 'Charon', description: 'Documentary · Deep, measured research tone' },
  { value: 'Zephyr', label: 'Zephyr', description: 'Crisp & Light · Effortless essay reading' },
  { value: 'Fenrir', label: 'Fenrir', description: 'Analyst · Grounded, confident delivery' },
];
