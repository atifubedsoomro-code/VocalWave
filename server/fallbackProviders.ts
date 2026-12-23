import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface FallbackTurn {
  speaker: string;
  line: string;
}

const WEILNET_VOICE_MAP: Record<string, Record<string, string>> = {
  'en-US': {
    Kore: 'en_female_emotional',
    Zephyr: 'en_us_002',
    Puck: 'en_male_cody',
    Charon: 'en_male_narration',
    Fenrir: 'en_us_010',
  },
  'en-GB': {
    Kore: 'en_uk_001',
    Zephyr: 'en_uk_001',
    Puck: 'en_uk_003',
    Charon: 'en_uk_003',
    Fenrir: 'en_uk_003',
  },
  'es-ES': {
    Kore: 'es_002',
    Zephyr: 'es_002',
    Puck: 'es_mx_002',
    Charon: 'es_mx_002',
    Fenrir: 'es_mx_002',
  },
  'fr-FR': {
    Kore: 'fr_001',
    Zephyr: 'fr_001',
    Puck: 'fr_002',
    Charon: 'fr_002',
    Fenrir: 'fr_002',
  },
  'de-DE': {
    Kore: 'de_001',
    Zephyr: 'de_001',
    Puck: 'de_002',
    Charon: 'de_002',
    Fenrir: 'de_002',
  },
  'ja-JP': {
    Kore: 'jp_001',
    Zephyr: 'jp_003',
    Puck: 'jp_006',
    Charon: 'jp_006',
    Fenrir: 'jp_005',
  },
  'ko-KR': {
    Kore: 'kr_002',
    Zephyr: 'kr_003',
    Puck: 'kr_004',
    Charon: 'kr_004',
    Fenrir: 'kr_004',
  },
  'pt-BR': {
    Kore: 'br_003',
    Zephyr: 'br_001',
    Puck: 'br_005',
    Charon: 'br_005',
    Fenrir: 'br_005',
  },
};

const GOOGLE_TRANSLATE_LANG: Record<string, string> = {
  'en-US': 'en',
  'en-GB': 'en',
  'es-ES': 'es',
  'fr-FR': 'fr',
  'de-DE': 'de',
  'ja-JP': 'ja',
  'ko-KR': 'ko',
  'pt-BR': 'pt',
  'it-IT': 'it',
  'hi-IN': 'hi',
  'ar-XA': 'ar',
  'tr-TR': 'tr',
  'ur-PK': 'ur',
};

function stripVocalMarkupForFallback(text: string): string {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|([^|]+)\|/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTextIntoChunks(text: string, maxChars: number): string[] {
  const cleaned = stripVocalMarkupForFallback(text);
  if (!cleaned) return [];

  const sentences = cleaned.split(/(?<=[.!?。！？۔؟\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = trimmed.split(/\s+/);
      let piece = '';
      for (const word of words) {
        if ((piece + ' ' + word).trim().length > maxChars) {
          if (piece) chunks.push(piece);
          piece = word.slice(0, maxChars);
        } else {
          piece = (piece + ' ' + word).trim();
        }
      }
      if (piece) chunks.push(piece);
      continue;
    }

    if ((current + ' ' + trimmed).trim().length > maxChars) {
      if (current) chunks.push(current);
      current = trimmed;
    } else {
      current = (current + ' ' + trimmed).trim();
    }
  }

  if (current) chunks.push(current);
  return chunks.slice(0, 40);
}

/**
 * Free internet text completion fallback using Pollinations public OpenAI-compatible API,
 * followed by deterministic local extraction if remote text APIs are unreachable.
 */
export async function generateScriptWithFreeFallback(
  systemInstruction: string,
  prompt: string
): Promise<string | null> {
  try {
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: 'openai',
        messages: [
          ...(systemInstruction ? [{ role: 'system', content: systemInstruction }] : []),
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(14000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data?.choices?.[0]?.message?.content?.trim();
    return content || null;
  } catch {
    return null;
  }
}

export function buildDeterministicFallbackScript(
  sourceText: string,
  mode: 'briefing' | 'verbatim' | 'dialogue',
  approxWords: number
): string {
  const sentences = sourceText
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?。！？])\s+/)
    .filter(Boolean);

  const first = sentences[0] || sourceText.slice(0, 120);
  const titleWords = first.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).slice(0, 6).join(' ');
  const summary = sentences.slice(0, 2).join(' ').slice(0, 220) || first;

  const targetCharLimit = Math.max(240, approxWords * 6);
  let body = '';
  for (const s of sentences) {
    if ((body + ' ' + s).length > targetCharLimit && body.length > 120) break;
    body = (body + ' ' + s).trim();
  }
  if (!body) body = sourceText.slice(0, targetCharLimit);

  const takeaways = sentences
    .slice(0, 3)
    .map((s) => `- ${s.slice(0, 120)}`)
    .join('\n');

  if (mode === 'dialogue') {
    const mid = Math.max(1, Math.ceil(sentences.length / 2));
    const turnA = sentences.slice(0, mid).join(' ').slice(0, 420) || body;
    const turnB =
      sentences.slice(mid).join(' ').slice(0, 420) ||
      'That summarizes the essential points clearly for today.';
    return `TITLE: ${titleWords || 'Audio Briefing'}\nSUMMARY: ${summary}\nTAKEAWAYS:\n${takeaways}\nDIALOGUE:\nElena: ${turnA}\nMarcus: ${turnB}`;
  }

  return `TITLE: ${titleWords || 'Audio Briefing'}\nSUMMARY: ${summary}\nTAKEAWAYS:\n${takeaways}\nSCRIPT:\n${body}`;
}

async function fetchWeilnetMp3(text: string, language: string, voice: string): Promise<Buffer | null> {
  const voiceBucket = WEILNET_VOICE_MAP[language];
  if (!voiceBucket) return null;
  const voiceId = voiceBucket[voice] || voiceBucket.Kore;
  if (!voiceId) return null;

  try {
    const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'VocalWave-Studio/1.0',
      },
      body: JSON.stringify({ text, voice: voiceId }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { success?: boolean; data?: string };
    if (!json?.success || !json.data) return null;
    const buf = Buffer.from(json.data, 'base64');
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

async function fetchGoogleTranslateMp3(text: string, language: string): Promise<Buffer | null> {
  const tl = GOOGLE_TRANSLATE_LANG[language];
  if (!tl) return null;
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
    tl
  )}&q=${encodeURIComponent(text)}`;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

async function synthesizeSegmentMp3(
  chunk: string,
  language: string,
  voice: string
): Promise<Buffer | null> {
  const weilnet = await fetchWeilnetMp3(chunk, language, voice);
  if (weilnet) return weilnet;
  return fetchGoogleTranslateMp3(chunk, language);
}

async function convertMp3BuffersToWavBase64(mp3Buffers: Buffer[]): Promise<string> {
  if (mp3Buffers.length === 0) {
    throw new Error('No audio buffers returned by fallback voice services.');
  }

  const workDir = path.join(os.tmpdir(), `vw_tts_${crypto.randomUUID()}`);
  await fs.mkdir(workDir, { recursive: true });

  try {
    const wavChunkPaths: string[] = [];
    for (let i = 0; i < mp3Buffers.length; i++) {
      const mp3Path = path.join(workDir, `part_${i}.mp3`);
      const wavPath = path.join(workDir, `part_${i}.wav`);
      await fs.writeFile(mp3Path, mp3Buffers[i]);
      await execFileAsync('ffmpeg', [
        '-y',
        '-i',
        mp3Path,
        '-ar',
        '24000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        wavPath,
      ]);
      wavChunkPaths.push(wavPath);
    }

    if (wavChunkPaths.length === 1) {
      const singleWav = await fs.readFile(wavChunkPaths[0]);
      return singleWav.toString('base64');
    }

    const concatListPath = path.join(workDir, 'concat.txt');
    const concatContent = wavChunkPaths
      .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
      .join('\n');
    await fs.writeFile(concatListPath, concatContent, 'utf8');

    const finalWavPath = path.join(workDir, 'combined.wav');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      finalWavPath,
    ]);

    const finalBuf = await fs.readFile(finalWavPath);
    return finalBuf.toString('base64');
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function synthesizeWeilnetWav(
  text: string,
  language: string,
  voice: string
): Promise<string> {
  const chunks = splitTextIntoChunks(text, 175);
  if (chunks.length === 0) throw new Error('Empty script text.');
  const mp3Buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const buf = await fetchWeilnetMp3(chunk, language, voice);
    if (!buf) throw new Error('Backup engine failed on a script part.');
    mp3Buffers.push(buf);
  }
  return convertMp3BuffersToWavBase64(mp3Buffers);
}

export async function synthesizeGoogleTranslateWav(
  text: string,
  language: string
): Promise<string> {
  const chunks = splitTextIntoChunks(text, 175);
  if (chunks.length === 0) throw new Error('Empty script text.');
  const mp3Buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const buf = await fetchGoogleTranslateMp3(chunk, language);
    if (!buf) throw new Error('Backup engine failed on a script part.');
    mp3Buffers.push(buf);
  }
  return convertMp3BuffersToWavBase64(mp3Buffers);
}

export async function synthesizeSpeechWithFreeFallback(
  text: string,
  language: string,
  voice: string
): Promise<string> {
  const chunks = splitTextIntoChunks(text, 175);
  if (chunks.length === 0) {
    throw new Error('Nothing speakable in input text.');
  }

  const mp3Buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const buf = await synthesizeSegmentMp3(chunk, language, voice);
    if (!buf) {
      throw new Error('Voice engine failed on a script part.');
    }
    mp3Buffers.push(buf);
  }

  return convertMp3BuffersToWavBase64(mp3Buffers);
}

export async function synthesizeDialogueWithFreeFallback(
  turns: FallbackTurn[],
  language: string,
  primaryVoice: string,
  secondaryVoice: string
): Promise<string> {
  const mp3Buffers: Buffer[] = [];

  for (const turn of turns.slice(0, 12)) {
    const turnVoice = turn.speaker === 'Marcus' ? secondaryVoice : primaryVoice;
    const chunks = splitTextIntoChunks(turn.line, 175);
    for (const chunk of chunks) {
      const buf = await synthesizeSegmentMp3(chunk, language, turnVoice);
      if (!buf) {
        throw new Error('Voice engine failed on a podcast line part.');
      }
      mp3Buffers.push(buf);
    }
  }

  return convertMp3BuffersToWavBase64(mp3Buffers);
}
