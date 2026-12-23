import type { BackgroundSoundId } from '../../shared/ambientSynth';

export type BriefingMode = 'verbatim' | 'briefing' | 'dialogue';

export type GeminiVoice = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr' | 'Elena';

export type DeliveryStyle = 'natural' | 'documentary' | 'broadcast' | 'storytelling';

export type PurposePresetId =
  | 'youtube'
  | 'commercial'
  | 'podcast'
  | 'audiobook'
  | 'tutorial'
  | 'news'
  | 'dramatic';

export type EmotionTag = 'calm' | 'energetic' | 'whisper' | 'urgent' | 'professional';

export type BackgroundSound = BackgroundSoundId;

export type BriefingCategory =
  | 'YouTube'
  | 'Commercial'
  | 'Podcast'
  | 'Audiobook'
  | 'Tutorial'
  | 'News'
  | 'Notes';

export type LanguageCode =
  | 'en-US'
  | 'en-GB'
  | 'es-ES'
  | 'fr-FR'
  | 'de-DE'
  | 'ja-JP'
  | 'ko-KR'
  | 'pt-BR'
  | 'it-IT'
  | 'hi-IN'
  | 'ar-XA'
  | 'tr-TR'
  | 'ur-PK';

export interface VoiceProfile {
  id: GeminiVoice;
  name: string;
  gender: 'Female' | 'Male';
  age: 'Young Adult' | 'Adult' | 'Mature';
  accent: string;
  languageCode: LanguageCode;
  tone: string;
  description: string;
  demoUrl: string;
  sampleLine: string;
}

export interface PurposePreset {
  id: PurposePresetId;
  label: string;
  category: BriefingCategory;
  deliveryStyle: DeliveryStyle;
  emotion: EmotionTag;
  stability: number;
  speed: number;
  pitch: number;
  sampleScript: string;
}

export interface DialogueTurn {
  speaker: string;
  line: string;
}

export interface BriefingTrack {
  id: string;
  title: string;
  summary: string;
  keyTakeaways: string[];
  scriptText: string;
  turns?: DialogueTurn[];
  mode: BriefingMode;
  voice: GeminiVoice;
  secondaryVoice?: GeminiVoice;
  language: LanguageCode;
  category: BriefingCategory;
  emotion?: EmotionTag;
  deliveryStyle?: DeliveryStyle;
  purpose?: PurposePresetId;
  speed?: number;
  pitch?: number;
  backgroundSound?: BackgroundSound;
  backgroundVolume?: number;
  providerUsed?: string;
  usedBrowserFallback?: boolean;
  mimeType?: string;
  durationSec: number;
  byteLength: number;
  coverUrl: string;
  createdAt: number;
  hasOfflineAudio: boolean;
  lineAudioIds?: string[];
  customBgAudioId?: string;
  customBgName?: string;
}

export interface SavedOfflinePlaylist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: BriefingTrack[];
  totalDurationSec: number;
  totalBytes: number;
}

export type CaptionStylePreset =
  | 'clean'
  | 'bold-pop'
  | 'karaoke'
  | 'neon-outline'
  | 'boxed';

export interface CaptionBlock {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface CookiePreferences {
  essential: true;
  preferences: boolean;
  analytics: boolean;
  consentTimestamp: number | null;
}

export interface OnboardingState {
  completed: boolean;
  userName?: string;
  referralSource: string;
  referralDetail?: string;
  preferredCategory?: BriefingCategory;
}
