import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Ban,
  Check,
  Code2,
  Copy,
  Download,
  KeyRound,
  LogIn,
  Play,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import {
  BACKGROUND_SOUND_OPTIONS,
  DELIVERY_STYLE_OPTIONS,
  LANGUAGE_OPTIONS,
  VOICE_OPTIONS,
} from '../data/presets';
import {
  deleteCloudApiKey,
  fetchCloudApiKeys,
  getFirebaseIdToken,
  revokeCloudApiKey,
  saveCloudApiKey,
} from '../lib/firebase';
import { base64ToWavBlob } from '../lib/offlineDb';
import type {
  BackgroundSound,
  DeliveryStyle,
  DeveloperApiKeyRecord,
  GeminiVoice,
  LanguageCode,
} from '../types/briefing';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs } from './liquid-glass/glass-tabs';
import { toast } from './liquid-glass/glass-toast';

interface DeveloperApiPortalProps {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  onSignIn: () => Promise<void>;
}

type CodeLanguage = 'curl' | 'javascript' | 'python';

export function DeveloperApiPortal({
  user,
  authReady,
  authBusy,
  onSignIn,
}: DeveloperApiPortalProps) {
  const [keys, setKeys] = useState<DeveloperApiKeyRecord[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live API Playground State
  const [testApiKey, setTestApiKey] = useState('');
  const [testText, setTestText] = useState(
    'Welcome to VocalWave. Ready to add crystal-clear voiceovers to your site, app, or game.'
  );
  const [testVoice, setTestVoice] = useState<GeminiVoice>('Kore');
  const [testLanguage, setTestLanguage] = useState<LanguageCode>('en-US');
  const [testDeliveryStyle, setTestDeliveryStyle] = useState<DeliveryStyle>('broadcast');
  const [testBgSound, setTestBgSound] = useState<BackgroundSound>('studio-pad');
  const [testBgVolume, setTestBgVolume] = useState<number>(18);
  const [testingCall, setTestingCall] = useState(false);

  const [codeLang, setCodeLang] = useState<CodeLanguage>('curl');

  // Test audio playback
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const [testBlob, setTestBlob] = useState<Blob | null>(null);
  const [testDuration, setTestDuration] = useState<number>(0);
  const [isPlayingTest, setIsPlayingTest] = useState(false);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, []);

  const loadKeys = useCallback(async () => {
    if (!user) {
      setKeys([]);
      return;
    }
    setLoadingKeys(true);
    try {
      const list = await fetchCloudApiKeys(user.uid);
      setKeys(list);
    } catch {
      // ignore initial empty fetch errors
    } finally {
      setLoadingKeys(false);
    }
  }, [user]);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  const handleCopy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      setTimeout(() => setCopiedId((prev) => (prev === tag ? null : prev)), 1800);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Unable to copy');
    }
  };

  const handleCreateKey = async () => {
    if (!user) {
      await onSignIn();
      return;
    }
    setCreatingKey(true);
    try {
      const idToken = await getFirebaseIdToken();
      if (!idToken) throw new Error('Please sign in again to create an API key.');

      const res = await fetch('/api/developer/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ name: newKeyName.trim() || 'Voiceover Integration Key' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate API key.');

      const record: DeveloperApiKeyRecord = {
        id: data.id,
        ownerId: data.ownerId,
        name: data.name,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        revoked: false,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
      await saveCloudApiKey(user.uid, record);
      setRevealedSecret(data.apiKey);
      setTestApiKey(data.apiKey);
      setNewKeyName('');
      await loadKeys();
      toast.success('API key created', {
        description: 'Copy it now and paste it into your app or the playground below.',
      });
    } catch (err) {
      toast.error('API key creation failed', {
        description: err instanceof Error ? err.message : 'Unable to create key.',
      });
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!user) return;
    try {
      const idToken = await getFirebaseIdToken();
      if (idToken) {
        await fetch(`/api/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
      await revokeCloudApiKey(user.uid, keyId);
      await loadKeys();
      toast('API key revoked');
    } catch (err) {
      toast.error('Revoke failed', {
        description: err instanceof Error ? err.message : 'Unable to revoke API key.',
      });
    }
  };

  const handleDeleteKey = async (keyId: string) => {
    if (!user) return;
    try {
      const idToken = await getFirebaseIdToken();
      if (idToken) {
        await fetch(`/api/developer/keys/${encodeURIComponent(keyId)}/revoke`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
      await deleteCloudApiKey(user.uid, keyId);
      await loadKeys();
      toast('API key deleted');
    } catch (err) {
      toast.error('Delete failed', {
        description: err instanceof Error ? err.message : 'Unable to delete API key.',
      });
    }
  };

  const handleRunApiTest = async () => {
    if (!testApiKey.trim()) {
      toast.error('Enter an API key first', {
        description: 'Create an API key above or paste an active vw_live_... key.',
      });
      return;
    }
    if (testText.trim().length < 5) {
      toast.error('Enter at least 5 characters of voiceover text.');
      return;
    }

    audioRef.current?.pause();
    setIsPlayingTest(false);
    setTestingCall(true);

    try {
      const res = await fetch('/api/v1/speech', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testApiKey.trim()}`,
        },
        body: JSON.stringify({
          text: testText.trim(),
          voice: testVoice,
          language: testLanguage,
          deliveryStyle: testDeliveryStyle,
          backgroundSound: testBgSound,
          backgroundVolume: testBgVolume,
          format: 'json',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Voiceover API call failed.');
      }

      const blob = base64ToWavBlob(data.audioBase64, data.mimeType || 'audio/wav');
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      setTestBlob(blob);
      setTestDuration(Number(data.durationSec) || 0);

      if (!audioRef.current) audioRef.current = new Audio();
      const audio = audioRef.current;
      audio.src = url;
      audio.onended = () => setIsPlayingTest(false);
      audio.onerror = () => setIsPlayingTest(false);
      await audio.play();
      setIsPlayingTest(true);
      toast.success('Voiceover generated via API', {
        description: `${data.durationSec}s WAV · ${testVoice}`,
      });
    } catch (err) {
      toast.error('API request failed', {
        description: err instanceof Error ? err.message : 'Unable to call /api/v1/speech.',
      });
    } finally {
      setTestingCall(false);
    }
  };

  const handleTogglePlayTest = async () => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    if (isPlayingTest) {
      audio.pause();
      setIsPlayingTest(false);
    } else {
      await audio.play();
      setIsPlayingTest(true);
    }
  };

  const handleDownloadTestWav = () => {
    if (!testBlob) return;
    const url = URL.createObjectURL(testBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vocalwave-${testVoice.toLowerCase()}.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const endpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/speech`
      : 'https://your-vocalwave-app.run.app/api/v1/speech';

  const snippet = useMemo(() => {
    const escapedText = testText.replace(/"/g, '\\"');
    const displayKey = revealedSecret || 'vw_live_YOUR_API_KEY';

    if (codeLang === 'javascript') {
      return `const response = await fetch("${endpointUrl}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer ${displayKey}"
  },
  body: JSON.stringify({
    text: "${escapedText}",
    voice: "${testVoice}",
    language: "${testLanguage}",
    deliveryStyle: "${testDeliveryStyle}",
    backgroundSound: "${testBgSound}",
    backgroundVolume: ${testBgVolume},
    format: "wav"
  })
});

const audioBuffer = await response.arrayBuffer();`;
    }

    if (codeLang === 'python') {
      return `import requests

res = requests.post(
    "${endpointUrl}",
    headers={"Authorization": "Bearer ${displayKey}"},
    json={
        "text": "${escapedText}",
        "voice": "${testVoice}",
        "language": "${testLanguage}",
        "deliveryStyle": "${testDeliveryStyle}",
        "backgroundSound": "${testBgSound}",
        "backgroundVolume": ${testBgVolume},
        "format": "wav",
    },
)
open("voiceover.wav", "wb").write(res.content)`;
    }

    return `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${displayKey}" \\
  -d '{
    "text": "${escapedText}",
    "voice": "${testVoice}",
    "language": "${testLanguage}",
    "deliveryStyle": "${testDeliveryStyle}",
    "backgroundSound": "${testBgSound}",
    "backgroundVolume": ${testBgVolume},
    "format": "wav"
  }' --output voiceover.wav`;
  }, [
    codeLang,
    endpointUrl,
    revealedSecret,
    testText,
    testVoice,
    testLanguage,
    testDeliveryStyle,
    testBgSound,
    testBgVolume,
  ]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 py-2 sm:py-4">
      {/* Section 1: Create & Manage Personal VocalWave API Keys */}
      <section className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-black text-white">
              <KeyRound className="size-4" />
            </div>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-semibold text-white">
                VocalWave Voiceover API
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">
                Create personal API keys to generate studio voiceovers, IVR audio, and mixed ambient beds from external apps, websites, or games.
              </p>
            </div>
          </div>

          {!user && (
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black shrink-0"
              disabled={authBusy || !authReady}
              icon={<LogIn />}
              iconPosition="start"
              onClick={onSignIn}
            >
              {authBusy ? 'Signing in...' : 'Sign in to Create Keys'}
            </GlassButton>
          )}
        </div>

        {user ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1">
                <GlassInput
                  size="md"
                  material="tinted"
                  className="w-full bg-zinc-900 text-white border border-white/15"
                  value={newKeyName}
                  onValueChange={setNewKeyName}
                  placeholder="Key label (e.g. Website Narration, Unity Game, YouTube Pipeline)"
                  clearLabel="Clear key label"
                />
              </div>
              <GlassButton
                size="md"
                material="tinted"
                className="bg-white text-black shrink-0"
                disabled={creatingKey}
                icon={<Plus />}
                iconPosition="start"
                onClick={handleCreateKey}
              >
                {creatingKey ? 'Creating...' : 'Create API Key'}
              </GlassButton>
            </div>

            {revealedSecret && (
              <div className="rounded-xl border border-white/30 bg-black/80 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-white">
                    New API Key (shown once — save it securely)
                  </span>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-white text-black"
                    icon={copiedId === 'secret' ? <Check /> : <Copy />}
                    iconPosition="start"
                    onClick={() => handleCopy(revealedSecret, 'secret')}
                  >
                    {copiedId === 'secret' ? 'Copied' : 'Copy Key'}
                  </GlassButton>
                </div>
                <code className="block overflow-x-auto rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 select-all">
                  {revealedSecret}
                </code>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Your API Keys</span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {loadingKeys ? 'Loading...' : `${keys.length} saved`}
                </span>
              </div>

              {keys.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/12 px-4 py-6 text-center text-xs text-zinc-500">
                  No API keys yet. Enter a name above and click Create API Key.
                </div>
              ) : (
                <div className="space-y-2">
                  {keys.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-white truncate">
                            {item.name}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            · {item.revoked ? 'Revoked' : 'Active'}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {item.keyPrefix} · Created {new Date(item.createdAt).toLocaleDateString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {!item.revoked && (
                          <GlassButton
                            size="sm"
                            material="tinted"
                            className="bg-zinc-900 text-zinc-200 border border-white/15"
                            icon={<Ban />}
                            iconPosition="start"
                            onClick={() => handleRevokeKey(item.id)}
                          >
                            Revoke
                          </GlassButton>
                        )}
                        <GlassButton
                          size="sm"
                          material="tinted"
                          className="bg-zinc-900 text-zinc-300 border border-white/15"
                          icon={<Trash2 />}
                          iconPosition="start"
                          onClick={() => handleDeleteKey(item.id)}
                        >
                          Delete
                        </GlassButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-white/12 bg-black/50 p-4 text-xs text-zinc-400 leading-relaxed">
            Sign in with Google above to mint personal <code className="font-mono text-zinc-200">vw_live_...</code> keys linked to your VocalWave account. Once created, you can test voiceovers directly below or call <code className="font-mono text-zinc-200">POST /api/v1/speech</code> from your projects.
          </div>
        )}
      </section>

      {/* Section 2: Interactive Live Voiceover API Playground */}
      <section className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Live API Playground
            </h2>
            <p className="text-xs text-zinc-400">
              Test <code className="font-mono text-zinc-300">POST /api/v1/speech</code> right here with your API key and hear the exact WAV returned to external apps.
            </p>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">Returns audio/wav or JSON</span>
        </div>

        <GlassInput
          size="md"
          material="tinted"
          className="w-full bg-zinc-900 text-white border border-white/15 font-mono text-xs"
          value={testApiKey}
          onValueChange={setTestApiKey}
          placeholder="Paste your vw_live_... API key"
          clearLabel="Clear API key"
        />

        <textarea
          value={testText}
          onChange={(e) => setTestText(e.target.value)}
          rows={3}
          maxLength={15000}
          placeholder="Enter voiceover lines for API synthesis..."
          className="cadence-scroll w-full resize-y rounded-2xl border border-white/12 bg-black px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <GlassSelect
            label="Voice"
            value={testVoice}
            onValueChange={(v) => v && setTestVoice(v as GeminiVoice)}
            options={VOICE_OPTIONS.map((v) => ({ value: v.value, label: v.label }))}
            className="!w-full"
          />
          <GlassSelect
            label="Language"
            value={testLanguage}
            onValueChange={(v) => v && setTestLanguage(v as LanguageCode)}
            options={LANGUAGE_OPTIONS.map((l) => ({ value: l.value, label: l.label }))}
            className="!w-full"
          />
          <GlassSelect
            label="Delivery Style"
            value={testDeliveryStyle}
            onValueChange={(v) => v && setTestDeliveryStyle(v as DeliveryStyle)}
            options={DELIVERY_STYLE_OPTIONS.map((d) => ({ value: d.value, label: d.label }))}
            className="!w-full"
          />
          <GlassSelect
            label="Background Sound"
            value={testBgSound}
            onValueChange={(v) => v && setTestBgSound(v as BackgroundSound)}
            options={BACKGROUND_SOUND_OPTIONS.map((b) => ({ value: b.value, label: b.label }))}
            className="!w-full"
          />
        </div>

        {testBgSound !== 'none' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/60 px-3.5 py-2.5 text-xs">
            <span className="text-zinc-400">Ambience Mix Volume</span>
            <div className="flex items-center gap-2">
              <GlassTabs
                aria-label="Ambience volume"
                size="sm"
                value={String(testBgVolume)}
                onValueChange={(v) => setTestBgVolume(Number(v))}
                highlightClassName="bg-white text-black"
                className="bg-zinc-900 border border-white/12"
                options={[
                  { value: '12', label: 'Subtle (12%)' },
                  { value: '18', label: 'Balanced (18%)' },
                  { value: '30', label: 'Rich (30%)' },
                ]}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {testBlob && (
              <>
                <GlassButton
                  size="md"
                  material="tinted"
                  className="bg-zinc-900 text-zinc-100 border border-white/15"
                  icon={isPlayingTest ? <Square /> : <Play />}
                  iconPosition="start"
                  onClick={handleTogglePlayTest}
                >
                  {isPlayingTest ? 'Stop' : `Play (${testDuration}s)`}
                </GlassButton>
                <GlassButton
                  size="md"
                  material="tinted"
                  className="bg-zinc-900 text-zinc-100 border border-white/15"
                  icon={<Download />}
                  iconPosition="start"
                  onClick={handleDownloadTestWav}
                >
                  Download WAV
                </GlassButton>
              </>
            )}
          </div>

          <GlassButton
            size="md"
            material="tinted"
            className="bg-white text-black"
            disabled={testingCall}
            icon={<Play />}
            iconPosition="start"
            onClick={handleRunApiTest}
          >
            {testingCall ? 'Calling API...' : 'Send API Request'}
          </GlassButton>
        </div>
      </section>

      {/* Section 3: Code Integration Examples */}
      <section className="rounded-2xl border border-white/14 cadence-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Code2 className="size-4 text-zinc-300" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Use VocalWave Everywhere
              </h2>
              <p className="text-xs text-zinc-400">
                Drop straight into websites, automation workflows, video editors, or game engines.
              </p>
            </div>
          </div>

          <GlassTabs
            aria-label="Code example language"
            size="sm"
            value={codeLang}
            onValueChange={(v) => setCodeLang(v as CodeLanguage)}
            highlightClassName="bg-white text-black"
            className="bg-zinc-900/90 border border-white/12"
            options={[
              { value: 'curl', label: 'cURL' },
              { value: 'javascript', label: 'JavaScript' },
              { value: 'python', label: 'Python' },
            ]}
          />
        </div>

        <div className="relative">
          <pre className="cadence-scroll overflow-x-auto rounded-2xl border border-white/12 bg-black p-4 font-mono text-xs leading-relaxed text-zinc-200">
            <code>{snippet}</code>
          </pre>
          <div className="mt-2.5 flex justify-end">
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-zinc-900 text-zinc-200 border border-white/15"
              icon={copiedId === 'snippet' ? <Check /> : <Copy />}
              iconPosition="start"
              onClick={() => handleCopy(snippet, 'snippet')}
            >
              {copiedId === 'snippet' ? 'Copied Snippet' : 'Copy Code'}
            </GlassButton>
          </div>
        </div>
      </section>
    </div>
  );
}
