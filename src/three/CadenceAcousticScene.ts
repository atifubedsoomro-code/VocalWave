import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type ScenePreset = 'briefing' | 'dialogue' | 'multilingual';

export interface SceneTelemetry {
  scrollProgress: number;
  hoveredBar: number | null;
  pulseEnergy: number;
}

export interface CadenceSceneOptions {
  container: HTMLElement;
  onPulse?: (barIndex: number) => void;
  onTelemetry?: (telemetry: SceneTelemetry) => void;
}

export class CadenceAcousticScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget;

  private rootGroup: THREE.Group;
  private coreMesh: THREE.Mesh;
  private coreWireframe: THREE.LineSegments;
  private gimbalOuter: THREE.Mesh;
  private gimbalMid: THREE.Mesh;
  private gimbalInner: THREE.Mesh;
  private lensDisc: THREE.Mesh;
  private waveBars: THREE.InstancedMesh;
  private waveCaps: THREE.InstancedMesh;
  private particleField: THREE.Points;

  private barCount = 48;
  private dummy = new THREE.Object3D();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private pointerTargetX = 0;
  private pointerTargetY = 0;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerDownMoved = false;

  private scrollProgress = 0;
  private dampedScroll = 0;
  private explodeFactor = 0;
  private preset: ScenePreset = 'briefing';
  private hoveredBar: number | null = null;
  private pulseEnergy = 0;
  private pulseOriginIndex = 24;

  private clock = new THREE.Clock();
  private rafId: number | null = null;
  private isDisposed = false;
  private isSoftwareGl = false;
  private prefersReducedMotion = false;
  private lastTelemetryAt = 0;

  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private onPulse?: (barIndex: number) => void;
  private onTelemetry?: (telemetry: SceneTelemetry) => void;

  constructor(options: CadenceSceneOptions) {
    this.container = options.container;
    this.onPulse = options.onPulse;
    this.onTelemetry = options.onTelemetry;

    this.prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    const gl = this.renderer.getContext();
    const dbgInfo = gl.getExtension('WEBGL_DEBUG_RENDERER_INFO');
    const rendererStr = dbgInfo ? gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) : '';
    this.isSoftwareGl = /swiftshader|llvmpipe|software/i.test(String(rendererStr));

    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(0x000000, 1);

    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.FogExp2(0x000000, 0.048);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    this.camera.position.set(0, 0.4, 8.6);

    // Studio IBL environment
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();
    this.pmremGenerator.dispose();

    // 3-Point Monochrome Studio Lighting
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.4);
    keyLight.position.set(5.5, 6.5, 6.0);
    this.scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0xd4e4ff, 0x09090b, 0.85);
    this.scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.9);
    rimLight.position.set(-6.0, -2.5, -5.0);
    this.scene.add(rimLight);

    // Composite Hero Assembly
    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    // 1. Acoustic Titanium Core + Precision Wireframe Lattice
    const coreGeo = new THREE.IcosahedronGeometry(0.95, 1);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xd4d4d8,
      metalness: 0.92,
      roughness: 0.18,
    });
    this.coreMesh = new THREE.Mesh(coreGeo, coreMat);
    this.rootGroup.add(this.coreMesh);

    const edgesGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.18, 1));
    const edgesMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
    });
    this.coreWireframe = new THREE.LineSegments(edgesGeo, edgesMat);
    this.rootGroup.add(this.coreWireframe);

    // 2. Three Orthogonal Machined Gimbal Rings
    const ringMatOuter = new THREE.MeshStandardMaterial({
      color: 0xe4e4e7,
      metalness: 0.88,
      roughness: 0.22,
    });
    const ringMatMid = new THREE.MeshStandardMaterial({
      color: 0x71717a,
      metalness: 0.9,
      roughness: 0.28,
    });
    const ringMatInner = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.65,
      roughness: 0.15,
    });

    const outerGeo = new THREE.TorusGeometry(2.35, 0.045, 20, 96);
    const midGeo = new THREE.TorusGeometry(1.88, 0.032, 16, 84);
    const innerGeo = new THREE.TorusGeometry(1.45, 0.025, 16, 72);

    this.gimbalOuter = new THREE.Mesh(outerGeo, ringMatOuter);
    this.gimbalMid = new THREE.Mesh(midGeo, ringMatMid);
    this.gimbalInner = new THREE.Mesh(innerGeo, ringMatInner);

    this.gimbalMid.rotation.x = Math.PI * 0.32;
    this.gimbalInner.rotation.y = Math.PI * 0.42;

    this.rootGroup.add(this.gimbalOuter, this.gimbalMid, this.gimbalInner);

    // 3. Optical Glass Resonance Halo (safe for Software GL — no transmission)
    const discGeo = new THREE.RingGeometry(1.22, 1.82, 64);
    const discMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.15,
      roughness: 0.12,
      clearcoat: this.isSoftwareGl ? 0.35 : 0.95,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
    });
    this.lensDisc = new THREE.Mesh(discGeo, discMat);
    this.rootGroup.add(this.lensDisc);

    // 4. InstancedMesh 48 Acoustic Soundwave Pillars + Caps
    const barGeo = new THREE.CylinderGeometry(0.046, 0.046, 1, 12);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xf4f4f5,
      metalness: 0.78,
      roughness: 0.2,
    });
    this.waveBars = new THREE.InstancedMesh(barGeo, barMat, this.barCount);
    this.waveBars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rootGroup.add(this.waveBars);

    const capGeo = new THREE.SphereGeometry(0.056, 10, 10);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.35,
      metalness: 0.3,
      roughness: 0.15,
    });
    this.waveCaps = new THREE.InstancedMesh(capGeo, capMat, this.barCount);
    this.waveCaps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rootGroup.add(this.waveCaps);

    // 5. Monochrome Ambient Depth Dust
    const particleCount = 260;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 4.5 + Math.random() * 11;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.7;
      positions[i * 3 + 2] = r * Math.cos(phi) - 2.0;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xa1a1aa,
      size: 0.045,
      transparent: true,
      opacity: 0.48,
      sizeAttenuation: true,
    });
    this.particleField = new THREE.Points(pGeo, pMat);
    this.scene.add(this.particleField);

    this.geometries.push(coreGeo, edgesGeo, outerGeo, midGeo, innerGeo, discGeo, barGeo, capGeo, pGeo);
    this.materials.push(
      coreMat,
      edgesMat,
      ringMatOuter,
      ringMatMid,
      ringMatInner,
      discMat,
      barMat,
      capMat,
      pMat
    );

    this.bindEvents();
    this.scheduleNextFrame();
  }

  public setPreset(nextPreset: ScenePreset): void {
    this.preset = nextPreset;
    this.triggerPulse(Math.floor(this.barCount / 2));
  }

  public triggerPulse(barIndex = 24): void {
    this.pulseEnergy = 1.0;
    this.pulseOriginIndex = barIndex;
    this.onPulse?.(barIndex);
  }

  public resetCameraOrientation(): void {
    this.dragOffsetX = 0;
    this.dragOffsetY = 0;
  }

  private handleResize = () => {
    if (this.isDisposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private handleScroll = () => {
    const docHeight = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight
    );
    this.scrollProgress = Math.min(1, Math.max(0, window.scrollY / docHeight));
  };

  private handlePointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
    this.pointer.set(nx, ny);
    this.pointerTargetX = nx;
    this.pointerTargetY = ny;

    if (this.isDragging) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        this.pointerDownMoved = true;
      }
      this.dragOffsetY += dx * 0.006;
      this.dragOffsetX = Math.max(-0.85, Math.min(0.85, this.dragOffsetX + dy * 0.005));
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private handlePointerDown = (e: PointerEvent) => {
    // Only capture drag when interacting on open canvas area (not clicking UI buttons/inputs)
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, a, input, select, [role="tab"], [role="button"]')) {
      return;
    }
    this.isDragging = true;
    this.pointerDownMoved = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerUp = () => {
    if (this.isDragging && !this.pointerDownMoved && this.hoveredBar !== null) {
      this.triggerPulse(this.hoveredBar);
    }
    this.isDragging = false;
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('scroll', this.handleScroll, { passive: true });
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.handleScroll();
  }

  private scheduleNextFrame(): void {
    if (this.isDisposed) return;
    if (this.isSoftwareGl) {
      this.rafId = requestAnimationFrame(() => {
        setTimeout(() => this.tick(), 24);
      });
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.isDisposed) return;

    const dt = Math.min(0.05, this.clock.getDelta() || 0.016);
    const elapsed = this.clock.elapsedTime;
    const motionScale = this.prefersReducedMotion ? 0.15 : 1.0;

    // Smoothly damp scroll progress & pulse decay
    this.dampedScroll = THREE.MathUtils.damp(this.dampedScroll, this.scrollProgress, 5.5, dt);
    this.pulseEnergy = THREE.MathUtils.damp(this.pulseEnergy, 0, 3.2, dt);

    const s = this.dampedScroll;

    // Scroll-choreographed exploded view peak in Chapter 2 (around s = 0.35..0.55)
    const targetExplode = Math.sin(Math.min(1, Math.max(0, (s - 0.15) / 0.55)) * Math.PI);
    this.explodeFactor = THREE.MathUtils.damp(this.explodeFactor, targetExplode, 5.0, dt);

    // Camera choreography across 4 chapters
    const targetCamX =
      s < 0.3
        ? THREE.MathUtils.lerp(1.25, -1.35, s / 0.3)
        : s < 0.65
          ? THREE.MathUtils.lerp(-1.35, 1.4, (s - 0.3) / 0.35)
          : THREE.MathUtils.lerp(1.4, 0, (s - 0.65) / 0.35);

    const targetCamY = Math.sin(s * Math.PI * 1.5) * 1.1 + this.pointerTargetY * 0.25;
    const targetCamZ =
      s < 0.5
        ? THREE.MathUtils.lerp(8.4, 6.9, s / 0.5)
        : THREE.MathUtils.lerp(6.9, 7.8, (s - 0.5) / 0.5);

    this.camera.position.x = THREE.MathUtils.damp(
      this.camera.position.x,
      targetCamX + this.pointerTargetX * 0.35,
      4.5,
      dt
    );
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 4.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 4.5, dt);
    this.camera.lookAt(0, 0, 0);

    // Root rotation driven by scroll + manual pointer drag + subtle idle drift
    const targetRotY = s * Math.PI * 1.6 + this.dragOffsetY + elapsed * 0.12 * motionScale;
    const targetRotX = Math.sin(s * Math.PI) * 0.38 + this.dragOffsetX + this.pointerTargetY * 0.14;
    this.rootGroup.rotation.y = THREE.MathUtils.damp(this.rootGroup.rotation.y, targetRotY, 6, dt);
    this.rootGroup.rotation.x = THREE.MathUtils.damp(this.rootGroup.rotation.x, targetRotX, 6, dt);

    // Core + Exploded Gimbal Layer Separation
    const coreScale = 1 + this.pulseEnergy * 0.12;
    this.coreMesh.scale.setScalar(coreScale);
    this.coreMesh.rotation.y = elapsed * 0.35 * motionScale;
    this.coreWireframe.rotation.y = -elapsed * 0.22 * motionScale;
    this.coreWireframe.scale.setScalar(1 + this.explodeFactor * 0.22 + this.pulseEnergy * 0.16);

    this.gimbalOuter.position.z = -this.explodeFactor * 1.15;
    this.gimbalOuter.rotation.z = elapsed * 0.18 * motionScale;
    this.gimbalMid.position.z = this.explodeFactor * 0.65;
    this.gimbalMid.rotation.y = elapsed * 0.28 * motionScale + s * 1.4;
    this.gimbalInner.position.z = this.explodeFactor * 1.25;
    this.gimbalInner.rotation.x = elapsed * 0.32 * motionScale;

    this.lensDisc.position.z = -this.explodeFactor * 0.45;
    this.lensDisc.rotation.z = -elapsed * 0.12 * motionScale;

    // Raycast against instanced acoustic wave bars
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.waveBars, false);
    this.hoveredBar = hits.length > 0 && hits[0].instanceId !== undefined ? hits[0].instanceId : null;

    // Animate 48 soundwave bars around a harmonic orbital crown
    const orbitRadius = 2.85 + this.explodeFactor * 0.55;
    for (let i = 0; i < this.barCount; i++) {
      const angle = (i / this.barCount) * Math.PI * 2;
      const presetFreq =
        this.preset === 'briefing' ? 3 : this.preset === 'dialogue' ? 2 : 5;
      const baseWave =
        0.55 +
        0.48 * Math.sin(angle * presetFreq + elapsed * 2.2 * motionScale + s * 5.0) +
        0.22 * Math.cos(angle * 7 - elapsed * 1.6 * motionScale);

      // Proximity ripple from click pulse or hover
      const ringDist = Math.min(
        Math.abs(i - this.pulseOriginIndex),
        this.barCount - Math.abs(i - this.pulseOriginIndex)
      );
      const pulseBoost = this.pulseEnergy * Math.exp(-ringDist * 0.22) * 1.35;
      const hoverBoost =
        this.hoveredBar !== null
          ? Math.exp(
              -Math.min(
                Math.abs(i - this.hoveredBar),
                this.barCount - Math.abs(i - this.hoveredBar)
              ) * 0.35
            ) * 0.55
          : 0;

      const barHeight = Math.max(0.28, baseWave + pulseBoost + hoverBoost);
      const x = Math.cos(angle) * orbitRadius;
      const z = Math.sin(angle) * orbitRadius;
      const y =
        (this.preset === 'dialogue' ? (i % 2 === 0 ? 0.14 : -0.14) : 0) +
        Math.sin(angle * 2 + s * Math.PI * 2) * this.explodeFactor * 0.32;

      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, -angle, 0);
      this.dummy.scale.set(1, barHeight, 1);
      this.dummy.updateMatrix();
      this.waveBars.setMatrixAt(i, this.dummy.matrix);

      // Floating cap sphere perched just above each harmonic bar
      this.dummy.position.set(x, y + barHeight * 0.5 + 0.1, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(this.hoveredBar === i ? 1.45 : 1.0);
      this.dummy.updateMatrix();
      this.waveCaps.setMatrixAt(i, this.dummy.matrix);
    }
    this.waveBars.instanceMatrix.needsUpdate = true;
    this.waveCaps.instanceMatrix.needsUpdate = true;

    this.particleField.rotation.y = elapsed * 0.025 * motionScale + s * 0.5;

    this.renderer.render(this.scene, this.camera);

    if (this.onTelemetry && elapsed - this.lastTelemetryAt > 0.08) {
      this.lastTelemetryAt = elapsed;
      this.onTelemetry({
        scrollProgress: this.dampedScroll,
        hoveredBar: this.hoveredBar,
        pulseEnergy: this.pulseEnergy,
      });
    }

    this.scheduleNextFrame();
  }

  public dispose(): void {
    this.isDisposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('scroll', this.handleScroll);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);

    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.envRenderTarget.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
