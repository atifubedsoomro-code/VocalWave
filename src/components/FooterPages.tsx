import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  Copy,
  HelpCircle,
  LifeBuoy,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from './liquid-glass/glass-toast';

export function PolicyPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="border-b border-[#27272a] pb-5">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#a1a1aa]">
          <ShieldCheck className="size-4 text-white" />
          <span>Privacy &amp; Terms</span>
        </div>
        <h1 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-white">
          Local-First Privacy Policy
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
          Zero login walls, zero cloud tracking, and full ownership over your scripts, audio files,
          and video projects.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4">
        <section className="vw-glass rounded-2xl p-5 space-y-2">
          <h2 className="text-base font-semibold text-white">1. Browser-Local Audio &amp; Video Cache</h2>
          <p className="text-sm text-[#a1a1aa] leading-relaxed">
            Generated voice clips, mixes, and preferences are stored directly inside your browser
            using IndexedDB (<span className="font-mono text-zinc-300">cadence_offline_v1</span>)
            and <span className="font-mono text-zinc-300">localStorage</span>. Video files opened
            in Video Voiceovers are processed strictly in local browser memory and are never uploaded
            to external media servers.
          </p>
        </section>

        <section className="vw-glass rounded-2xl p-5 space-y-2">
          <h2 className="text-base font-semibold text-white">2. Voice Synthesis Routing</h2>
          <p className="text-sm text-[#a1a1aa] leading-relaxed">
            When you click Generate, only the text script and selected voice parameters are sent to
            the active voice synthesis engine or backup failover endpoint to render audio. All
            returned audio is converted into a normalized browser Blob and released cleanly via{' '}
            <span className="font-mono text-zinc-300">URL.revokeObjectURL()</span> when removed from
            your Library.
          </p>
        </section>

        <section className="vw-glass rounded-2xl p-5 space-y-2">
          <h2 className="text-base font-semibold text-white">3. No Ad Trackers or Account Profiling</h2>
          <p className="text-sm text-[#a1a1aa] leading-relaxed">
            VocalWave does not use third-party advertising cookies, user telemetry trackers, or
            mandatory authentication. You can delete individual clips or wipe your entire local
            cache at any time from the Library page or your browser storage settings.
          </p>
        </section>
      </div>
    </div>
  );
}

const SUPPORT_FAQ = [
  {
    q: 'What happens if the Primary Voice Engine is rate-limited or unreachable?',
    a: 'VocalWave automatically fails over across Backup Engine A (20s timeout) and Backup Engine B (25s timeout) within a 90-second total budget. If all remote servers are unreachable, the built-in Browser SpeechSynthesis fallback plays your script aloud automatically.',
  },
  {
    q: 'Why does Browser Fallback say "Export unavailable"?',
    a: 'Browsers restrict direct recording of native window.speechSynthesis output into downloadable MP3 or WAV files. Retry generation when connected to render a downloadable audio file from any studio engine.',
  },
  {
    q: 'How do I insert natural pauses inside my script?',
    a: 'Use the [0.5s] and [1s] quick-insert buttons above the script editor, or type pause markers directly in your script. VocalWave converts pauses smoothly before synthesis.',
  },
  {
    q: 'Which video formats work in Video Voiceovers & Captions?',
    a: 'Drop or select any MP4, MOV, or WebM clip. You can trim start/end points, mark split cues, duck or mute original audio, sync a generated voiceover, style timed captions, and export SRT, VTT, or a WebM video mix.',
  },
];

export function SupportPage({ onOpenDocs }: { onOpenDocs: () => void }) {
  const [topic, setTopic] = useState('Voice Synthesis');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmitted(true);
    setMessage('');
    toast.success('Support note saved locally', {
      description: 'Thank you for sharing feedback with Team Terminators.',
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#27272a] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#a1a1aa]">
            <LifeBuoy className="size-4 text-white" />
            <span>Help &amp; Troubleshooting</span>
          </div>
          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-white">
            Studio Support Center
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
            Quick answers for audio generation, video voiceover syncing, and local browser exports.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenDocs}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#121215] px-4 py-2 text-xs font-medium text-white hover:border-white/40 transition-colors"
        >
          Read Documentation
          <ArrowRight className="size-3.5" />
        </button>
      </header>

      <div className="grid grid-cols-1 @[680px]:grid-cols-2 gap-4">
        {SUPPORT_FAQ.map((item) => (
          <article
            key={item.q}
            className="vw-glass rounded-2xl p-5 space-y-2"
          >
            <h2 className="flex items-start gap-2 text-sm font-semibold text-white">
              <HelpCircle className="size-4 shrink-0 mt-0.5 text-[#a1a1aa]" />
              <span>{item.q}</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#a1a1aa] leading-relaxed">{item.a}</p>
          </article>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="vw-glass rounded-2xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-white">Send Studio Feedback</h2>
          <p className="text-xs text-[#a1a1aa]">
            Report an audio issue, request a voice preset, or suggest a video caption layout.
          </p>
        </div>

        <div className="grid grid-cols-1 @[560px]:grid-cols-[200px_1fr] gap-3">
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Feedback topic"
            className="min-h-[44px] rounded-xl border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
          >
            <option value="Voice Synthesis">Voice Synthesis</option>
            <option value="Video Voiceovers">Video Voiceovers</option>
            <option value="Exports & Captions">Exports &amp; Captions</option>
            <option value="Feature Request">Feature Request</option>
          </select>
          <input
            type="text"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (submitted) setSubmitted(false);
            }}
            placeholder="Describe what happened or what you would like improved..."
            aria-label="Feedback details"
            className="min-h-[44px] rounded-xl border border-[#27272a] bg-[#09090b] px-3 py-2 text-xs text-white placeholder:text-zinc-400 outline-none focus:border-white/40"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-300">
            {submitted ? 'Feedback recorded — thank you.' : 'No account required.'}
          </span>
          <button
            type="submit"
            disabled={!message.trim()}
            className="min-h-[44px] rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40 transition-colors"
          >
            Submit Note
          </button>
        </div>
      </form>
    </div>
  );
}

const CURL_SNIPPET = `curl -X POST https://vocalwave-delta.vercel.app/api/tts \\
  -H "Content-Type: application/json" \\
  -d '{
    "text": "Welcome to VocalWave Studio. Clear voiceovers in seconds.",
    "voice": "Kore",
    "language": "en-US",
    "emotion": "professional",
    "backgroundSound": "none"
  }' --output voiceover.wav`;

export function DocumentationPage() {
  const [copied, setCopied] = useState(false);

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(CURL_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.success('API snippet copied');
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="border-b border-[#27272a] pb-5">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#a1a1aa]">
          <BookOpen className="size-4 text-white" />
          <span>Documentation &amp; API</span>
        </div>
        <h1 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-white">
          VocalWave Studio Guide
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
          Everything you need to generate precision voiceovers, sync video captions, and integrate
          the synthesis endpoint.
        </p>
      </header>

      <div className="grid grid-cols-1 @[680px]:grid-cols-2 gap-4">
        <section className="vw-glass rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-white">Purpose Presets &amp; Controls</h2>
          <p className="text-xs sm:text-sm text-[#a1a1aa] leading-relaxed">
            Pick a preset pill on the Voice Generator page to configure delivery style, emotion tag,
            stability, and speed automatically. Expand <strong className="text-white">Studio Controls</strong>{' '}
            to pick from 6 studio voices, insert <span className="font-mono text-zinc-200">[0.5s]</span>{' '}
            or <span className="font-mono text-zinc-200">[1s]</span> pauses, and optionally blend a
            low-volume ambient bed.
          </p>
        </section>

        <section className="vw-glass rounded-2xl p-5 space-y-2.5">
          <h2 className="text-base font-semibold text-white">Video Voiceovers &amp; Captions</h2>
          <p className="text-xs sm:text-sm text-[#a1a1aa] leading-relaxed">
            Drop an MP4, MOV, or WebM clip on <span className="font-mono text-zinc-200">/voiceovers</span>.
            Trim start/end timestamps, split cues, mute or balance original clip audio, attach a
            clip from your Library or synthesize a fresh narration, then export WebM video or timed
            SRT / VTT subtitles.
          </p>
        </section>
      </div>

      <section className="vw-glass rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-white">
          Automatic Backup Voices
        </h2>
        <p className="text-xs sm:text-sm text-[#a1a1aa] leading-relaxed">
          Requests flow through an ordered waterfall in{' '}
          <span className="font-mono text-zinc-200">src/services/ttsRouter.ts</span> with strict{' '}
          <span className="font-mono text-zinc-200">AbortController</span> ceilings (90 seconds
          global max):
        </p>
        <ol className="grid grid-cols-1 @[520px]:grid-cols-2 @[820px]:grid-cols-4 gap-2.5 pt-1 text-xs">
          <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
            <p className="font-mono text-zinc-400">01 · 25s Timeout</p>
            <p className="mt-1 font-medium text-white">Primary Voice Engine</p>
          </li>
          <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
            <p className="font-mono text-zinc-400">02 · 20s Timeout</p>
            <p className="mt-1 font-medium text-white">Backup Engine A</p>
          </li>
          <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
            <p className="font-mono text-zinc-400">03 · 25s Timeout</p>
            <p className="mt-1 font-medium text-white">Backup Engine B</p>
          </li>
          <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
            <p className="font-mono text-zinc-400">04 · Local Instant</p>
            <p className="mt-1 font-medium text-white">Browser SpeechSynthesis</p>
          </li>
        </ol>
      </section>

      <section className="vw-glass rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-white">HTTP Endpoint Example</h2>
          <button
            type="button"
            onClick={handleCopyCurl}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-white/40 hover:text-white transition-colors"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy cURL'}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-xl border border-[#27272a] bg-[#09090b] p-4 font-mono text-xs text-zinc-200 leading-relaxed">
          <code>{CURL_SNIPPET}</code>
        </pre>
      </section>
    </div>
  );
}

const DEVELOPERS = [
  { name: 'Sufiyan Ali', role: 'Core Developer' },
  { name: 'Manahil Shamsi', role: 'Core Developer' },
  { name: 'Bilal Abbasi', role: 'Core Developer' },
  { name: 'Arham Qureshi', role: 'Core Developer' },
];

export function DevCreditsPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="border-b border-[#27272a] pb-5">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#a1a1aa]">
          <Code2 className="size-4 text-white" />
          <span>Engineering Credits</span>
        </div>
        <h1 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-white">
          Developed by Team Terminators in Pakistan
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#a1a1aa]">
          VocalWave AI Voice &amp; Video Voiceover Studio
        </p>
      </header>

      <section className="vw-glass rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#27272a] pb-5">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#a1a1aa]">Led by</p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-white">Atif Ubed</h2>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono text-zinc-300">
            <Users className="size-4 text-white" />
            <span>Team Terminators · Pakistan</span>
          </div>
        </div>

        <div className="pt-5">
          <p className="font-mono text-xs uppercase tracking-wider text-[#a1a1aa] mb-3">
            Developers
          </p>
          <div className="grid grid-cols-1 @[560px]:grid-cols-2 gap-3">
            {DEVELOPERS.map((dev) => (
              <div
                key={dev.name}
                className="rounded-xl border border-[#27272a] bg-[#09090b] px-4 py-3.5"
              >
                <p className="text-sm font-semibold text-white">{dev.name}</p>
                <p className="mt-0.5 text-xs text-[#a1a1aa]">{dev.role}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
