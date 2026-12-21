export type BriefingMode = 'briefing' | 'verbatim' | 'dialogue';

export type GeminiVoice = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type DeliveryStyle = 'natural' | 'documentary' | 'broadcast' | 'storytelling';

export type BackgroundSound =
  | 'none'
  | 'studio-pad'
  | 'rain'
  | 'cafe'
  | 'lofi-pulse'
  | 'vinyl';

export interface DeveloperApiKeyRecord {
  id: string;
  ownerId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  revoked: boolean;
  createdAt: number;
  updatedAt: number;
}

export type BriefingCategory =
  | 'Tech & AI'
  | 'Research'
  | 'Business'
  | 'Culture'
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
  | 'tr-TR';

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
  durationSec: number;
  byteLength: number;
  coverUrl: string;
  createdAt: number;
  hasOfflineAudio: boolean;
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

export interface SynthesizeResponse {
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
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  byteLength: number;
}

export interface CookiePreferences {
  essential: true;
  preferences: boolean;
  analytics: boolean;
  consentTimestamp: number | null;
}

export interface OnboardingState {
  completed: boolean;
  referralSource: string;
  referralDetail?: string;
  preferredCategory?: BriefingCategory;
}
