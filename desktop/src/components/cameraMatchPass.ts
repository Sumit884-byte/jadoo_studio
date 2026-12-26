import * as THREE from "three";

export interface ScreenLook {
  /** Grain standard deviation, 0..1 sRGB. */
  grain: number;
  /** Grain size in device pixels. */
  grainSize: number;
  /** Gaussian sigma in device pixels. */
  blur: number;
  black: number;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// The phone render is premultiplied. Work on straight sRGB colour, where the measurements were made.
const FRAGMENT = /* glsl */ `
uniform sampler2D phone;
uniform vec2 texel;
uniform vec2 seed;
uniform float blur;
uniform float grain;
uniform float grainSize;
uniform float black;
varying vec2 vUv;

vec4 blurred() {
  if (blur < 0.2) return texture2D(phone, vUv);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 o = vec2(float(x), float(y));
      float w = exp(-0.5 * dot(o, o));
      sum += texture2D(phone, vUv + o * blur * texel) * w;
      total += w;
    }
  }
  return sum / total;
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Three uniforms, centred and scaled to unit variance: close enough to a Gaussian.
float cell(vec2 p) {
  p += seed;
  return (hash(p) + hash(p + 71.7) + hash(p + 151.3) - 1.5) * 2.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  return mix(mix(cell(i), cell(i + vec2(1.0, 0.0)), f.x),
             mix(cell(i + vec2(0.0, 1.0)), cell(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec4 c = blurred();
  if (c.a < 0.002) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec3 rgb = sRGBTransferOETF(vec4(clamp(c.rgb / c.a, 0.0, 1.0), 1.0)).rgb;
  rgb = black + rgb * (1.0 - black);
  rgb += noise((gl_FragCoord.xy - 0.5) / grainSize) * grain;
  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`;

/** Renders the phone, then gives it the camera's softness, grain and black level. */
export class CameraMatchPass {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      phone: { value: this.target.texture },
      texel: { value: new THREE.Vector2(1, 1) },
      seed: { value: new THREE.Vector2() },
      blur: { value: 0 },
      grain: { value: 0 },
      grainSize: { value: 1 },
      black: { value: 0 },
    },
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(Math.max(1, size.x), Math.max(1, size.y));
    this.material.uniforms.texel.value.set(1 / Math.max(1, size.x), 1 / Math.max(1, size.y));
  }

  /** `time` seeds the grain, so a paused take keeps the same grain and a playing one shimmers. */
  render(scene: THREE.Scene, camera: THREE.Camera, look: ScreenLook, time: number): void {
    const u = this.material.uniforms;
    u.blur.value = look.blur;
    u.grain.value = look.grain;
    u.grainSize.value = look.grainSize;
    u.black.value = look.black;
    const frame = Math.round(time * 60) % 997;
    u.seed.value.set((frame * 37) % 509, (frame * 91) % 521);
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
