import { GoogleGenAI } from '@google/genai';
import { LANGUAGE_NAMES } from './_lib/audioCore.js';
import {
  enforceApiGuard,
  parseJsonBody,
  sanitizeFailureReason,
  type ServerlessReqLike,
  type ServerlessResLike,
} from './_lib/security.js';

export const maxDuration = 30;

function deterministicPolish(raw: string, mode: 'solo' | 'dialogue'): string {
  const cleaned = raw
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\n{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = cleaned
    .split(/(?<=[.!?۔؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return raw.trim();

  if (mode === 'dialogue') {
    const turns = sentences.slice(0, 10).map((s, idx) => {
      const speaker = idx % 2 === 0 ? 'Elena' : 'Marcus';
      const normalized = /[.!?۔؟]$/.test(s) ? s : `${s}.`;
      return `${speaker}: ${normalized}`;
    });
    return turns.join('\n\n');
  }

  return sentences
    .map((s, idx) => {
      const normalized = /[.!?۔؟]$/.test(s) ? s : `${s}.`;
      if (idx === sentences.length - 1) return normalized;
      return idx % 2 === 0 ? `${normalized} [0.5s]` : `${normalized} [1s]`;
    })
    .join(' ');
}

export default async function handler(req: ServerlessReqLike, res: ServerlessResLike) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (
    !enforceApiGuard(req, res, {
      bucket: 'script',
      maxBodyBytes: 48 * 1024,
      limitPerMinute: 15,
      limitPerHour: 100,
    })
  ) {
    return;
  }

  const body = parseJsonBody(req.body);
  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  if (rawText.length < 5) {
    res.status(400).json({ error: 'Provide at least 5 characters of draft text or notes.' });
    return;
  }

  const mode = body.mode === 'dialogue' ? 'dialogue' : 'solo';
  const language =
    typeof body.language === 'string' && LANGUAGE_NAMES[body.language] ? body.language : 'en-US';
  const languageName = LANGUAGE_NAMES[language];
  const purpose = typeof body.purpose === 'string' ? body.purpose.slice(0, 40) : 'narration';

  const trimmed = rawText.slice(0, 4500);

  if (process.env.GEMINI_API_KEY) {
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction =
        mode === 'dialogue'
          ? `You are a podcast producer writing natural two-host spoken scripts in ${languageName}. Convert rough notes or drafts into crisp alternating turns labeled strictly "Elena:" and "Marcus:". Insert [0.5s] or [1s] pause cues and subtle expressive vocal markers (<breath>, <laugh>, |yeah|, |mhm|) sparingly where authentic human breathing or genuine reaction fits. Output ONLY the script lines, no markdown or commentary.`
          : `You are a studio voiceover director polishing scripts for ${purpose} in ${languageName}. Turn bullet points, rough drafts, or pasted text into smooth, natural spoken prose meant to be heard. Insert [0.5s] for short beats, [1s] for transitions, and subtle <breath> cues before key takeaways where natural human breathing helps. Output ONLY the polished spoken script with no markdown, headings, or commentary.`;

      const prompt =
        mode === 'dialogue'
          ? `Turn the draft below into 4 to 8 natural alternating turns between Elena and Marcus in ${languageName}, ready for voice recording:\n\n${trimmed}`
          : `Polish the draft below into a natural, crisp spoken script in ${languageName} with [0.5s] / [1s] pacing and natural <breath> cues:\n\n${trimmed}`;

      const result = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });

      const polishedText = result.output_text?.trim();
      if (polishedText) {
        res.status(200).json({
          polishedText,
          mode,
          provider: 'gemini-helium',
        });
        return;
      }
    } catch (err) {
      res.setHeader('X-VocalWave-Reason', sanitizeFailureReason(err));
    }
  }

  res.status(200).json({
    polishedText: deterministicPolish(trimmed, mode),
    mode,
    provider: 'auto-pacing',
  });
}
