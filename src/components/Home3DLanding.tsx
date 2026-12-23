import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  AudioLines,
  BookOpen,
  Film,
  Globe2,
  HardDrive,
  Layers,
  Mic,
  Pause,
  Play,
  Radio,
  Sparkles,
  Square,
  Users,
  Volume2,
  Waves,
} from 'lucide-react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BACKGROUND_SOUND_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  LANGUAGE_OPTIONS,
  PURPOSE_PRESETS,
  VOICE_CATALOG,
} from '../data/presets';
import { playBackgroundSoundDemo, stopBackgroundSoundDemo } from '../lib/ambientDemoPlayer';
import type { GlobalVocalWaveStats } from '../services/globalStats';
import type { BackgroundSound, GeminiVoice } from '../types/briefing';
import { LoadingWaveInline } from './LoadingWave';
import { InteractiveCtaButton, SplitActionButton } from './StudioButtons';

interface Home3DLandingProps {
  trackCount: number;
  offlineCount: number;
  globalStats?: GlobalVocalWaveStats;
  dockedRightPx?: number;
  userName?: string;
  playingDemoVoiceId?: string | null;
  onPlayDemoVoice?: (voiceId: GeminiVoice, demoUrl: string) => void;
  onEnterStudio: () => void;
  onOpenVoiceovers: () => void;
  onOpenLibrary: () => void;
  onOpenVoices: () => void;
  onOpenDocs: () => void;
}

interface SlideChoreography {
  index: number;
  code: string;
  eyebrow: string;
  cameraPos: [number, number, number];
  lookAt: [number, number, number];
  stageX: number;
  waveFreq: number;
  waveAmp: number;
  ringSpread: number;
}

const SLIDES: SlideChoreography[] = [
  {
    index: 0,
    code: '01',
    eyebrow: 'Studio Core',
    cameraPos: [0, 1.8, 7.2],
    lookAt: [0, 0.2, 0],
    stageX: 1.85,
    waveFreq: 2.0,
    waveAmp: 0.72,
    ringSpread: 1.0,
  },
  {
    index: 1,
    code: '02',
    eyebrow: 'Voice Cast',
    cameraPos: [-2.9, 1.45, 6.0],
    lookAt: [-0.15, 0.15, 0],
    stageX: -1.85,
    waveFreq: 3.4,
    waveAmp: 1.08,
    ringSpread: 1.2,
  },
  {
    index: 2,
    code: '03',
    eyebrow: 'Soundscapes',
    cameraPos: [2.8, 2.25, 5.6],
    lookAt: [0.2, 0.2, 0],
    stageX: 1.9,
    waveFreq: 4.5,
    waveAmp: 1.26,
    ringSpread: 1.35,
  },
  {
    index: 3,
    code: '04',
    eyebrow: 'Video & Sync',
    cameraPos: [-2.4, 2.85, 5.4],
    lookAt: [0, 0.25, 0],
    stageX: -1.85,
    waveFreq: 5.2,
    waveAmp: 1.15,
    ringSpread: 1.42,
  },
  {
    index: 4,
    code: '05',
    eyebrow: 'Local Vault',
    cameraPos: [0.6, 1.2, 6.5],
    lookAt: [0, 0.1, 0],
    stageX: 1.75,
    waveFreq: 2.6,
    waveAmp: 0.9,
    ringSpread: 1.12,
  },
];

const FEATURED_SOUNDSCAPES: BackgroundSound[] = [
  'ocean-waves',
  'ambient-piano',
  'cinematic-drone',
  'fireplace',
  'jazz-lounge',
  'space-nebula',
];

function createSynthesizerDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#09090d';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.48);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.03)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  for (const r of [240, 340, 440, 490]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const inner = major ? 412 : 432;
    const outer = 456;
    ctx.strokeStyle = major ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Home3DLanding({
  trackCount,
  offlineCount,
  globalStats,
  dockedRightPx = 0,
  userName,
  playingDemoVoiceId,
  onPlayDemoVoice,
  onEnterStudio,
  onOpenVoiceovers,
  onOpenLibrary,
  onOpenVoices,
  onOpenDocs,
}: Home3DLandingProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);

  const [activeSlide, setActiveSlide] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [playingBgPreview, setPlayingBgPreview] = useState<BackgroundSound | null>(null);

  const scrollProgressRef = useRef(0);
  const pointerRef = useRef({ x: 0, y: 0 });
  const pulseImpulseRef = useRef(0);

  useEffect(() => {
    return () => {
      stopBackgroundSoundDemo();
    };
  }, []);

  const handlePreviewAmbient = async (sound: BackgroundSound) => {
    if (playingBgPreview === sound) {
      stopBackgroundSoundDemo();
      setPlayingBgPreview(null);
      return;
    }
    setPlayingBgPreview(sound);
    pulseImpulseRef.current = 0.85;
    try {
      await playBackgroundSoundDemo(sound, 26, () => {
        setPlayingBgPreview((curr) => (curr === sound ? null : curr));
      });
    } catch {
      setPlayingBgPreview(null);
    }
  };

  const scrollToSlide = (idx: number) => {
    const el = slideRefs.current[idx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // Track continuous scroll progress inside the locked workspace scroll root
  useEffect(() => {
    const container = containerRef.current;
    const scrollRoot = container?.closest('[data-vw-scroll-root]') as HTMLElement | null;

    const onScroll = () => {
      if (!container) return;
      if (scrollRoot) {
        const rootRect = scrollRoot.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const relativeTop = containerRect.top - rootRect.top;
        const totalScrollable = Math.max(1, container.offsetHeight - scrollRoot.clientHeight);
        const progress = THREE.MathUtils.clamp(-relativeTop / totalScrollable, 0, 1);
        scrollProgressRef.current = progress;
        setScrollProgress(progress);

        const slideIndex = Math.min(
          SLIDES.length - 1,
          Math.max(0, Math.round(progress * (SLIDES.length - 1)))
        );
        setActiveSlide(slideIndex);
      } else {
        const rect = container.getBoundingClientRect();
        const totalScrollable = Math.max(1, container.offsetHeight - window.innerHeight);
        const progress = THREE.MathUtils.clamp(-rect.top / totalScrollable, 0, 1);
        scrollProgressRef.current = progress;
        setScrollProgress(progress);

        const slideIndex = Math.min(
          SLIDES.length - 1,
          Math.max(0, Math.round(progress * (SLIDES.length - 1)))
        );
        setActiveSlide(slideIndex);
      }
    };

    onScroll();
    const target: EventTarget = scrollRoot || window;
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' && scrollRoot ? new ResizeObserver(onScroll) : null;
    if (ro && scrollRoot) ro.observe(scrollRoot);

    return () => {
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      ro?.disconnect();
    };
  }, []);

  // Three.js WebGL2 Studio Stage Lifecycle
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    const glCtx = renderer.getContext();
    const debugExt = glCtx.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = String(
      debugExt ? glCtx.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) : ''
    );
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070709');
    scene.fog = new THREE.FogExp2('#070709', 0.048);

    const camera = new THREE.PerspectiveCamera(
      44,
      (mount.clientWidth || window.innerWidth) / (mount.clientHeight || window.innerHeight),
      0.1,
      60
    );
    camera.position.set(0, 1.8, 7.2);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const hemiLight = new THREE.HemisphereLight('#d4d4d8', '#09090b', 0.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.85);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#8e8e9a', 1.15);
    rimLight.position.set(-6, 3, -5);
    scene.add(rimLight);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const pedestalGeo = new THREE.CylinderGeometry(2.65, 2.9, 0.24, 64);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: '#101014',
      metalness: 0.72,
      roughness: 0.28,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -1.3;
    pedestal.receiveShadow = true;
    stageGroup.add(pedestal);

    const dialTexture = createSynthesizerDialTexture(
      isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy())
    );
    const dialGeo = new THREE.CircleGeometry(2.64, 64);
    dialGeo.rotateX(-Math.PI / 2);
    const dialMat = new THREE.MeshStandardMaterial({
      map: dialTexture,
      roughness: 0.42,
      metalness: 0.35,
    });
    const dialMesh = new THREE.Mesh(dialGeo, dialMat);
    dialMesh.position.y = -1.175;
    dialMesh.receiveShadow = true;
    stageGroup.add(dialMesh);

    const shadowTexture = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(3.2, 3.2);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.position.y = -1.17;
    stageGroup.add(shadowPlane);

    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 0.28, 0);
    stageGroup.add(coreGroup);

    const coreGeo = new THREE.IcosahedronGeometry(0.76, 3);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      metalness: 0.08,
      roughness: 0.08,
      transmission: isSoftwareGl ? 0 : 0.92,
      thickness: 1.4,
      ior: 1.48,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.5,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.castShadow = true;
    coreGroup.add(coreMesh);

    const cageGeo = new THREE.IcosahedronGeometry(0.95, 1);
    const cageMat = new THREE.MeshStandardMaterial({
      color: '#e4e4e7',
      wireframe: true,
      metalness: 0.85,
      roughness: 0.25,
      transparent: true,
      opacity: 0.32,
    });
    const cageMesh = new THREE.Mesh(cageGeo, cageMat);
    coreGroup.add(cageMesh);

    const ringRadii = [1.45, 1.88, 2.32];
    const rings: THREE.Mesh[] = [];
    const ringGeos: THREE.BufferGeometry[] = [];
    const ringMats: THREE.Material[] = [];

    ringRadii.forEach((r, idx) => {
      const geo = new THREE.TorusGeometry(r, 0.02 + idx * 0.004, 18, 96);
      const mat = new THREE.MeshStandardMaterial({
        color: idx === 1 ? '#d4d4dc' : '#858592',
        metalness: 0.88,
        roughness: 0.24,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.position.copy(coreGroup.position);
      ring.rotation.x = idx * 0.65;
      ring.rotation.y = idx * 0.45;
      ring.castShadow = true;
      stageGroup.add(ring);
      rings.push(ring);
      ringGeos.push(geo);
      ringMats.push(mat);
    });

    const BAR_COUNT = 48;
    const barGeo = new THREE.BoxGeometry(0.062, 1, 0.062);
    const barMat = new THREE.MeshStandardMaterial({
      color: '#b8b8c4',
      metalness: 0.76,
      roughness: 0.32,
    });
    const waveBars = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
    waveBars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    waveBars.castShadow = true;
    waveBars.receiveShadow = true;
    stageGroup.add(waveBars);

    const PARTICLE_COUNT = 220;
    const particleGeo = new THREE.BufferGeometry();
    const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const theta = (i / PARTICLE_COUNT) * Math.PI * 10;
      const radius = 3.2 + (i % 7) * 0.52;
      particlePositions[i * 3] = Math.cos(theta) * radius;
      particlePositions[i * 3 + 1] = ((i % 24) - 12) * 0.34;
      particlePositions[i * 3 + 2] = Math.sin(theta) * radius;
    }
    particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.032,
      transparent: true,
      opacity: 0.45,
      sizeAttenuation: true,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    particles.frustumCulled = false;
    scene.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointerRef.current.y = -(e.clientY / window.innerHeight) * 2 + 1;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    };
    window.addEventListener('resize', onResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => onResize()) : null;
    resizeObserver?.observe(mount);

    const _dummy = new THREE.Object3D();
    const _targetCamPos = new THREE.Vector3();
    const _targetLookAt = new THREE.Vector3();
    const _currentLookAt = new THREE.Vector3(0, 0.2, 0);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();

      const p = scrollProgressRef.current * (SLIDES.length - 1);
      const sA = SLIDES[Math.min(SLIDES.length - 1, Math.floor(p))];
      const sB = SLIDES[Math.min(SLIDES.length - 1, Math.ceil(p))];
      const alpha = p - Math.floor(p);

      const freq = THREE.MathUtils.lerp(sA.waveFreq, sB.waveFreq, alpha);
      const amp = THREE.MathUtils.lerp(sA.waveAmp, sB.waveAmp, alpha);
      const spread = THREE.MathUtils.lerp(sA.ringSpread, sB.ringSpread, alpha);
      const mountW = mount?.clientWidth || window.innerWidth;
      const offsetFactor = mountW >= 960 ? 1 : mountW >= 680 ? 0.55 : 0;
      const targetStageX = THREE.MathUtils.lerp(sA.stageX, sB.stageX, alpha) * offsetFactor;
      stageGroup.position.x = THREE.MathUtils.damp(stageGroup.position.x, targetStageX, 4.2, delta);

      pulseImpulseRef.current = THREE.MathUtils.damp(pulseImpulseRef.current, 0, 3.2, delta);
      const pulseBoost = pulseImpulseRef.current;

      _targetCamPos.set(
        THREE.MathUtils.lerp(sA.cameraPos[0], sB.cameraPos[0], alpha) + pointerRef.current.x * 0.35,
        THREE.MathUtils.lerp(sA.cameraPos[1], sB.cameraPos[1], alpha) + pointerRef.current.y * 0.22,
        THREE.MathUtils.lerp(sA.cameraPos[2], sB.cameraPos[2], alpha)
      );
      _targetLookAt.set(
        THREE.MathUtils.lerp(sA.lookAt[0], sB.lookAt[0], alpha) + targetStageX * 0.35,
        THREE.MathUtils.lerp(sA.lookAt[1], sB.lookAt[1], alpha),
        THREE.MathUtils.lerp(sA.lookAt[2], sB.lookAt[2], alpha)
      );
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 4.2, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 4.2, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 4.2, delta);
      _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _targetLookAt.x, 4.5, delta);
      _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _targetLookAt.y, 4.5, delta);
      _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _targetLookAt.z, 4.5, delta);
      camera.lookAt(_currentLookAt);

      const coreScale = 1 + Math.sin(elapsed * 2.2) * 0.045 + pulseBoost * 0.22;
      coreGroup.scale.setScalar(coreScale);
      coreGroup.rotation.y = elapsed * 0.35 + scrollProgressRef.current * Math.PI * 1.8;
      coreGroup.rotation.x = Math.sin(elapsed * 0.5) * 0.2 + scrollProgressRef.current * 0.45;

      rings.forEach((ring, idx) => {
        const dir = idx % 2 === 0 ? 1 : -1;
        ring.rotation.x += delta * (0.22 + idx * 0.08) * dir;
        ring.rotation.y += delta * (0.3 - idx * 0.05);
        const s = THREE.MathUtils.damp(
          ring.scale.x,
          spread + pulseBoost * 0.14 * (idx + 1),
          5,
          delta
        );
        ring.scale.setScalar(s);
      });

      for (let i = 0; i < BAR_COUNT; i++) {
        const t = i / BAR_COUNT;
        const angle = t * Math.PI * 2 + elapsed * 0.25 + scrollProgressRef.current * 1.4;
        const radius =
          2.68 + Math.sin(t * Math.PI * 4 - elapsed * 1.6) * (0.14 + pulseBoost * 0.28);
        const harmonic =
          Math.abs(Math.sin(t * Math.PI * freq * 2 - elapsed * 2.8)) * 0.85 +
          Math.abs(Math.cos(t * Math.PI * 6 + elapsed * 1.9)) * 0.35;
        const barHeight = Math.max(
          0.18,
          harmonic * amp +
            pulseBoost * 1.45 * Math.sin(t * Math.PI * 8 - elapsed * 8) ** 2
        );

        _dummy.position.set(
          Math.cos(angle) * radius,
          -0.8 + barHeight * 0.45,
          Math.sin(angle) * radius
        );
        _dummy.rotation.set(0, -angle, 0);
        _dummy.scale.set(1, barHeight, 1);
        _dummy.updateMatrix();
        waveBars.setMatrixAt(i, _dummy.matrix);
      }
      waveBars.instanceMatrix.needsUpdate = true;

      particles.rotation.y = elapsed * 0.04 + scrollProgressRef.current * 0.7;
      particles.position.y = Math.sin(scrollProgressRef.current * Math.PI) * 0.6;
      dialMesh.rotation.y = -elapsed * 0.08 - scrollProgressRef.current * 1.1;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();

      pedestalGeo.dispose();
      pedestalMat.dispose();
      dialGeo.dispose();
      dialMat.dispose();
      dialTexture.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTexture.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      cageGeo.dispose();
      cageMat.dispose();
      ringGeos.forEach((g) => g.dispose());
      ringMats.forEach((m) => m.dispose());
      barGeo.dispose();
      barMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  const getParallaxStyle = (idx: number) => {
    const center = idx / (SLIDES.length - 1);
    const dist = scrollProgress - center;
    const translateY = Math.round(dist * -36);
    const opacity = Math.max(0.45, 1 - Math.abs(dist) * 1.45);
    const scale = Math.max(0.96, 1 - Math.abs(dist) * 0.07);
    return {
      transform: `translate3d(0, ${translateY}px, 0) scale(${scale.toFixed(3)})`,
      opacity: Number(opacity.toFixed(3)),
    };
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Continuous top hairline scroll bar — docked directly under the locked 56px navbar */}
      <div
        aria-hidden="true"
        style={{ right: dockedRightPx > 0 ? `${dockedRightPx}px` : 0 }}
        className="fixed top-14 left-0 z-30 h-[2px] pointer-events-none"
      >
        <div
          className="h-full bg-white/80 transition-[width] duration-75"
          style={{ width: `${Math.round(scrollProgress * 100)}%` }}
        />
      </div>

      {/* Fixed Interactive Three.js WebGL Stage (below locked navbar & bounded left of docked SidePanel) */}
      <div
        ref={canvasMountRef}
        aria-label="Interactive 3D acoustic synthesizer stage"
        style={{ right: dockedRightPx > 0 ? `${dockedRightPx}px` : 0 }}
        className="fixed top-14 bottom-0 left-0 z-0 pointer-events-none"
      />

      {/* Minimal Left-Edge Slide Rail (Only visible when workspace >= 1180px so it never overlaps cards) */}
      <div
        aria-label="Homepage chapters"
        className="fixed left-4 top-[calc(50%+1.75rem)] -translate-y-1/2 z-20 hidden @[1180px]:flex flex-col gap-2 pointer-events-auto"
      >
        {SLIDES.map((s) => {
          const isCurrent = activeSlide === s.index;
          return (
            <button
              key={s.code}
              type="button"
              onClick={() => scrollToSlide(s.index)}
              aria-label={`Jump to ${s.eyebrow}`}
              className={`vw-btn-sheen flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-mono transition-all ${
                isCurrent
                  ? 'bg-white text-black font-semibold'
                  : 'vw-glass-stage text-zinc-300 hover:text-white'
              }`}
            >
              <span>{s.code}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable 5-Chapter Interactive Showcase */}
      <div className="relative z-10 mx-auto max-w-6xl px-4 @[640px]:px-6 space-y-6">
        {/* CHAPTER 01: Hero & Core Studio Architecture */}
        <section
          ref={(el) => {
            slideRefs.current[0] = el;
          }}
          className="min-h-[78dvh] flex items-center justify-start py-10"
        >
          <article
            style={getParallaxStyle(0)}
            className="vw-glass-stage w-full max-w-2xl rounded-3xl p-6 @[640px]:p-9 transition-all duration-300"
          >
            <div className="flex items-center justify-between gap-3 text-xs font-mono uppercase tracking-wider text-zinc-300">
              <span className="flex items-center gap-2 text-white">
                <Mic className="size-3.5" />
                {userName ? `Welcome back, ${userName}` : 'Studio Core'}
              </span>
              <span>01 / 05</span>
            </div>

            <h1
              className="mt-4 font-display text-3xl @[640px]:text-5xl font-semibold tracking-tight text-white leading-[1.06]"
              style={{ textWrap: 'balance' }}
            >
              Sculpt studio AI voices, soundscapes, and synced video narration.
            </h1>

            <p className="mt-4 text-sm @[640px]:text-base leading-relaxed text-zinc-200">
              Zero login friction, browser-local caching, and real-time multi-engine voice failover.
              Write any script, mix 23 ambient sound beds, and master synced video captions directly
              in your browser.
            </p>

            {/* Real Live Studio Stats Grid */}
            <div className="mt-6 grid grid-cols-2 @[540px]:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-white/15 bg-[#09090d]/92 p-3">
                <p className="font-mono text-lg font-semibold text-white">
                  {VOICE_CATALOG.length}
                </p>
                <p className="text-[11px] text-zinc-300">Neural Voices</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-[#09090d]/92 p-3">
                <p className="font-mono text-lg font-semibold text-white">
                  {BACKGROUND_SOUND_OPTIONS.length - 1}
                </p>
                <p className="text-[11px] text-zinc-300">Ambient Beds</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-[#09090d]/92 p-3">
                <p className="font-mono text-lg font-semibold text-white">
                  {LANGUAGE_OPTIONS.length}
                </p>
                <p className="text-[11px] text-zinc-300">Global Languages</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-[#09090d]/92 p-3">
                <p className="font-mono text-lg font-semibold text-white">3-Tier</p>
                <p className="text-[11px] text-zinc-300">API Failover</p>
              </div>
            </div>

            {/* Real-Time Global Community Counters Mini Section (Firestore) */}
            <div
              aria-label="Live VocalWave usage stats"
              className="mt-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-xl border border-white/15 bg-[#09090d]/92 px-4 py-2.5"
            >
              <div className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-zinc-400">
                <span
                  aria-hidden="true"
                  className="size-1.5 rounded-full bg-white animate-pulse"
                />
                <span>Live Stats</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <div className="inline-flex items-center gap-2">
                  <Users className="size-3.5 text-zinc-300 shrink-0" />
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {!globalStats || globalStats.loading ? (
                      <LoadingWaveInline tone="light" />
                    ) : globalStats.error ? (
                      '—'
                    ) : (
                      globalStats.totalUsers.toLocaleString()
                    )}
                  </span>
                  <span className="text-[11px] text-zinc-300">Users Joined</span>
                </div>

                <div className="inline-flex items-center gap-2">
                  <AudioLines className="size-3.5 text-zinc-300 shrink-0" />
                  <span className="font-mono text-sm font-semibold text-white tabular-nums">
                    {!globalStats || globalStats.loading ? (
                      <LoadingWaveInline tone="light" />
                    ) : globalStats.error ? (
                      '—'
                    ) : (
                      globalStats.totalVoices.toLocaleString()
                    )}
                  </span>
                  <span className="text-[11px] text-zinc-300">Voices Generated</span>
                </div>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <InteractiveCtaButton
                label="Open Voice Generator"
                hoverLabel="Start Creating"
                icon={<Sparkles className="size-3.5" />}
                onClick={onEnterStudio}
              />
              <SplitActionButton
                variant="subtle"
                label="Audition Voices"
                icon={<ArrowRight className="size-4" />}
                onClick={onOpenVoices}
              />
            </div>

            <div className="mt-6 flex items-center gap-2 border-t border-white/12 pt-4 text-xs text-zinc-300">
              <ArrowDown className="size-3.5 animate-bounce text-white shrink-0" />
              <span>Scroll down to audition voices, test 23 soundscapes, and inspect workflows</span>
            </div>
          </article>
        </section>

        {/* CHAPTER 02: Real 6 Studio Voice Cast with Live Instant Playback */}
        <section
          ref={(el) => {
            slideRefs.current[1] = el;
          }}
          className="min-h-[82vh] flex items-center justify-end py-10"
        >
          <article
            style={getParallaxStyle(1)}
            className="vw-glass-stage w-full max-w-3xl rounded-3xl p-6 @[640px]:p-8 transition-all duration-300 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-300">
                  <Radio className="size-3.5 text-white" />
                  Pre-Cached Studio Cast · Instant Audition
                </span>
                <h2 className="mt-1.5 font-display text-2xl @[640px]:text-4xl font-semibold tracking-tight text-white">
                  Hear the 6 core VocalWave voices live.
                </h2>
              </div>
              <span className="font-mono text-xs text-zinc-300">02 / 05</span>
            </div>

            <div className="grid grid-cols-1 @[580px]:grid-cols-2 gap-3">
              {VOICE_CATALOG.map((voice) => {
                const isPlaying = playingDemoVoiceId === voice.id;
                return (
                  <div
                    key={voice.id}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-white/15 bg-[#09090d]/92 p-4 transition-colors hover:border-white/35"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-white">
                          {voice.name}
                        </h3>
                        <span className="text-[11px] font-mono text-zinc-300">
                          {voice.gender} · {voice.accent}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-zinc-200">{voice.tone}</p>
                      <p className="text-xs leading-relaxed text-zinc-300 line-clamp-2">
                        {voice.description}
                      </p>
                    </div>

                    {onPlayDemoVoice && (
                      <button
                        type="button"
                        onClick={() => {
                          pulseImpulseRef.current = 0.85;
                          onPlayDemoVoice(voice.id, voice.demoUrl);
                        }}
                        aria-label={isPlaying ? `Pause ${voice.name}` : `Play ${voice.name} sample`}
                        className={`flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                          isPlaying
                            ? 'bg-white text-black'
                            : 'border border-white/25 bg-white/[0.08] text-white hover:bg-white hover:text-black'
                        }`}
                      >
                        {isPlaying ? (
                          <Pause className="size-3.5 fill-current" />
                        ) : (
                          <Play className="size-3.5 fill-current ml-0.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/12 pt-4">
              <p className="text-xs text-zinc-300">
                Supports <span className="text-white font-medium">Calm, Energetic, Whisper, Urgent</span> &amp;{' '}
                <span className="text-white font-medium">Professional</span> emotion tags plus{' '}
                <span className="font-mono text-white">[0.5s]</span> / <span className="font-mono text-white">[1s]</span> pauses.
              </p>
              <SplitActionButton
                label="Browse Directory"
                icon={<ArrowRight className="size-4" />}
                onClick={onOpenVoices}
              />
            </div>
          </article>
        </section>

        {/* CHAPTER 03: 7 Creator Purpose Presets & 23 Playable Ambient Soundscapes */}
        <section
          ref={(el) => {
            slideRefs.current[2] = el;
          }}
          className="min-h-[82vh] flex items-center justify-start py-10"
        >
          <article
            style={getParallaxStyle(2)}
            className="vw-glass-stage w-full max-w-3xl rounded-3xl p-6 @[640px]:p-8 transition-all duration-300 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-300">
                  <Waves className="size-3.5 text-white" />
                  Purpose Presets &amp; 23 Background Beds
                </span>
                <h2 className="mt-1.5 font-display text-2xl @[640px]:text-4xl font-semibold tracking-tight text-white">
                  Studio pacing tuned per format, layered with live ambience.
                </h2>
              </div>
              <span className="font-mono text-xs text-zinc-300">03 / 05</span>
            </div>

            {/* Real 7 Purpose Presets */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-zinc-200">7 Creator Purpose Presets</p>
              <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[760px]:grid-cols-3 gap-2.5">
                {PURPOSE_PRESETS.slice(0, 6).map((preset) => (
                  <div
                    key={preset.id}
                    className="rounded-xl border border-white/15 bg-[#09090d]/92 p-3"
                  >
                    <p className="text-xs font-semibold text-white">{preset.label}</p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-300">
                      {preset.deliveryStyle} · {preset.emotion} · {preset.speed.toFixed(2)}x
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Real Playable 6.5s Ambient Soundscapes */}
            <div className="space-y-2.5 border-t border-white/12 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Volume2 className="size-3.5" />
                  Sample 6 of 23 Custom Ambient Soundscapes (6.5s Demo)
                </p>
                <span className="text-[11px] text-zinc-300">DSP mixed at studio WAV bitrate</span>
              </div>

              <div className="grid grid-cols-1 @[520px]:grid-cols-2 @[760px]:grid-cols-3 gap-2.5">
                {FEATURED_SOUNDSCAPES.map((id) => {
                  const bg = BACKGROUND_SOUND_OPTIONS.find((item) => item.value === id);
                  if (!bg) return null;
                  const active = playingBgPreview === bg.value;
                  return (
                    <div
                      key={bg.value}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-[#09090d]/92 p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">{bg.label}</p>
                        <p className="truncate text-[11px] text-zinc-300">{bg.category}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePreviewAmbient(bg.value)}
                        aria-label={active ? `Stop ${bg.label}` : `Play ${bg.label} 6.5s demo`}
                        className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                          active
                            ? 'bg-white text-black'
                            : 'border border-white/25 bg-white/[0.08] text-white hover:bg-white hover:text-black'
                        }`}
                      >
                        {active ? (
                          <Square className="size-3 fill-current" />
                        ) : (
                          <Play className="size-3 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <InteractiveCtaButton
                label="Test All 23 Sounds in Studio"
                hoverLabel="Open Soundboard"
                icon={<Volume2 className="size-3.5" />}
                onClick={onEnterStudio}
              />
            </div>
          </article>
        </section>

        {/* CHAPTER 04: Video Voiceovers, Timeline Trimming & Caption Styling */}
        <section
          ref={(el) => {
            slideRefs.current[3] = el;
          }}
          className="min-h-[82vh] flex items-center justify-end py-10"
        >
          <article
            style={getParallaxStyle(3)}
            className="vw-glass-stage w-full max-w-3xl rounded-3xl p-6 @[640px]:p-8 transition-all duration-300 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-300">
                  <Film className="size-3.5 text-white" />
                  Video Voiceover &amp; Caption Engine
                </span>
                <h2 className="mt-1.5 font-display text-2xl @[640px]:text-4xl font-semibold tracking-tight text-white">
                  Sync AI voiceovers onto MP4, MOV, or WebM timelines.
                </h2>
              </div>
              <span className="font-mono text-xs text-zinc-300">04 / 05</span>
            </div>

            <div className="grid grid-cols-1 @[580px]:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/15 bg-[#09090d]/92 p-4 space-y-1.5">
                <p className="text-xs font-semibold text-white">Frame-Accurate Trim &amp; Mix</p>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Drop local video clips directly in the browser, set trim In/Out points, duck
                  original clip audio independently, and attach any generated or cached voiceover.
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-[#09090d]/92 p-4 space-y-1.5">
                <p className="text-xs font-semibold text-white">Export SRT, VTT &amp; Burned WebM</p>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Auto-segment timed subtitle blocks from scripts and render burned-in video
                  captures alongside downloadable <span className="font-mono text-white">.srt</span>{' '}
                  and <span className="font-mono text-white">.vtt</span> caption files.
                </p>
              </div>
            </div>

            {/* Real 5 Caption Presets */}
            <div className="space-y-2 border-t border-white/12 pt-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Layers className="size-3.5 text-white" />
                5 Real-Time Video Caption Presets
              </p>
              <div className="flex flex-wrap gap-2">
                {CAPTION_STYLE_OPTIONS.map((style) => (
                  <span
                    key={style.value}
                    className="rounded-lg border border-white/15 bg-[#09090d]/92 px-3 py-1.5 text-xs font-medium text-zinc-200"
                  >
                    {style.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <SplitActionButton
                label="Open Video Studio"
                icon={<Film className="size-4" />}
                onClick={onOpenVoiceovers}
              />
              <button
                type="button"
                onClick={onOpenDocs}
                className="vw-btn-sheen inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#09090d]/90 px-4 py-2 text-xs font-medium text-zinc-200 hover:border-white/45 hover:text-white"
              >
                <BookOpen className="size-3.5" />
                Inspect Failover Docs
              </button>
            </div>
          </article>
        </section>

        {/* CHAPTER 05: 12 Global Languages & Zero-Login Local IndexedDB Vault */}
        <section
          ref={(el) => {
            slideRefs.current[4] = el;
          }}
          className="min-h-[78vh] flex items-center justify-start py-10"
        >
          <article
            style={getParallaxStyle(4)}
            className="vw-glass-stage w-full max-w-3xl rounded-3xl p-6 @[640px]:p-8 transition-all duration-300 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-zinc-300">
                  <HardDrive className="size-3.5 text-white" />
                  Local IndexedDB Vault &amp; 12 Languages
                </span>
                <h2 className="mt-1.5 font-display text-2xl @[640px]:text-4xl font-semibold tracking-tight text-white">
                  Instant local caching with zero accounts required.
                </h2>
              </div>
              <span className="font-mono text-xs text-zinc-300">05 / 05</span>
            </div>

            <div className="grid grid-cols-1 @[580px]:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/15 bg-[#09090d]/92 p-4 space-y-1">
                <p className="font-mono text-2xl font-semibold text-white">{trackCount}</p>
                <p className="text-xs font-semibold text-white">Clips in Browser Library</p>
                <p className="text-xs text-zinc-300">
                  Stored privately in your device IndexedDB with automatic object-URL memory cleanup.
                </p>
              </div>
              <div className="rounded-2xl border border-white/15 bg-[#09090d]/92 p-4 space-y-1">
                <p className="font-mono text-2xl font-semibold text-white">{offlineCount}</p>
                <p className="text-xs font-semibold text-white">Offline-Ready Mixes</p>
                <p className="text-xs text-zinc-300">
                  Bundle voiceovers into named playlists and export MP3, WAV, SRT, or VTT anytime.
                </p>
              </div>
            </div>

            {/* Real 12 Supported Languages */}
            <div className="space-y-2 border-t border-white/12 pt-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Globe2 className="size-3.5 text-white" />
                12 Supported Synthesis Languages
              </p>
              <div className="flex flex-wrap gap-1.5">
                {LANGUAGE_OPTIONS.map((lang) => (
                  <span
                    key={lang.value}
                    className="rounded-md border border-white/15 bg-[#09090d]/92 px-2.5 py-1 text-[11px] text-zinc-200"
                  >
                    {lang.label} <span className="text-zinc-400">· {lang.nativeName}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <InteractiveCtaButton
                label="Open Audio Library"
                hoverLabel="View Saved Clips"
                icon={<HardDrive className="size-3.5" />}
                onClick={onOpenLibrary}
              />
              <SplitActionButton
                variant="subtle"
                label="Start Generating"
                icon={<Sparkles className="size-4" />}
                onClick={onEnterStudio}
              />
            </div>
          </article>
        </section>
      </div>
    </div>
  );
}
