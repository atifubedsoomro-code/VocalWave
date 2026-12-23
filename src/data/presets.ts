import type {
  BackgroundSound,
  BriefingCategory,
  CaptionStylePreset,
  DeliveryStyle,
  EmotionTag,
  LanguageCode,
  PurposePreset,
  VoiceProfile,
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
  { value: 'ur-PK', label: 'Urdu', nativeName: 'اردو' },
];

export const CATEGORY_OPTIONS: { value: BriefingCategory; label: string }[] = [
  { value: 'YouTube', label: 'YouTube' },
  { value: 'Commercial', label: 'Commercial' },
  { value: 'Podcast', label: 'Podcast' },
  { value: 'Audiobook', label: 'Audiobook' },
  { value: 'Tutorial', label: 'Tutorial' },
  { value: 'News', label: 'News' },
  { value: 'Notes', label: 'Notes' },
];

export const VOICE_CATALOG: VoiceProfile[] = [
  {
    id: 'Kore',
    name: 'Kore',
    gender: 'Female',
    age: 'Young Adult',
    accent: 'American (US)',
    languageCode: 'en-US',
    tone: 'Warm Studio',
    description: 'Balanced, articulate voice ideal for YouTube narration, explainers, and SaaS demos.',
    demoUrl: '/demos/kore.mp3',
    sampleLine: 'Hi, I am Kore. Ready to bring warmth and studio clarity to your narration.',
  },
  {
    id: 'Charon',
    name: 'Charon',
    gender: 'Male',
    age: 'Mature',
    accent: 'British (UK)',
    languageCode: 'en-GB',
    tone: 'Documentary',
    description: 'Deep, measured British narrator crafted for films, history essays, and editorial commentary.',
    demoUrl: '/demos/charon.mp3',
    sampleLine: 'Good evening. I am Charon, ideal for documentaries and thoughtful editorial stories.',
  },
  {
    id: 'Puck',
    name: 'Puck',
    gender: 'Male',
    age: 'Young Adult',
    accent: 'American (US)',
    languageCode: 'en-US',
    tone: 'Conversational',
    description: 'Upbeat, natural pacing tailored for podcasts, creator intros, and friendly dialogue.',
    demoUrl: '/demos/puck.mp3',
    sampleLine: 'Hey there, I am Puck. Conversational, bright, and built for modern creators.',
  },
  {
    id: 'Zephyr',
    name: 'Zephyr',
    gender: 'Female',
    age: 'Adult',
    accent: 'American (US)',
    languageCode: 'en-US',
    tone: 'Crisp & Clear',
    description: 'Clean, effortlessly intelligible delivery for onboarding guides, software walkthroughs, and e-learning.',
    demoUrl: '/demos/zephyr.mp3',
    sampleLine: 'Hello, I am Zephyr. Crisp, clear phrasing for tutorials and product launches.',
  },
  {
    id: 'Fenrir',
    name: 'Fenrir',
    gender: 'Male',
    age: 'Adult',
    accent: 'American (US)',
    languageCode: 'en-US',
    tone: 'Bold Commercial',
    description: 'Grounded, resonant vocal presence built for trailers, brand campaigns, and bold hooks.',
    demoUrl: '/demos/fenrir.mp3',
    sampleLine: 'This is Fenrir. Bold, grounded vocal presence for trailers and commercials.',
  },
  {
    id: 'Elena',
    name: 'Elena',
    gender: 'Female',
    age: 'Adult',
    accent: 'Spanish (ES)',
    languageCode: 'es-ES',
    tone: 'Expressive Bilingual',
    description: 'Vibrant Spanish and multilingual narrator designed for global video localization and podcasts.',
    demoUrl: '/demos/elena.mp3',
    sampleLine: 'Hola, soy Elena. Lista para dar voz a tus videos y podcasts en español.',
  },
];

export const PURPOSE_PRESETS: PurposePreset[] = [
  {
    id: 'youtube',
    label: 'YouTube / Narration',
    category: 'YouTube',
    deliveryStyle: 'storytelling',
    emotion: 'energetic',
    stability: 60,
    speed: 1.05,
    pitch: 0,
    sampleScript:
      'Most creators spend hours editing visuals, yet viewers decide to stay within the first five seconds of sound. [0.5s] Let us break down how studio voice pacing turns casual viewers into subscribers.',
  },
  {
    id: 'commercial',
    label: 'Commercial / Ad',
    category: 'Commercial',
    deliveryStyle: 'broadcast',
    emotion: 'urgent',
    stability: 75,
    speed: 1.08,
    pitch: 1,
    sampleScript:
      'Meet the new benchmark for creator audio. [0.5s] Zero microphones, zero studio rental — just crisp broadcast voiceovers mastered in seconds.',
  },
  {
    id: 'podcast',
    label: 'Podcast / Conversational',
    category: 'Podcast',
    deliveryStyle: 'natural',
    emotion: 'calm',
    stability: 50,
    speed: 1.0,
    pitch: 0,
    sampleScript:
      'Welcome back to the show. Today we are looking at why local-first web tools feel ten times snappier than bloated cloud dashboards, and how independent teams ship faster.',
  },
  {
    id: 'audiobook',
    label: 'Audiobook / Storytelling',
    category: 'Audiobook',
    deliveryStyle: 'storytelling',
    emotion: 'calm',
    stability: 45,
    speed: 0.95,
    pitch: -1,
    sampleScript:
      'Rain tapped steadily against the harbor glass as the last ferry cleared the lighthouse. [1s] Inside the studio, only the analog reels kept turning.',
  },
  {
    id: 'tutorial',
    label: 'Educational / Tutorial',
    category: 'Tutorial',
    deliveryStyle: 'natural',
    emotion: 'professional',
    stability: 80,
    speed: 0.98,
    pitch: 0,
    sampleScript:
      'Step one: drop your video file onto the timeline. [0.5s] Next, write your voiceover script or pull an existing track from your local library to generate synced captions automatically.',
  },
  {
    id: 'news',
    label: 'News / Broadcast',
    category: 'News',
    deliveryStyle: 'broadcast',
    emotion: 'professional',
    stability: 85,
    speed: 1.05,
    pitch: 0,
    sampleScript:
      'Good evening. New open voice benchmarks show real-time browser audio synthesis reaching parity with dedicated hardware workstations across twelve global languages.',
  },
  {
    id: 'dramatic',
    label: 'Dramatic / Character',
    category: 'Notes',
    deliveryStyle: 'documentary',
    emotion: 'whisper',
    stability: 35,
    speed: 0.92,
    pitch: -2,
    sampleScript:
      'Every signal carries a memory. [1s] Listen closely when the static clears — that faint echo is where the story actually begins.',
  },
];

export const EMOTION_OPTIONS: { value: EmotionTag; label: string }[] = [
  { value: 'calm', label: 'Calm' },
  { value: 'energetic', label: 'Energetic' },
  { value: 'whisper', label: 'Whisper' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'professional', label: 'Professional' },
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
  category: 'Clean' | 'Studio & Music' | 'Nature & Weather' | 'Urban & Foley' | 'Cinematic & Sci-Fi';
  description: string;
}[] = [
  { value: 'none', label: 'None (Pure Voice)', category: 'Clean', description: 'Clean studio speech with zero background' },
  { value: 'studio-pad', label: 'Warm Studio Pad', category: 'Studio & Music', description: 'Soft ambient chord pad for voiceovers & ads' },
  { value: 'lofi-pulse', label: 'Minimal Lo-Fi Pulse', category: 'Studio & Music', description: 'Calm atmospheric pulse for tech & YouTube' },
  { value: 'ambient-piano', label: 'Soft Felt Piano', category: 'Studio & Music', description: 'Gentle A-minor felt piano arpeggios for stories' },
  { value: 'synthwave-arpeggio', label: 'Retro Synth Arp', category: 'Studio & Music', description: 'Shimmering analog synthwave cadence for tech intros' },
  { value: 'jazz-lounge', label: 'Late Night Jazz', category: 'Studio & Music', description: 'Warm upright bass walk & soft brushed rhythm' },
  { value: 'acoustic-folk', label: 'Warm Acoustic Strum', category: 'Studio & Music', description: 'Plucked nylon chords for creator vlogs & guides' },
  { value: 'tape-bloom', label: 'Analog Cassette Bloom', category: 'Studio & Music', description: 'Nostalgic detuned warm chords with soft tape hiss' },
  { value: 'vinyl', label: 'Warm Vinyl Crackle', category: 'Studio & Music', description: 'Cozy analog turntable crackle & warm low hum' },
  { value: 'rain', label: 'Soft Rainfall', category: 'Nature & Weather', description: 'Gentle acoustic rain bed for stories & focus' },
  { value: 'ocean-waves', label: 'Ocean Surf Waves', category: 'Nature & Weather', description: 'Rolling coastal swell & soft whitewash crest' },
  { value: 'thunderstorm', label: 'Distant Thunderstorm', category: 'Nature & Weather', description: 'Heavy rain shower with deep sub-bass thunder rolls' },
  { value: 'fireplace', label: 'Crackling Fireplace', category: 'Nature & Weather', description: 'Warm hearth flame roar & organic wood pops' },
  { value: 'forest-breeze', label: 'Woodland Forest Breeze', category: 'Nature & Weather', description: 'Rustling canopy leaves with soft distant bird chirps' },
  { value: 'night-crickets', label: 'Nocturnal Crickets', category: 'Nature & Weather', description: 'Rhythmic dusk cricket chorus in cool night air' },
  { value: 'cafe', label: 'Coffeehouse Ambience', category: 'Urban & Foley', description: 'Subtle warm room hush behind conversational speech' },
  { value: 'city-traffic', label: 'Distant City & Rain', category: 'Urban & Foley', description: 'Muted metropolitan traffic rumble & passing swells' },
  { value: 'subway-hum', label: 'Underground Subway', category: 'Urban & Foley', description: 'Deep tunnel drone with rhythmic rail cadence' },
  { value: 'office-focus', label: 'Studio Office Room', category: 'Urban & Foley', description: 'Soft HVAC room tone & subtle muted keystrokes' },
  { value: 'cinematic-drone', label: 'Dark Cinematic Drone', category: 'Cinematic & Sci-Fi', description: 'Deep dramatic sub-drone for trailers & mysteries' },
  { value: 'tension-tick', label: 'Documentary Tension Clock', category: 'Cinematic & Sci-Fi', description: 'Crisp 120 BPM timepiece tick & suspenseful bed' },
  { value: 'deep-meditation', label: '432Hz Singing Bowl', category: 'Cinematic & Sci-Fi', description: 'Resonant meditation bowl overtones & calm swell' },
  { value: 'space-nebula', label: 'Deep Space Nebula', category: 'Cinematic & Sci-Fi', description: 'Ethereal cosmic fifths & wide celestial sweep' },
  { value: 'cyber-server', label: 'Cyber Datacenter Hum', category: 'Cinematic & Sci-Fi', description: 'Futuristic cooling hum with crisp telemetry blips' },
];

export const CAPTION_STYLE_OPTIONS: {
  value: CaptionStylePreset;
  label: string;
  previewClass: string;
}[] = [
  {
    value: 'clean',
    label: 'Clean Subtitle',
    previewClass: 'bg-black/75 text-white px-3 py-1 rounded text-sm font-medium',
  },
  {
    value: 'bold-pop',
    label: 'Bold Pop',
    previewClass: 'text-white font-display font-bold uppercase tracking-wide drop-shadow-[0_3px_10px_rgba(0,0,0,0.95)] text-lg',
  },
  {
    value: 'karaoke',
    label: 'Karaoke Highlight',
    previewClass: 'bg-white text-black px-3.5 py-1 rounded-md font-display font-semibold text-base shadow-lg',
  },
  {
    value: 'neon-outline',
    label: 'Neon Outline',
    previewClass: 'bg-black/60 border border-white/60 text-white px-3 py-1 rounded font-mono text-sm tracking-wide',
  },
  {
    value: 'boxed',
    label: 'Boxed',
    previewClass: 'bg-[#121215]/95 border border-[#27272a] text-zinc-100 px-4 py-1.5 rounded-lg text-sm',
  },
];
