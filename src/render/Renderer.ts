import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export type Quality = 'high' | 'medium' | 'low';

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.55 },
    uTime: { value: 0 },
    uHighlight: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uTime;
    uniform float uHighlight;
    varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      // Slow-mo: slight chromatic split toward the edges.
      vec2 ca = d * 0.006 * uHighlight;
      vec4 c = texture2D(tDiffuse, vUv);
      c.r = texture2D(tDiffuse, vUv + ca).r;
      c.b = texture2D(tDiffuse, vUv - ca).b;
      float v = smoothstep(0.85, 0.25, length(d * vec2(1.15, 1.0)));
      c.rgb *= mix(1.0 - (uStrength + 0.3 * uHighlight), 1.0, v);
      // Warm grade + cinematic letterbox.
      c.rgb = mix(c.rgb, c.rgb * vec3(1.08, 0.97, 0.9), uHighlight);
      float bar = 0.075 * uHighlight;
      if (vUv.y < bar || vUv.y > 1.0 - bar) c.rgb = vec3(0.0);
      // Warm the darks slightly (lava ambience) and add fine grain.
      c.rgb += vec3(0.012, 0.003, 0.0) * (1.0 - v);
      c.rgb += (h(vUv * 913.0) - 0.5) * 0.012;
      gl_FragColor = c;
    }
  `,
};

/** Owns WebGLRenderer, scene, lights and the post-processing chain. */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private vignette: ShaderPass | null = null;
  private renderPass: RenderPass | null = null;
  readonly moon: THREE.DirectionalLight;
  quality: Quality;
  private camera: THREE.Camera | null = null;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const s = this.scene;
    s.background = new THREE.Color(0.03, 0.008, 0.008);
    s.fog = new THREE.FogExp2(new THREE.Color(0.05, 0.012, 0.01), 0.012);

    // Cold sky / hot ground hemisphere: lava bounce from below.
    s.add(new THREE.HemisphereLight(new THREE.Color(0.25, 0.32, 0.6), new THREE.Color(1.0, 0.33, 0.08), 1.25));
    // Dim cold moonlight key.
    this.moon = new THREE.DirectionalLight(new THREE.Color(0.62, 0.72, 1.0), 1.9);
    this.moon.position.set(-18, 40, -6);
    this.moon.castShadow = true;
    const sc = this.moon.shadow.camera;
    sc.left = -27;
    sc.right = 27;
    sc.top = 27;
    sc.bottom = -27;
    sc.near = 5;
    sc.far = 90;
    this.moon.shadow.bias = -0.0008;
    this.moon.shadow.normalBias = 0.03;
    s.add(this.moon);
    s.add(this.moon.target);
    // Lava glow from below (lights undersides and cliff faces).
    const under = new THREE.DirectionalLight(new THREE.Color(1.0, 0.38, 0.1), 2.8);
    under.position.set(4, -20, 8);
    s.add(under);
    // Warm back rim for silhouettes.
    const rim = new THREE.DirectionalLight(new THREE.Color(1.0, 0.45, 0.18), 1.6);
    rim.position.set(6, 7, -30);
    s.add(rim);

    this.applyQuality();
  }

  setCamera(camera: THREE.Camera): void {
    this.camera = camera;
    if (this.renderPass) this.renderPass.camera = camera;
    this.applyQuality();
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.applyQuality();
  }

  private applyQuality(): void {
    const q = this.quality;
    const dprCap = q === 'high' ? 2 : q === 'medium' ? 1.35 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.shadowMap.enabled = q !== 'low';
    this.moon.castShadow = q !== 'low';
    const sz = q === 'high' ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== sz) {
      this.moon.shadow.mapSize.set(sz, sz);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    if (q === 'low') {
      this.composer?.dispose();
      this.composer = null;
      this.bloom = null;
    } else if (!this.composer && this.camera) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q === 'high' ? 4 : 0 });
      const composer = new EffectComposer(this.renderer, rt);
      this.renderPass = new RenderPass(this.scene, this.camera);
      composer.addPass(this.renderPass);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.62, 0.5, 1.0);
      composer.addPass(this.bloom);
      this.vignette = new ShaderPass(VignetteShader);
      composer.addPass(this.vignette);
      composer.addPass(new OutputPass());
      this.composer = composer;
    }
    this.resize(this.width, this.height);
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(this.width, this.height);
    }
  }

  /** 0..1 slow-mo highlight grading (no-op on low quality). */
  setHighlight(k: number): void {
    if (this.vignette) this.vignette.uniforms.uHighlight!.value = k;
    if (this.bloom) this.bloom.strength = 0.62 + 0.1 * k;
  }

  get pixelHeight(): number {
    return this.height * this.renderer.getPixelRatio();
  }

  render(time: number): void {
    if (!this.camera) return;
    if (this.composer) {
      if (this.vignette) this.vignette.uniforms.uTime!.value = time % 10;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
