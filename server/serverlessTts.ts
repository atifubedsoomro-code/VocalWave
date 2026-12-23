export const WEILNET_VOICE_MAP: Record<string, Record<string, string>> = {
  'en-US': {
    Kore: 'en_us_001',
    Zephyr: 'en_us_002',
    Puck: 'en_us_006',
    Charon: 'en_us_007',
    Fenrir: 'en_us_009',
    Elena: 'en_us_001',
  },
  'en-GB': {
    Kore: 'en_uk_001',
    Zephyr: 'en_uk_001',
    Puck: 'en_uk_003',
    Charon: 'en_uk_003',
    Fenrir: 'en_uk_003',
    Elena: 'en_uk_001',
  },
  'es-ES': {
    Kore: 'es_002',
    Zephyr: 'es_002',
    Puck: 'es_mx_002',
    Charon: 'es_mx_002',
    Fenrir: 'es_mx_002',
    Elena: 'es_002',
  },
  'fr-FR': {
    Kore: 'fr_001',
    Zephyr: 'fr_001',
    Puck: 'fr_002',
    Charon: 'fr_002',
    Fenrir: 'fr_002',
    Elena: 'fr_001',
  },
  'de-DE': {
    Kore: 'de_001',
    Zephyr: 'de_001',
    Puck: 'de_002',
    Charon: 'de_002',
    Fenrir: 'de_002',
    Elena: 'de_001',
  },
  'ja-JP': {
    Kore: 'jp_001',
    Zephyr: 'jp_003',
    Puck: 'jp_006',
    Charon: 'jp_006',
    Fenrir: 'jp_005',
    Elena: 'jp_001',
  },
  'ko-KR': {
    Kore: 'kr_002',
    Zephyr: 'kr_003',
    Puck: 'kr_004',
    Charon: 'kr_004',
    Fenrir: 'kr_004',
    Elena: 'kr_002',
  },
  'pt-BR': {
    Kore: 'br_003',
    Zephyr: 'br_001',
    Puck: 'br_005',
    Charon: 'br_005',
    Fenrir: 'br_005',
    Elena: 'br_003',
  },
};

export const GOOGLE_TRANSLATE_LANG: Record<string, string> = {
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

export function parseJsonBody(rawBody: unknown): Record<string, unknown> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
}

export function cleanSpeechForServerless(raw: string): string {
  return raw
    .replace(/\[0\.5s\]/gi, ', ')
    .replace(/\[1s\]/gi, '... ')
    .replace(/\[(\d+(?:\.\d+)?)s\]/gi, '... ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\|([^|]+)\|/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitSpeechChunks(text: string, maxChars = 175, maxChunks = 40): string[] {
  const cleaned = cleanSpeechForServerless(text);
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
  return chunks.slice(0, maxChunks);
}

function stripMp3MetadataTags(buf: Buffer, stripLeadingId3: boolean): Buffer {
  let start = 0;
  let end = buf.length;

  if (stripLeadingId3 && buf.length > 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    const headerTotal = 10 + size;
    if (headerTotal < end) {
      start = headerTotal;
    }
  }

  if (end - start > 128 && buf.toString('ascii', end - 128, end - 125) === 'TAG') {
    end -= 128;
  }

  return start === 0 && end === buf.length ? buf : buf.subarray(start, end);
}

export function concatMp3Chunks(buffers: Buffer[]): Buffer {
  if (buffers.length === 1) return buffers[0];
  const cleaned = buffers.map((buf, idx) => stripMp3MetadataTags(buf, idx > 0));
  return Buffer.concat(cleaned);
}

async function fetchSingleWeilnetMp3(chunk: string, voiceId: string): Promise<Buffer | null> {
  try {
    const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'VocalWave-Studio/1.0',
      },
      body: JSON.stringify({ text: chunk, voice: voiceId }),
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

export async function synthesizeWeilnetMp3Buffer(
  text: string,
  language: string,
  voice: string
): Promise<Buffer | null> {
  const bucket = WEILNET_VOICE_MAP[language];
  if (!bucket) return null;
  const voiceId = bucket[voice] || bucket.Kore;
  if (!voiceId) return null;

  const chunks = splitSpeechChunks(text, 180, 40);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const part = await fetchSingleWeilnetMp3(chunk, voiceId);
    if (!part) return null;
    buffers.push(part);
  }
  return buffers.length > 0 ? concatMp3Chunks(buffers) : null;
}

async function fetchSingleTranslateMp3(chunk: string, tl: string): Promise<Buffer | null> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
    tl
  )}&q=${encodeURIComponent(chunk)}`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 256 ? buf : null;
  } catch {
    return null;
  }
}

export async function synthesizeGoogleTranslateMp3Buffer(
  text: string,
  language: string
): Promise<Buffer | null> {
  const tl = GOOGLE_TRANSLATE_LANG[language];
  if (!tl) return null;
  const chunks = splitSpeechChunks(text, 175, 40);
  if (chunks.length === 0) return null;

  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const part = await fetchSingleTranslateMp3(chunk, tl);
    if (!part) return null;
    buffers.push(part);
  }
  return buffers.length > 0 ? concatMp3Chunks(buffers) : null;
}
