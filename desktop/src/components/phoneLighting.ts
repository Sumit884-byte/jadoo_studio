import * as THREE from "three";
import type { RoomLight } from "../camera/roomLight";

const ENV_W = 256;
const ENV_H = 128;
const ENV_INTERVAL_MS = 1000;
/** The level the phone had before the room was measured; also used when there is no video. */
const DEFAULT_AMBIENT = 0.62;
const KEY_INTENSITY = 1.05;
const FILL_INTENSITY = 0.35;
const SCREEN_INTENSITY = 0.92;

/** Lights the phone from the camera frame: soft image-based light plus a key from the bright side. */
export class PhoneLighting {
  private readonly ambient = new THREE.AmbientLight(0xffffff, DEFAULT_AMBIENT);
  private readonly key = new THREE.DirectionalLight(0xf2f4f8, KEY_INTENSITY);
  private readonly fill = new THREE.DirectionalLight(0xc8d0dc, FILL_INTENSITY);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly canvas = document.createElement("canvas");
  private readonly texture: THREE.CanvasTexture;
  private target: THREE.WebGLRenderTarget | null = null;
  private envAt = -Infinity;
  private envLight: RoomLight | null = null;

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {
    this.key.position.set(-0.6, 0.9, 1.4);
    this.fill.position.set(0.7, -0.2, 1.1);
    scene.add(this.ambient, this.key, this.fill);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.canvas.width = ENV_W;
    this.canvas.height = ENV_H;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.mapping = THREE.EquirectangularReflectionMapping;
  }

  update(
    light: RoomLight,
    frame: HTMLCanvasElement,
    glass: THREE.MeshPhysicalMaterial,
    shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>,
  ): void {
    this.updateEnvironment(light, frame);
    this.ambient.intensity = this.scene.environment ? 0 : DEFAULT_AMBIENT * light.gain;
    this.key.color.setRGB(...light.tint);
    this.fill.color.setRGB(...light.tint);
    this.key.intensity = KEY_INTENSITY * light.gain;
    this.fill.intensity = FILL_INTENSITY * light.gain;
    this.key.position.set(light.dirX * 1.4, 0.5 + light.dirY, 1.2);
    this.fill.position.set(-light.dirX, -0.2, 1.1);

    // A display is its own light. It stands out in a dark room and washes out in a bright one.
    glass.emissiveIntensity = SCREEN_INTENSITY * Math.min(1.3, Math.max(0.85, light.gain ** -0.3));
    const height = shadow.userData.restY as number;
    shadow.position.x = -light.dirX * 0.12;
    shadow.position.y = height - Math.max(0, light.dirY) * 0.08;
    shadow.material.opacity = 0.3 + 0.15 * Math.min(1, Math.hypot(light.dirX, light.dirY));
  }

  dispose(): void {
    this.scene.environment = null;
    this.target?.dispose();
    this.texture.dispose();
    this.pmrem.dispose();
  }

  private updateEnvironment(light: RoomLight, frame: HTMLCanvasElement): void {
    const now = performance.now();
    if (this.envLight && now - this.envAt < ENV_INTERVAL_MS && !this.changed(light)) return;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    // The left half of the map is the room behind the phone. The room behind the camera is
    // unseen, so the right half repeats the frame flipped, which also keeps the seams continuous.
    const half = ENV_W / 2;
    ctx.drawImage(frame, 0, 0, half, ENV_H);
    ctx.save();
    ctx.translate(ENV_W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(frame, 0, 0, half, ENV_H);
    ctx.restore();
    this.texture.needsUpdate = true;
    this.target = this.pmrem.fromEquirectangular(this.texture, this.target);
    this.scene.environment = this.target.texture;
    this.envAt = now;
    this.envLight = light;
  }

  /** A seek or a lamp switched on should not wait for the next scheduled refresh. */
  private changed(light: RoomLight): boolean {
    const was = this.envLight;
    return !was || Math.abs(was.gain - light.gain) > 0.12;
  }
}

/** Soft-edged black plane; a hard rectangle reads as a second card behind the phone. */
export function makeSoftShadow(
  width: number,
  height: number,
): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = Math.abs((2 * (x + 0.5)) / size - 1);
      const v = Math.abs((2 * (y + 0.5)) / size - 1);
      const d = Math.min(1, Math.hypot(Math.max(0, u - 0.5), Math.max(0, v - 0.5)) / 0.5);
      const fade = 1 - d * d * (3 - 2 * d);
      data[(y * size + x) * 4 + 3] = Math.round(fade * 255);
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.32, depthWrite: false }),
  );
}
