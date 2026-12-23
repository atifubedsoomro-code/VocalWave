import type {
  BackgroundSound,
  DeliveryStyle,
  EmotionTag,
  GeminiVoice,
  LanguageCode,
} from '../types/briefing';

export interface CustomStudioPreset {
  id: string;
  name: string;
  voiceId: GeminiVoice;
  secondaryVoiceId: GeminiVoice;
  language: LanguageCode;
  deliveryStyle: DeliveryStyle;
  emotion: EmotionTag;
  stability: number;
  speed: number;
  pitch: number;
  backgroundSound: BackgroundSound;
  backgroundVolume: number;
  createdAt: number;
}

export interface PronunciationRule {
  id: string;
  find: string;
  replace: string;
}

const PRESETS_KEY = 'vw_custom_presets_v1';
const PRONUNCIATION_KEY = 'vw_pronunciations_v1';

export function loadCustomPresets(): CustomStudioPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: CustomStudioPreset[]): void {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage limits
  }
}

export function loadPronunciations(): PronunciationRule[] {
  try {
    const raw = localStorage.getItem(PRONUNCIATION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePronunciations(rules: PronunciationRule[]): void {
  try {
    localStorage.setItem(PRONUNCIATION_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyPronunciationRules(
  text: string,
  rules: PronunciationRule[]
): { text: string; replacedCount: number } {
  let result = text;
  let replacedCount = 0;

  for (const rule of rules) {
    const find = rule.find.trim();
    if (!find) continue;
    const isWordBoundarySafe = /^[a-zA-Z0-9]+$/.test(find);
    const pattern = isWordBoundarySafe
      ? new RegExp(`\\b${escapeRegExp(find)}\\b`, 'gi')
      : new RegExp(escapeRegExp(find), 'gi');
    const matches = result.match(pattern);
    if (matches && matches.length > 0) {
      replacedCount += matches.length;
      result = result.replace(pattern, rule.replace);
    }
  }

  return { text: result, replacedCount };
}

/**
 * Strips markdown formatting, bullet prefixes, and raw URLs from pasted articles.
 */
export function cleanPastedScript(raw: string): string {
  return raw
    // Convert markdown links [Label](https://...) -> Label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    // Remove bare URLs
    .replace(/https?:\/\/\S+/g, '')
    // Remove markdown headings and blockquotes
    .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, '')
    // Remove bold/italic/code wrappers
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:])/g, '$1$2')
    // Convert bullet prefixes to clean lines
    .replace(/^\s*[-*•●]\s+/gm, '')
    // Normalize horizontal rules to chapter separators
    .replace(/^\s*[-*_]{3,}\s*$/gm, '---')
    // Collapse excess spaces and blank lines
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ScriptChapter {
  index: number;
  title: string;
  text: string;
}

/**
 * Splits a script into logical chapters for batch ZIP MP3 downloads.
 */
export function splitScriptIntoChapters(raw: string): ScriptChapter[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // Explicit --- separators take highest priority
  let chunks: string[];
  if (/^\s*---\s*$/m.test(cleaned)) {
    chunks = cleaned
      .split(/^\s*---\s*$/m)
      .map((s) => s.trim())
      .filter((s) => s.length > 1);
  } else if (cleaned.includes('\n\n')) {
    chunks = cleaned
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter((s) => s.length > 1);
  } else {
    // Group sentences into ~320-char segments
    const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleaned];
    chunks = [];
    let current = '';
    for (const s of sentences) {
      const part = s.trim();
      if (!part) continue;
      if (current && (current + ' ' + part).length > 340) {
        chunks.push(current);
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    }
    if (current) chunks.push(current);
  }

  return chunks.map((text, i) => {
    const words = text
      .replace(/\[\d+(?:\.\d+)?s\]/gi, '')
      .replace(/<(?:breath|laugh|gasp|sigh|chuckle)>/gi, '')
      .replace(/\|([^|]+)\|/g, '$1')
      .trim()
      .split(/\s+/)
      .slice(0, 5);
    const label = words.join(' ').replace(/[^a-zA-Z0-9\s-]/g, '').trim() || `Chapter ${i + 1}`;
    return {
      index: i + 1,
      title: label,
      text,
    };
  });
}
