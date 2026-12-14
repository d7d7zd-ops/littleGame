import * as THREE from 'three';

const vert = /* glsl */ `
varying vec3 vWorld;
varying float vViewDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vViewDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uIslandRadius;
uniform float uIntensity;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uCrustColor;
uniform vec3 uHotColor;
uniform vec3 uGoldColor;
varying vec3 vWorld;
varying float vViewDist;

// --- Hash / value noise (cheap, good enough with domain warping) ---
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = ROT * p * 2.03 + 1.7;
    a *= 0.5;
  }
  return v;
}
// Ridged fbm: thin bright veins where noise crosses 0.5.
float ridged(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    v += a * n * n;
    p = ROT * p * 2.1 + 3.1;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vWorld.xz * 0.085;
  float t = uTime;

  // Slow radial drift outward from the island + swirl.
  float rad = length(vWorld.xz);
  vec2 radial = vWorld.xz / max(rad, 0.001);
  vec2 flow = radial * t * 0.02 + vec2(t * 0.012, -t * 0.008);

  // Domain-warped FBM (two levels).
  vec2 q = vec2(fbm(p + flow), fbm(p + vec2(5.2, 1.3) - flow * 0.8));
  vec2 r = vec2(fbm(p + 3.2 * q + vec2(1.7, 9.2) + t * 0.035), fbm(p + 3.2 * q + vec2(8.3, 2.8) - t * 0.03));
  float f = fbm(p + 2.6 * r);

  // Crust plates: high f = cooled crust; cracks between plates via ridged noise.
  float veins = ridged(p * 2.4 + r * 1.3 - flow * 1.5);
  float crust = smoothstep(0.34, 0.56, f);
  float pulse = 0.75 + 0.25 * sin(t * 1.7 + f * 9.0 + rad * 0.15);

  // Heat: low where crusted, high in veins and open lava.
  float heat = (1.0 - crust) * 0.62 + pow(veins, 5.0) * (0.5 + 0.5 * pulse) * 1.6;
  heat *= 0.7 + 0.3 * pulse;

  // Hot glow band hugging the island edge (lava churning under the rim).
  float edge = rad - uIslandRadius;
  heat += 0.55 * exp(-max(edge, 0.0) * 0.6) * (0.5 + 0.5 * fbm(p * 3.0 + t * 0.2));

  // Colour ramp: black-red crust -> deep red -> orange -> HDR gold.
  vec3 col = uCrustColor * (0.35 + 0.65 * (1.0 - crust)) * (0.6 + 0.4 * fbm(p * 6.0));
  col = mix(col, uHotColor, smoothstep(0.2, 0.8, heat));
  col = mix(col, uGoldColor, smoothstep(0.95, 1.6, heat));
  col *= uIntensity;

  // Distance darkening + ember fog.
  float fog = 1.0 - exp(-pow(vViewDist * uFogDensity, 1.6));
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createLavaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uTime: { value: 0 },
      uIslandRadius: { value: 22 },
      uIntensity: { value: 1 },
      uFogColor: { value: new THREE.Color(0.05, 0.012, 0.01) },
      uFogDensity: { value: 0.014 },
      uCrustColor: { value: new THREE.Color(0.075, 0.014, 0.01) },
      uHotColor: { value: new THREE.Color(1.15, 0.16, 0.015) },
      uGoldColor: { value: new THREE.Color(3.6, 1.45, 0.25) },
    },
  });
}
