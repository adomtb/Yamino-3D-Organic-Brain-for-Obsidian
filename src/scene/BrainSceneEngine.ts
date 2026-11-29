import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import {
  NeuronNode,
  SynapseLink,
  ThemePalette,
  VaultBrainGraph,
  YaminoSettings,
} from "../types";
import { getLobeColorHex, getTheme } from "../themes";
import { BRAIN_SCALE, createGhostBrainGeometry } from "../brain/BrainGeometry";
import {
  createAxonMaterial,
  createGhostShellMaterial,
  createImpulseMaterial,
  createNeuronMaterial,
} from "./Shaders";

const AXON_SEGMENTS = 12;
const MAX_BURST_IMPULSES = 220;

interface AmbientImpulse {
  linkIndex: number;
  t: number;
  speed: number;
  direction: 1 | -1;
}

interface BurstImpulse {
  active: boolean;
  linkIndex: number;
  t: number;
  speed: number;
  direction: 1 | -1;
  delay: number;
  intensity: number;
  size: number;
  color: THREE.Color;
}

interface BirthWave {
  nodeIndex: number;
  age: number;
  duration: number;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

interface CameraFlight {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  progress: number;
  duration: number;
}

export interface BrainSceneCallbacks {
  onNodeHover: (node: NeuronNode | null, clientX: number, clientY: number) => void;
  onNodeClick: (node: NeuronNode) => void;
}

export class BrainSceneEngine {
  private container: HTMLElement;
  private settings: YaminoSettings;
  private theme: ThemePalette;
  private callbacks: BrainSceneCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: ShaderPass | null = null;

  private brainGroup: THREE.Group;
  private ghostShellMesh: THREE.Mesh | null = null;
  private ghostShellMaterial: THREE.ShaderMaterial | null = null;

  private neuronMesh: THREE.InstancedMesh | null = null;
  private neuronMaterial: THREE.ShaderMaterial | null = null;
  private neuronStateAttr: THREE.InstancedBufferAttribute | null = null;
  private neuronColorAttr: THREE.InstancedBufferAttribute | null = null;

  private axonLines: THREE.LineSegments | null = null;
  private axonMaterial: THREE.ShaderMaterial | null = null;
  private axonHighlightAttr: THREE.BufferAttribute | null = null;
  private axonVisibleAttr: THREE.BufferAttribute | null = null;
  private axonColorAttr: THREE.BufferAttribute | null = null;

  private impulsePoints: THREE.Points | null = null;
  private impulseMaterial: THREE.ShaderMaterial | null = null;
  private impulsePosAttr: THREE.BufferAttribute | null = null;
  private impulseColorAttr: THREE.BufferAttribute | null = null;
  private impulseSizeAttr: THREE.BufferAttribute | null = null;
  private impulseAlphaAttr: THREE.BufferAttribute | null = null;
  private ambientImpulses: AmbientImpulse[] = [];
  private burstImpulses: BurstImpulse[] = [];

  private ambientDust: THREE.Points | null = null;
  private birthWaves: BirthWave[] = [];
  private birthRingGeo: THREE.RingGeometry;

  private graph: VaultBrainGraph | null = null;
  private nodeVisibility: Float32Array = new Float32Array(0);
  private nodePulseEnergy: Float32Array = new Float32Array(0);
  private nodeTargetHighlight: Float32Array = new Float32Array(0);
  private nodeCurrentHighlight: Float32Array = new Float32Array(0);
  private nodeTargetDim: Float32Array = new Float32Array(0);
  private nodeCurrentDim: Float32Array = new Float32Array(0);

  private hoveredNodeIndex = -1;
  private activeNoteId: string | null = null;
  private timelapseCutoff: number | null = null;

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2(-99, -99);
  private pointerClient = { x: 0, y: 0 };
  private pointerDownPos = { x: 0, y: 0 };
  private isPointerInside = false;
  private lastRaycastTime = 0;

  private cameraFlight: CameraFlight | null = null;
  private resizeObserver: ResizeObserver;
  private animFrameId: number | null = null;
  private clock = new THREE.Clock();
  private elapsedTime = 0;
  private disposed = false;

  // Reusable scratch objects to keep GC quiet at 60 FPS
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    settings: YaminoSettings,
    callbacks: BrainSceneCallbacks
  ) {
    this.container = container;
    this.settings = { ...settings };
    this.theme = getTheme(settings.theme);
    this.callbacks = callbacks;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.scene = new THREE.Scene();
    this.applySceneBackground();

    this.camera = new THREE.PerspectiveCamera(50, width / height, 0.5, 600);
    this.camera.position.set(0, 14, BRAIN_SCALE * 2.95);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: true,
      premultipliedAlpha: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 12;
    this.controls.maxDistance = BRAIN_SCALE * 6.5;
    this.controls.autoRotate = this.settings.autoRotate;
    this.controls.autoRotateSpeed = this.settings.autoRotateSpeed;

    // Cancel camera flight smoothly if user takes manual control
    this.controls.addEventListener("start", () => {
      this.cameraFlight = null;
    });

    // Post-processing pipeline (alpha-preserving UnrealBloomPass)
    try {
      const renderTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
      });
      this.composer = new EffectComposer(this.renderer, renderTarget);
      const renderPass = new RenderPass(
        this.scene,
        this.camera,
        null,
        new THREE.Color(0x000000),
        0
      );
      this.composer.addPass(renderPass);

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        this.settings.bloomStrength,
        this.settings.bloomRadius,
        this.settings.bloomThreshold
      );

      // Replace UnrealBloomPass blendMaterial so bloom adds luminous alpha smoothly
      // without turning transparent pixels opaque black.
      this.bloomPass.blendMaterial.dispose();
      this.bloomPass.blendMaterial = new THREE.ShaderMaterial({
        uniforms: this.bloomPass.copyUniforms as {
          [uniform: string]: THREE.IUniform;
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          varying vec2 vUv;
          void main() {
            vec3 bloom = texture2D(tDiffuse, vUv).rgb;
            float bloomAlpha = clamp(max(bloom.r, max(bloom.g, bloom.b)), 0.0, 1.0);
            gl_FragColor = vec4(bloom, bloomAlpha);
          }
        `,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendEquationAlpha: THREE.AddEquation,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      });
      this.composer.addPass(this.bloomPass);

      // Final alpha-safe output pass (supports both transparent and opaque modes)
      this.outputPass = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uTransparent: { value: this.settings.transparentBackground ? 1.0 : 0.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          uniform float uTransparent;
          varying vec2 vUv;

          void main() {
            vec4 texel = texture2D(tDiffuse, vUv);
            // Soft Reinhard-style highlight compression to preserve neon hues
            vec3 mapped = texel.rgb / (1.0 + texel.rgb * 0.35);
            if (uTransparent > 0.5) {
              float alpha = clamp(max(texel.a, max(mapped.r, max(mapped.g, mapped.b))), 0.0, 1.0);
              // Keep premultiplied alpha invariant (rgb <= alpha) for clean Electron compositing
              vec3 premulRgb = min(mapped, vec3(alpha));
              gl_FragColor = vec4(premulRgb, alpha);
            } else {
              gl_FragColor = vec4(mapped, 1.0);
            }
          }
        `,
      });
      this.outputPass.material.blending = THREE.NoBlending;
      this.outputPass.material.transparent = true;
      this.composer.addPass(this.outputPass);
    } catch {
      this.composer = null;
      this.bloomPass = null;
      this.outputPass = null;
    }

    this.brainGroup = new THREE.Group();
    this.scene.add(this.brainGroup);

    this.birthRingGeo = new THREE.RingGeometry(0.85, 1.0, 32);

    this.initGhostBrainShell();
    this.initAmbientDust();
    this.initBurstPool();
    this.bindPointerEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.startLoop();
  }

  private applySceneBackground(): void {
    if (this.settings.transparentBackground) {
      this.scene.background = null;
      this.scene.fog = null;
    } else {
      this.scene.background = new THREE.Color(this.theme.background);
      this.scene.fog = new THREE.FogExp2(this.theme.background, 0.0042);
    }
    if (this.outputPass) {
      this.outputPass.uniforms.uTransparent.value = this.settings.transparentBackground
        ? 1.0
        : 0.0;
    }
  }

  private initGhostBrainShell(): void {
    const geom = createGhostBrainGeometry(34, 38, BRAIN_SCALE * 1.06);
    this.ghostShellMaterial = createGhostShellMaterial(
      this.theme.shellColor,
      this.settings.brainShellOpacity
    );
    this.ghostShellMesh = new THREE.Mesh(geom, this.ghostShellMaterial);
    this.ghostShellMesh.visible = this.settings.brainShellOpacity > 0.2;
    this.ghostShellMesh.renderOrder = -1;
    this.brainGroup.add(this.ghostShellMesh);
  }

  private initAmbientDust(): void {
    const count = 180;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = BRAIN_SCALE * (1.8 + Math.random() * 2.8);
      const theta = Math.acos(2 * Math.random() - 1);
      const phi = Math.random() * Math.PI * 2;
      positions[i * 3] = r * Math.sin(theta) * Math.cos(phi);
      positions[i * 3 + 1] = r * Math.cos(theta);
      positions[i * 3 + 2] = r * Math.sin(theta) * Math.sin(phi);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: this.theme.shellColor,
      size: 0.45,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ambientDust = new THREE.Points(geo, mat);
    this.scene.add(this.ambientDust);
  }

  private initBurstPool(): void {
    this.burstImpulses = [];
    for (let i = 0; i < MAX_BURST_IMPULSES; i++) {
      this.burstImpulses.push({
        active: false,
        linkIndex: 0,
        t: 0,
        speed: 1.0,
        direction: 1,
        delay: 0,
        intensity: 1,
        size: 3.2,
        color: new THREE.Color(this.theme.cascadeColor),
      });
    }
  }

  public getExistingPositions(): Map<string, { x: number; y: number; z: number }> {
    const map = new Map<string, { x: number; y: number; z: number }>();
    if (!this.graph) return map;
    for (const n of this.graph.nodes) {
      map.set(n.id, { x: n.x, y: n.y, z: n.z });
    }
    return map;
  }

  public setGraph(graph: VaultBrainGraph, newlyBornIds?: Set<string>): void {
    this.graph = graph;
    this.hoveredNodeIndex = -1;

    const count = graph.nodes.length;
    this.nodeVisibility = new Float32Array(count).fill(1);
    this.nodePulseEnergy = new Float32Array(count).fill(0);
    this.nodeTargetHighlight = new Float32Array(count).fill(0);
    this.nodeCurrentHighlight = new Float32Array(count).fill(0);
    this.nodeTargetDim = new Float32Array(count).fill(0);
    this.nodeCurrentDim = new Float32Array(count).fill(0);

    this.rebuildNeuronMesh();
    this.rebuildAxonLines();
    this.rebuildImpulses();
    this.applyTimelapseVisibility(false);
    this.recomputeHighlightTargets();

    // Trigger birth animations for newly created notes
    if (newlyBornIds && newlyBornIds.size > 0) {
      for (const id of newlyBornIds) {
        const idx = graph.nodeIndexById.get(id);
        if (idx !== undefined) {
          this.triggerBirthByIndex(idx);
        }
      }
    }
  }

  private rebuildNeuronMesh(): void {
    if (this.neuronMesh) {
      this.brainGroup.remove(this.neuronMesh);
      this.neuronMesh.geometry.dispose();
      this.neuronMesh = null;
    }
    if (this.neuronMaterial) {
      this.neuronMaterial.dispose();
      this.neuronMaterial = null;
    }

    if (!this.graph || this.graph.nodes.length === 0) return;

    const nodes = this.graph.nodes;
    const count = nodes.length;
    const segments = count > 1200 ? 10 : count > 500 ? 12 : 16;
    const sphereGeo = new THREE.SphereGeometry(1, segments, segments);

    const colors = new Float32Array(count * 3);
    const states = new Float32Array(count * 4);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      this.tmpColor.setHex(getLobeColorHex(this.theme, n.groupIndex));
      colors[i * 3] = this.tmpColor.r;
      colors[i * 3 + 1] = this.tmpColor.g;
      colors[i * 3 + 2] = this.tmpColor.b;

      states[i * 4] = 0; // highlight
      states[i * 4 + 1] = 0; // dim
      states[i * 4 + 2] = 0; // pulse/birth
      states[i * 4 + 3] = 1; // visibility

      phases[i] = n.phase;
    }

    this.neuronColorAttr = new THREE.InstancedBufferAttribute(colors, 3);
    this.neuronStateAttr = new THREE.InstancedBufferAttribute(states, 4);
    const phaseAttr = new THREE.InstancedBufferAttribute(phases, 1);

    sphereGeo.setAttribute("aColor", this.neuronColorAttr);
    sphereGeo.setAttribute("aState", this.neuronStateAttr);
    sphereGeo.setAttribute("aPhase", phaseAttr);

    this.neuronMaterial = createNeuronMaterial();
    this.neuronMaterial.uniforms.uBreathing.value = this.settings.breathingIntensity;
    this.setColorUniform(this.neuronMaterial, "uBirthColor", this.theme.birthColor);
    this.setColorUniform(this.neuronMaterial, "uCascadeColor", this.theme.cascadeColor);

    this.neuronMesh = new THREE.InstancedMesh(sphereGeo, this.neuronMaterial, count);
    this.neuronMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.updateNeuronMatrices();
    this.brainGroup.add(this.neuronMesh);
  }

  private updateNeuronMatrices(): void {
    if (!this.neuronMesh || !this.graph) return;
    const nodes = this.graph.nodes;
    const scaleMult = this.settings.nodeScale;

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const r = n.radius * scaleMult;
      this.tmpVec.set(n.x, n.y, n.z);
      this.tmpScale.set(r, r, r);
      this.tmpMatrix.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.neuronMesh.setMatrixAt(i, this.tmpMatrix);
    }
    this.neuronMesh.instanceMatrix.needsUpdate = true;
    this.neuronMesh.computeBoundingSphere();
  }

  private rebuildAxonLines(): void {
    if (this.axonLines) {
      this.brainGroup.remove(this.axonLines);
      this.axonLines.geometry.dispose();
      this.axonLines = null;
    }
    if (this.axonMaterial) {
      this.axonMaterial.dispose();
      this.axonMaterial = null;
    }

    if (!this.graph || this.graph.links.length === 0) return;

    const { nodes, links } = this.graph;
    const vertsPerLink = AXON_SEGMENTS * 2;
    const totalVerts = links.length * vertsPerLink;

    const positions = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const curveTs = new Float32Array(totalVerts);
    const highlights = new Float32Array(totalVerts);
    const visibles = new Float32Array(totalVerts).fill(1);

    const colA = new THREE.Color();
    const colB = new THREE.Color();
    const colBase = new THREE.Color(this.theme.linkBaseColor);
    const colMix = new THREE.Color();

    let vCursor = 0;
    for (let l = 0; l < links.length; l++) {
      const link = links[l];
      const a = nodes[link.sourceIndex];
      const b = nodes[link.targetIndex];

      colA.setHex(getLobeColorHex(this.theme, a.groupIndex)).lerp(colBase, 0.48);
      colB.setHex(getLobeColorHex(this.theme, b.groupIndex)).lerp(colBase, 0.48);

      for (let s = 0; s < AXON_SEGMENTS; s++) {
        const t0 = s / AXON_SEGMENTS;
        const t1 = (s + 1) / AXON_SEGMENTS;

        // Point 0
        const p0 = this.evalQuadraticBezier(a, link, b, t0);
        colMix.copy(colA).lerp(colB, t0);
        positions[vCursor * 3] = p0.x;
        positions[vCursor * 3 + 1] = p0.y;
        positions[vCursor * 3 + 2] = p0.z;
        colors[vCursor * 3] = colMix.r;
        colors[vCursor * 3 + 1] = colMix.g;
        colors[vCursor * 3 + 2] = colMix.b;
        curveTs[vCursor] = t0;
        vCursor++;

        // Point 1
        const p1 = this.evalQuadraticBezier(a, link, b, t1);
        colMix.copy(colA).lerp(colB, t1);
        positions[vCursor * 3] = p1.x;
        positions[vCursor * 3 + 1] = p1.y;
        positions[vCursor * 3 + 2] = p1.z;
        colors[vCursor * 3] = colMix.r;
        colors[vCursor * 3 + 1] = colMix.g;
        colors[vCursor * 3 + 2] = colMix.b;
        curveTs[vCursor] = t1;
        vCursor++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.axonColorAttr = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute("aColor", this.axonColorAttr);
    geo.setAttribute("aCurveT", new THREE.BufferAttribute(curveTs, 1));
    this.axonHighlightAttr = new THREE.BufferAttribute(highlights, 1);
    geo.setAttribute("aHighlight", this.axonHighlightAttr);
    this.axonVisibleAttr = new THREE.BufferAttribute(visibles, 1);
    geo.setAttribute("aVisible", this.axonVisibleAttr);

    this.axonMaterial = createAxonMaterial(this.settings.linkOpacity);
    this.setColorUniform(
      this.axonMaterial,
      "uHighlightColor",
      this.theme.linkHighlightColor
    );

    this.axonLines = new THREE.LineSegments(geo, this.axonMaterial);
    this.axonLines.frustumCulled = false;
    this.brainGroup.add(this.axonLines);
  }

  private rebuildImpulses(): void {
    if (this.impulsePoints) {
      this.brainGroup.remove(this.impulsePoints);
      this.impulsePoints.geometry.dispose();
      this.impulsePoints = null;
    }
    if (this.impulseMaterial) {
      this.impulseMaterial.dispose();
      this.impulseMaterial = null;
    }

    this.ambientImpulses = [];
    for (const b of this.burstImpulses) b.active = false;

    if (!this.graph || this.graph.links.length === 0) return;

    const linkCount = this.graph.links.length;
    const ambientCount = Math.min(
      650,
      Math.max(
        24,
        Math.round(linkCount * 0.45 * Math.max(0.15, this.settings.impulseDensity))
      )
    );

    for (let i = 0; i < ambientCount; i++) {
      this.ambientImpulses.push({
        linkIndex: Math.floor(Math.random() * linkCount),
        t: Math.random(),
        speed: 0.22 + Math.random() * 0.45,
        direction: Math.random() > 0.5 ? 1 : -1,
      });
    }

    const totalParticles = ambientCount + MAX_BURST_IMPULSES;
    const positions = new Float32Array(totalParticles * 3);
    const colors = new Float32Array(totalParticles * 3);
    const sizes = new Float32Array(totalParticles);
    const alphas = new Float32Array(totalParticles);

    const geo = new THREE.BufferGeometry();
    this.impulsePosAttr = new THREE.BufferAttribute(positions, 3);
    this.impulseColorAttr = new THREE.BufferAttribute(colors, 3);
    this.impulseSizeAttr = new THREE.BufferAttribute(sizes, 1);
    this.impulseAlphaAttr = new THREE.BufferAttribute(alphas, 1);

    geo.setAttribute("position", this.impulsePosAttr);
    geo.setAttribute("aColor", this.impulseColorAttr);
    geo.setAttribute("aSize", this.impulseSizeAttr);
    geo.setAttribute("aAlpha", this.impulseAlphaAttr);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.impulseMaterial = createImpulseMaterial(dpr);
    this.impulsePoints = new THREE.Points(geo, this.impulseMaterial);
    this.impulsePoints.frustumCulled = false;
    this.brainGroup.add(this.impulsePoints);
  }

  private evalQuadraticBezier(
    a: NeuronNode,
    link: SynapseLink,
    b: NeuronNode,
    t: number
  ): THREE.Vector3 {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    const twoUT = 2 * u * t;
    this.tmpVec.set(
      uu * a.x + twoUT * link.cx + tt * b.x,
      uu * a.y + twoUT * link.cy + tt * b.y,
      uu * a.z + twoUT * link.cz + tt * b.z
    );
    return this.tmpVec;
  }

  public updateSettings(next: YaminoSettings): void {
    const prev = this.settings;
    this.settings = { ...next };
    const themeChanged = prev.theme !== next.theme;
    const bgChanged = prev.transparentBackground !== next.transparentBackground;
    this.theme = getTheme(next.theme);

    if (themeChanged || bgChanged) {
      this.applySceneBackground();
    }

    if (themeChanged) {
      if (this.ghostShellMaterial) {
        this.setColorUniform(
          this.ghostShellMaterial,
          "uColor",
          this.theme.shellColor
        );
      }
      if (this.ambientDust) {
        (this.ambientDust.material as THREE.PointsMaterial).color.setHex(
          this.theme.shellColor
        );
      }
      if (this.neuronMaterial) {
        this.setColorUniform(
          this.neuronMaterial,
          "uBirthColor",
          this.theme.birthColor
        );
        this.setColorUniform(
          this.neuronMaterial,
          "uCascadeColor",
          this.theme.cascadeColor
        );
      }
      if (this.axonMaterial) {
        this.setColorUniform(
          this.axonMaterial,
          "uHighlightColor",
          this.theme.linkHighlightColor
        );
      }
      this.recolorGraph();
    }

    if (this.bloomPass) {
      this.bloomPass.strength = next.bloomStrength;
      this.bloomPass.radius = next.bloomRadius;
      this.bloomPass.threshold = next.bloomThreshold;
    }

    if (this.ghostShellMesh && this.ghostShellMaterial) {
      this.ghostShellMaterial.uniforms.uOpacity.value = Math.max(
        0,
        Math.min(1, next.brainShellOpacity / 100)
      );
      this.ghostShellMesh.visible = next.brainShellOpacity > 0.2;
    }

    this.controls.autoRotate = next.autoRotate;
    this.controls.autoRotateSpeed = next.autoRotateSpeed;

    if (this.neuronMaterial) {
      this.neuronMaterial.uniforms.uBreathing.value = next.breathingIntensity;
    }

    if (this.axonMaterial) {
      this.axonMaterial.uniforms.uBaseOpacity.value = next.linkOpacity;
    }

    if (prev.nodeScale !== next.nodeScale) {
      this.updateNeuronMatrices();
    }

    if (Math.abs(prev.impulseDensity - next.impulseDensity) > 0.05) {
      this.rebuildImpulses();
    }
  }

  private setColorUniform(
    material: THREE.ShaderMaterial,
    uniformName: string,
    hex: number
  ): void {
    const val: unknown = material.uniforms[uniformName]?.value;
    if (val instanceof THREE.Color) {
      val.setHex(hex);
    }
  }

  private recolorGraph(): void {
    if (!this.graph) return;
    const { nodes, links } = this.graph;

    if (this.neuronColorAttr) {
      const arr = this.neuronColorAttr.array as Float32Array;
      for (let i = 0; i < nodes.length; i++) {
        this.tmpColor.setHex(getLobeColorHex(this.theme, nodes[i].groupIndex));
        arr[i * 3] = this.tmpColor.r;
        arr[i * 3 + 1] = this.tmpColor.g;
        arr[i * 3 + 2] = this.tmpColor.b;
      }
      this.neuronColorAttr.needsUpdate = true;
    }

    if (this.axonColorAttr) {
      const arr = this.axonColorAttr.array as Float32Array;
      const colA = new THREE.Color();
      const colB = new THREE.Color();
      const colBase = new THREE.Color(this.theme.linkBaseColor);
      const colMix = new THREE.Color();
      let vCursor = 0;

      for (let l = 0; l < links.length; l++) {
        const link = links[l];
        const a = nodes[link.sourceIndex];
        const b = nodes[link.targetIndex];
        colA.setHex(getLobeColorHex(this.theme, a.groupIndex)).lerp(colBase, 0.48);
        colB.setHex(getLobeColorHex(this.theme, b.groupIndex)).lerp(colBase, 0.48);

        for (let s = 0; s < AXON_SEGMENTS; s++) {
          const t0 = s / AXON_SEGMENTS;
          const t1 = (s + 1) / AXON_SEGMENTS;
          colMix.copy(colA).lerp(colB, t0);
          arr[vCursor * 3] = colMix.r;
          arr[vCursor * 3 + 1] = colMix.g;
          arr[vCursor * 3 + 2] = colMix.b;
          vCursor++;

          colMix.copy(colA).lerp(colB, t1);
          arr[vCursor * 3] = colMix.r;
          arr[vCursor * 3 + 1] = colMix.g;
          arr[vCursor * 3 + 2] = colMix.b;
          vCursor++;
        }
      }
      this.axonColorAttr.needsUpdate = true;
    }
  }

  public setAutoRotate(enabled: boolean): void {
    this.settings.autoRotate = enabled;
    this.controls.autoRotate = enabled;
  }

  public setActiveNote(noteId: string | null): void {
    this.activeNoteId = noteId;
    this.recomputeHighlightTargets();
  }

  public triggerTypingPulse(noteId: string): void {
    if (!this.settings.liveTypingReaction || !this.graph) return;
    const idx = this.graph.nodeIndexById.get(noteId);
    if (idx === undefined) return;
    if (this.nodeVisibility[idx] < 0.5) return;

    this.nodePulseEnergy[idx] = Math.min(1.0, this.nodePulseEnergy[idx] + 0.75);
    this.fireCascadeFromNode(idx, true, 0.9);
  }

  public triggerBirthAnimation(noteId: string): void {
    if (!this.graph) return;
    const idx = this.graph.nodeIndexById.get(noteId);
    if (idx !== undefined) {
      this.triggerBirthByIndex(idx);
    }
  }

  private triggerBirthByIndex(nodeIndex: number, mini = false): void {
    if (!this.graph) return;
    const node = this.graph.nodes[nodeIndex];
    if (!node) return;

    this.nodePulseEnergy[nodeIndex] = 1.0;

    // Limit concurrent ring meshes for smooth performance during fast timelapse
    if (this.birthWaves.length < 28) {
      const mat = new THREE.MeshBasicMaterial({
        color: mini ? this.theme.cascadeColor : this.theme.birthColor,
        transparent: true,
        opacity: mini ? 0.65 : 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.birthRingGeo, mat);
      mesh.position.set(node.x, node.y, node.z);
      mesh.scale.setScalar(0.2);
      this.brainGroup.add(mesh);

      this.birthWaves.push({
        nodeIndex,
        age: 0,
        duration: mini ? 0.85 : 1.55,
        mesh,
        material: mat,
      });
    }

    this.fireCascadeFromNode(nodeIndex, !mini, mini ? 0.65 : 1.0);
  }

  /**
   * Fires glowing synaptic cascade waves from a source neuron along its rank-1
   * and optionally rank-2 connected axons.
   */
  public fireCascadeFromNode(
    nodeIndex: number,
    includeRank2 = true,
    intensity = 1.0
  ): void {
    if (!this.graph) return;
    const linkIndices = this.graph.linkIndicesByNode.get(nodeIndex);
    if (!linkIndices || linkIndices.length === 0) return;

    const rank1Neighbors: number[] = [];
    const maxRank1 = Math.min(linkIndices.length, 32);

    for (let i = 0; i < maxRank1; i++) {
      const lIdx = linkIndices[i];
      const link = this.graph.links[lIdx];
      const other =
        link.sourceIndex === nodeIndex ? link.targetIndex : link.sourceIndex;
      if (this.nodeVisibility[other] < 0.5) continue;

      const direction: 1 | -1 = link.sourceIndex === nodeIndex ? 1 : -1;
      this.spawnBurstImpulse(
        lIdx,
        direction,
        0,
        1.15 + Math.random() * 0.35,
        intensity,
        3.6,
        this.theme.cascadeColor
      );
      rank1Neighbors.push(other);
    }

    if (!includeRank2 || rank1Neighbors.length === 0) return;

    // Secondary attenuated ripple from rank-1 neighbors to rank-2 neighbors
    let rank2Count = 0;
    const maxRank2 = 28;
    for (let i = 0; i < rank1Neighbors.length && rank2Count < maxRank2; i++) {
      const n1 = rank1Neighbors[i];
      const n1Links = this.graph.linkIndicesByNode.get(n1);
      if (!n1Links) continue;
      for (let j = 0; j < Math.min(n1Links.length, 4) && rank2Count < maxRank2; j++) {
        const lIdx = n1Links[j];
        const link = this.graph.links[lIdx];
        const other = link.sourceIndex === n1 ? link.targetIndex : link.sourceIndex;
        if (other === nodeIndex || this.nodeVisibility[other] < 0.5) continue;
        const direction: 1 | -1 = link.sourceIndex === n1 ? 1 : -1;
        this.spawnBurstImpulse(
          lIdx,
          direction,
          0.32 + Math.random() * 0.12,
          0.95,
          intensity * 0.55,
          2.6,
          this.theme.impulseColor
        );
        rank2Count++;
      }
    }
  }

  private spawnBurstImpulse(
    linkIndex: number,
    direction: 1 | -1,
    delay: number,
    speed: number,
    intensity: number,
    size: number,
    colorHex: number
  ): void {
    for (let i = 0; i < this.burstImpulses.length; i++) {
      const b = this.burstImpulses[i];
      if (!b.active) {
        b.active = true;
        b.linkIndex = linkIndex;
        b.t = direction === 1 ? 0 : 1;
        b.speed = speed;
        b.direction = direction;
        b.delay = delay;
        b.intensity = intensity;
        b.size = size;
        b.color.setHex(colorHex);
        return;
      }
    }
  }

  /**
   * Timelapse ("Genèse") cutoff: pass null to show all notes, or a timestamp in ms
   * to reveal only notes created on or before that date.
   */
  public setTimelapseCutoff(cutoffMs: number | null): { visibleNodes: number; visibleLinks: number } {
    this.timelapseCutoff = cutoffMs;
    return this.applyTimelapseVisibility(true);
  }

  private applyTimelapseVisibility(triggerMiniBirths: boolean): {
    visibleNodes: number;
    visibleLinks: number;
  } {
    if (!this.graph) return { visibleNodes: 0, visibleLinks: 0 };
    const { nodes, links } = this.graph;
    let visibleNodes = 0;
    let visibleLinks = 0;

    for (let i = 0; i < nodes.length; i++) {
      const wasVisible = this.nodeVisibility[i] > 0.5;
      const nowVisible =
        this.timelapseCutoff === null || nodes[i].createdAt <= this.timelapseCutoff;
      this.nodeVisibility[i] = nowVisible ? 1 : 0;
      if (nowVisible) {
        visibleNodes++;
        if (triggerMiniBirths && !wasVisible && this.timelapseCutoff !== null) {
          this.triggerBirthByIndex(i, true);
        }
      }
    }

    if (this.axonVisibleAttr) {
      const arr = this.axonVisibleAttr.array as Float32Array;
      const vertsPerLink = AXON_SEGMENTS * 2;
      for (let l = 0; l < links.length; l++) {
        const link = links[l];
        const vis =
          this.nodeVisibility[link.sourceIndex] > 0.5 &&
          this.nodeVisibility[link.targetIndex] > 0.5
            ? 1
            : 0;
        if (vis > 0) visibleLinks++;
        const base = l * vertsPerLink;
        for (let k = 0; k < vertsPerLink; k++) {
          arr[base + k] = vis;
        }
      }
      this.axonVisibleAttr.needsUpdate = true;
    }

    return { visibleNodes, visibleLinks };
  }

  public flyToNode(nodeId: string): boolean {
    if (!this.graph) return false;
    const idx = this.graph.nodeIndexById.get(nodeId);
    if (idx === undefined) return false;
    const node = this.graph.nodes[idx];

    const target = new THREE.Vector3(node.x, node.y, node.z);
    const offsetDir = target.clone();
    if (offsetDir.lengthSq() < 0.01) {
      offsetDir.set(0, 0.25, 1);
    }
    offsetDir.normalize();

    const endPos = target
      .clone()
      .addScaledVector(offsetDir, 22)
      .add(new THREE.Vector3(0, 5, 0));

    this.cameraFlight = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget: target,
      progress: 0,
      duration: 0.95,
    };

    this.nodePulseEnergy[idx] = 1.0;
    this.fireCascadeFromNode(idx, true, 1.0);
    return true;
  }

  public resetCamera(): void {
    this.cameraFlight = {
      startPos: this.camera.position.clone(),
      endPos: new THREE.Vector3(0, 14, BRAIN_SCALE * 2.95),
      startTarget: this.controls.target.clone(),
      endTarget: new THREE.Vector3(0, 0, 0),
      progress: 0,
      duration: 0.85,
    };
  }

  private recomputeHighlightTargets(): void {
    if (!this.graph) return;
    const { nodes, links, adjacency, linkIndicesByNode } = this.graph;
    const n = nodes.length;

    const focusIdx = this.hoveredNodeIndex;
    const activeIdx = this.activeNoteId
      ? this.graph.nodeIndexById.get(this.activeNoteId) ?? -1
      : -1;

    this.nodeTargetHighlight.fill(0);
    this.nodeTargetDim.fill(0);

    if (focusIdx >= 0 && focusIdx < n) {
      // Dim everything else slightly so the illuminated cascade shines clearly
      this.nodeTargetDim.fill(0.75);
      this.nodeTargetHighlight[focusIdx] = 1.45;
      this.nodeTargetDim[focusIdx] = 0;

      const rank1 = new Set<number>(adjacency.get(focusIdx) ?? []);
      for (const r1 of rank1) {
        this.nodeTargetHighlight[r1] = 0.85;
        this.nodeTargetDim[r1] = 0;

        // Rank-2 neighbors with attenuated luminosity
        const r2List = adjacency.get(r1) ?? [];
        for (const r2 of r2List) {
          if (r2 !== focusIdx && !rank1.has(r2)) {
            this.nodeTargetHighlight[r2] = Math.max(this.nodeTargetHighlight[r2], 0.35);
            this.nodeTargetDim[r2] = Math.min(this.nodeTargetDim[r2], 0.25);
          }
        }
      }

      // Highlight incident axons (rank-1 bright, rank-2 subtle, others dimmed)
      if (this.axonHighlightAttr) {
        const arr = this.axonHighlightAttr.array as Float32Array;
        const vertsPerLink = AXON_SEGMENTS * 2;
        const rank1Links = new Set<number>(linkIndicesByNode.get(focusIdx) ?? []);

        for (let l = 0; l < links.length; l++) {
          let val = -0.85; // dimmed
          if (rank1Links.has(l)) {
            val = 1.25;
          } else {
            const lk = links[l];
            if (rank1.has(lk.sourceIndex) || rank1.has(lk.targetIndex)) {
              val = 0.42;
            }
          }
          const base = l * vertsPerLink;
          for (let k = 0; k < vertsPerLink; k++) {
            arr[base + k] = val;
          }
        }
        this.axonHighlightAttr.needsUpdate = true;
      }
    } else {
      // No hover: softly highlight active open note if any
      if (activeIdx >= 0 && activeIdx < n) {
        this.nodeTargetHighlight[activeIdx] = 0.72;
      }
      if (this.axonHighlightAttr) {
        const arr = this.axonHighlightAttr.array as Float32Array;
        arr.fill(0);
        if (activeIdx >= 0) {
          const vertsPerLink = AXON_SEGMENTS * 2;
          const activeLinks = linkIndicesByNode.get(activeIdx) ?? [];
          for (const l of activeLinks) {
            const base = l * vertsPerLink;
            for (let k = 0; k < vertsPerLink; k++) {
              arr[base + k] = 0.35;
            }
          }
        }
        this.axonHighlightAttr.needsUpdate = true;
      }
    }
  }

  private bindPointerEvents(): void {
    const dom = this.renderer.domElement;

    const onPointerMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.pointerClient.x = e.clientX;
      this.pointerClient.y = e.clientY;
      this.isPointerInside = true;

      if (this.hoveredNodeIndex >= 0 && this.graph) {
        this.callbacks.onNodeHover(
          this.graph.nodes[this.hoveredNodeIndex],
          e.clientX,
          e.clientY
        );
      }
    };

    const onPointerLeave = () => {
      this.isPointerInside = false;
      if (this.hoveredNodeIndex !== -1) {
        this.hoveredNodeIndex = -1;
        this.recomputeHighlightTargets();
        this.renderer.domElement.classList.remove("is-hovering-neuron");
        this.callbacks.onNodeHover(null, 0, 0);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      this.pointerDownPos.x = e.clientX;
      this.pointerDownPos.y = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (dx * dx + dy * dy > 25) return; // was an orbit drag

      const hitIdx = this.pickNeuronIndex();
      if (hitIdx >= 0 && this.graph) {
        const node = this.graph.nodes[hitIdx];
        this.flyToNode(node.id);
        this.callbacks.onNodeClick(node);
      }
    };

    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerleave", onPointerLeave);
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointerup", onPointerUp);

    // Store cleanup reference
    this.cleanupPointers = () => {
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerleave", onPointerLeave);
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointerup", onPointerUp);
    };
  }

  private cleanupPointers: () => void = () => {};

  private pickNeuronIndex(): number {
    if (!this.neuronMesh || !this.graph) return -1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObject(this.neuronMesh, false);
    for (const hit of hits) {
      if (
        hit.instanceId !== undefined &&
        this.nodeVisibility[hit.instanceId] > 0.5
      ) {
        return hit.instanceId;
      }
    }
    return -1;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(width, height);
    }
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.animFrameId = window.requestAnimationFrame(tick);

      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.elapsedTime += dt;

      // Update camera flight interpolation
      if (this.cameraFlight) {
        const f = this.cameraFlight;
        f.progress = Math.min(1, f.progress + dt / f.duration);
        const ease = 1 - Math.pow(1 - f.progress, 3);
        this.camera.position.lerpVectors(f.startPos, f.endPos, ease);
        this.controls.target.lerpVectors(f.startTarget, f.endTarget, ease);
        if (f.progress >= 1) {
          this.cameraFlight = null;
        }
      }

      this.controls.update();

      // Throttled hover raycast (every 40ms)
      if (this.isPointerInside && this.elapsedTime - this.lastRaycastTime > 0.04) {
        this.lastRaycastTime = this.elapsedTime;
        const hitIdx = this.pickNeuronIndex();
        if (hitIdx !== this.hoveredNodeIndex) {
          this.hoveredNodeIndex = hitIdx;
          this.recomputeHighlightTargets();
          this.renderer.domElement.classList.toggle("is-hovering-neuron", hitIdx >= 0);
          if (hitIdx >= 0 && this.graph) {
            this.fireCascadeFromNode(hitIdx, true, 0.85);
            this.callbacks.onNodeHover(
              this.graph.nodes[hitIdx],
              this.pointerClient.x,
              this.pointerClient.y
            );
          } else {
            this.callbacks.onNodeHover(null, 0, 0);
          }
        }
      }

      // Update shader uniforms
      if (this.neuronMaterial) {
        this.neuronMaterial.uniforms.uTime.value = this.elapsedTime;
      }
      if (this.axonMaterial) {
        this.axonMaterial.uniforms.uTime.value = this.elapsedTime;
      }
      if (this.ghostShellMaterial) {
        this.ghostShellMaterial.uniforms.uTime.value = this.elapsedTime;
      }
      if (this.ambientDust) {
        this.ambientDust.rotation.y += dt * 0.012;
      }

      this.updateNeuronStates(dt);
      this.updateImpulses(dt);
      this.updateBirthWaves(dt);

      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.animFrameId = window.requestAnimationFrame(tick);
  }

  private updateNeuronStates(dt: number): void {
    if (!this.neuronStateAttr || !this.graph) return;
    const states = this.neuronStateAttr.array as Float32Array;
    const count = this.graph.nodes.length;
    const lerpRate = Math.min(1, dt * 8.5);
    const pulseDecay = Math.exp(-dt * 2.2);
    let dirty = false;

    for (let i = 0; i < count; i++) {
      const prevH = this.nodeCurrentHighlight[i];
      const prevD = this.nodeCurrentDim[i];
      const prevP = this.nodePulseEnergy[i];
      const prevV = states[i * 4 + 3];

      const nextH = prevH + (this.nodeTargetHighlight[i] - prevH) * lerpRate;
      const nextD = prevD + (this.nodeTargetDim[i] - prevD) * lerpRate;
      const nextP = prevP > 0.005 ? prevP * pulseDecay : 0;
      const nextV = prevV + (this.nodeVisibility[i] - prevV) * Math.min(1, dt * 10);

      if (
        Math.abs(nextH - prevH) > 0.001 ||
        Math.abs(nextD - prevD) > 0.001 ||
        Math.abs(nextP - prevP) > 0.001 ||
        Math.abs(nextV - prevV) > 0.001
      ) {
        this.nodeCurrentHighlight[i] = nextH;
        this.nodeCurrentDim[i] = nextD;
        this.nodePulseEnergy[i] = nextP;
        states[i * 4] = nextH;
        states[i * 4 + 1] = nextD;
        states[i * 4 + 2] = nextP;
        states[i * 4 + 3] = nextV;
        dirty = true;
      }
    }

    if (dirty) {
      this.neuronStateAttr.needsUpdate = true;
    }
  }

  private updateImpulses(dt: number): void {
    if (
      !this.graph ||
      !this.impulsePosAttr ||
      !this.impulseColorAttr ||
      !this.impulseSizeAttr ||
      !this.impulseAlphaAttr ||
      this.graph.links.length === 0
    ) {
      return;
    }

    const { nodes, links, linkIndicesByNode } = this.graph;
    const posArr = this.impulsePosAttr.array as Float32Array;
    const colArr = this.impulseColorAttr.array as Float32Array;
    const sizeArr = this.impulseSizeAttr.array as Float32Array;
    const alphaArr = this.impulseAlphaAttr.array as Float32Array;

    const speedMult = this.settings.impulseSpeed;
    const baseImpulseCol = this.tmpColor.setHex(this.theme.impulseColor);

    // 1. Ambient continuous impulses gliding across the neural network
    for (let i = 0; i < this.ambientImpulses.length; i++) {
      const imp = this.ambientImpulses[i];
      imp.t += dt * imp.speed * speedMult * imp.direction;

      if (imp.t > 1 || imp.t < 0) {
        // Hop smoothly to a connected axon at the arrival neuron for organic neural flow
        const prevLink = links[imp.linkIndex];
        const arrivalNode =
          imp.direction === 1 ? prevLink.targetIndex : prevLink.sourceIndex;
        const nextOptions = linkIndicesByNode.get(arrivalNode);
        if (nextOptions && nextOptions.length > 0 && Math.random() < 0.78) {
          const chosenLinkIdx =
            nextOptions[Math.floor(Math.random() * nextOptions.length)];
          const chosenLink = links[chosenLinkIdx];
          imp.linkIndex = chosenLinkIdx;
          imp.direction = chosenLink.sourceIndex === arrivalNode ? 1 : -1;
          imp.t = imp.direction === 1 ? 0 : 1;
        } else {
          imp.linkIndex = Math.floor(Math.random() * links.length);
          imp.direction = Math.random() > 0.5 ? 1 : -1;
          imp.t = imp.direction === 1 ? 0 : 1;
        }
      }

      const link = links[imp.linkIndex];
      const vis =
        this.nodeVisibility[link.sourceIndex] > 0.5 &&
        this.nodeVisibility[link.targetIndex] > 0.5;

      if (!vis || speedMult <= 0.01) {
        alphaArr[i] = 0;
        continue;
      }

      const a = nodes[link.sourceIndex];
      const b = nodes[link.targetIndex];
      const p = this.evalQuadraticBezier(a, link, b, imp.t);

      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;
      colArr[i * 3] = baseImpulseCol.r;
      colArr[i * 3 + 1] = baseImpulseCol.g;
      colArr[i * 3 + 2] = baseImpulseCol.b;
      sizeArr[i] = 2.05;
      // Smooth fade-in/out near endpoints
      const edgeFade = Math.sin(Math.max(0, Math.min(1, imp.t)) * Math.PI);
      alphaArr[i] = edgeFade * 0.72;
    }

    // 2. Active cascade / birth / typing burst impulses
    const offset = this.ambientImpulses.length;
    for (let i = 0; i < this.burstImpulses.length; i++) {
      const idx = offset + i;
      const b = this.burstImpulses[i];
      if (!b.active) {
        alphaArr[idx] = 0;
        continue;
      }

      if (b.delay > 0) {
        b.delay -= dt;
        alphaArr[idx] = 0;
        continue;
      }

      b.t += dt * b.speed * Math.max(0.5, speedMult) * b.direction;
      if (b.t > 1 || b.t < 0) {
        // Trigger subtle glow flash on arrival neuron
        const link = links[b.linkIndex];
        if (link) {
          const arrival = b.direction === 1 ? link.targetIndex : link.sourceIndex;
          this.nodePulseEnergy[arrival] = Math.min(
            1,
            this.nodePulseEnergy[arrival] + 0.35 * b.intensity
          );
        }
        b.active = false;
        alphaArr[idx] = 0;
        continue;
      }

      const link = links[b.linkIndex];
      if (!link) {
        b.active = false;
        alphaArr[idx] = 0;
        continue;
      }

      const a = nodes[link.sourceIndex];
      const end = nodes[link.targetIndex];
      const p = this.evalQuadraticBezier(a, link, end, b.t);

      posArr[idx * 3] = p.x;
      posArr[idx * 3 + 1] = p.y;
      posArr[idx * 3 + 2] = p.z;
      colArr[idx * 3] = b.color.r;
      colArr[idx * 3 + 1] = b.color.g;
      colArr[idx * 3 + 2] = b.color.b;
      sizeArr[idx] = b.size;
      alphaArr[idx] = Math.sin(b.t * Math.PI) * b.intensity;
    }

    this.impulsePosAttr.needsUpdate = true;
    this.impulseColorAttr.needsUpdate = true;
    this.impulseSizeAttr.needsUpdate = true;
    this.impulseAlphaAttr.needsUpdate = true;
  }

  private updateBirthWaves(dt: number): void {
    if (this.birthWaves.length === 0) return;

    for (let i = this.birthWaves.length - 1; i >= 0; i--) {
      const w = this.birthWaves[i];
      w.age += dt;
      const progress = w.age / w.duration;
      if (progress >= 1) {
        this.brainGroup.remove(w.mesh);
        w.material.dispose();
        this.birthWaves.splice(i, 1);
        continue;
      }
      // Face camera cleanly like a bioluminescent shockwave ring
      w.mesh.quaternion.copy(this.camera.quaternion);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      w.mesh.scale.setScalar(0.6 + easeOut * 6.5);
      w.material.opacity = (1 - progress) * 0.85;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.animFrameId !== null) {
      window.cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
    this.resizeObserver.disconnect();
    this.cleanupPointers();
    this.controls.dispose();

    for (const w of this.birthWaves) {
      this.brainGroup.remove(w.mesh);
      w.material.dispose();
    }
    this.birthWaves = [];
    this.birthRingGeo.dispose();

    if (this.ghostShellMesh) {
      this.ghostShellMesh.geometry.dispose();
      this.ghostShellMaterial?.dispose();
    }
    if (this.neuronMesh) {
      this.neuronMesh.geometry.dispose();
      this.neuronMaterial?.dispose();
    }
    if (this.axonLines) {
      this.axonLines.geometry.dispose();
      this.axonMaterial?.dispose();
    }
    if (this.impulsePoints) {
      this.impulsePoints.geometry.dispose();
      this.impulseMaterial?.dispose();
    }
    if (this.ambientDust) {
      this.ambientDust.geometry.dispose();
      (this.ambientDust.material as THREE.Material).dispose();
    }

    this.outputPass?.dispose();
    this.bloomPass?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
