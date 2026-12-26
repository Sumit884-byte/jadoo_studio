import * as THREE from "three";
import { NEUTRAL_LOOK, lookOnScreen, type CameraLook } from "../camera/cameraMatch";
import type { RoomLight } from "../camera/roomLight";
import { RoomSampler } from "../camera/roomSampler";
import { getVideoCoverTransform } from "../camera/videoCover";
import type { PhoneOverlayMode } from "../core/settings";
import type { PhoneAnchor } from "../tracking/phoneAnchor";
import { PHONE_HEIGHT_RATIO, PHONE_THICKNESS_RATIO } from "../tracking/phoneBounds";
import { CameraMatchPass } from "./cameraMatchPass";
import { PhoneLighting, makeSoftShadow } from "./phoneLighting";

/** The 3D phone itself, shared by the live overlay and the final render. */

export interface PhoneScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  phone: THREE.Group;
  screenCtx: CanvasRenderingContext2D;
  screenTexture: THREE.CanvasTexture;
  lighting: PhoneLighting;
  match: CameraMatchPass;
  sampler: RoomSampler;
}

function roundedRect(width: number, height: number, radius: number): THREE.Shape {
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

const BEVEL = 0.012;

/** Just proud of the chassis front face, bevel included, or the body hides the screen. */
function glassRestZ(depth: number): number {
  return depth / 2 + BEVEL + 0.002;
}

function makeBody(width: number, height: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(roundedRect(width, height, radius), {
    depth,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: 0.01,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

function lockClock(now: Date): { time: string; date: string } {
  return {
    time: now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: false }),
    date: now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
  };
}

export function paintScreen(ctx: CanvasRenderingContext2D, watermark: boolean): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  // Bright enough to read as switched on: a near-black wallpaper looks like a dead phone.
  const g = ctx.createLinearGradient(0, 0, w * 0.5, h);
  g.addColorStop(0, "#1d4f9e");
  g.addColorStop(0.45, "#5f7fd0");
  g.addColorStop(0.75, "#b79ad6");
  g.addColorStop(1, "#f0b49c");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.75, h * 0.6, 8, w * 0.75, h * 0.6, w * 0.95);
  glow.addColorStop(0, "rgba(255, 226, 204, 0.5)");
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const { time, date } = lockClock(new Date());
  ctx.fillStyle = "#f3f5f8";
  ctx.textAlign = "center";
  ctx.font = `600 ${Math.round(w * 0.22)}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  ctx.fillText(time, w / 2, h * 0.28);
  ctx.globalAlpha = 0.9;
  ctx.font = `500 ${Math.round(w * 0.048)}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  ctx.fillText(date, w / 2, h * 0.34);
  ctx.globalAlpha = 1;

  const islandW = w * 0.28;
  const islandH = h * 0.038;
  const islandX = (w - islandW) / 2;
  const islandY = h * 0.035;
  ctx.fillStyle = "#05060a";
  ctx.beginPath();
  const ir = islandH / 2;
  ctx.moveTo(islandX + ir, islandY);
  ctx.arcTo(islandX + islandW, islandY, islandX + islandW, islandY + islandH, ir);
  ctx.arcTo(islandX + islandW, islandY + islandH, islandX, islandY + islandH, ir);
  ctx.arcTo(islandX, islandY + islandH, islandX, islandY, ir);
  ctx.arcTo(islandX, islandY, islandX + islandW, islandY, ir);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#1a2230";
  ctx.beginPath();
  ctx.arc(islandX + islandW * 0.78, islandY + islandH / 2, islandH * 0.28, 0, Math.PI * 2);
  ctx.fill();

  if (watermark) {
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `600 ${Math.round(w * 0.045)}px system-ui, sans-serif`;
    ctx.fillText("Conjure", w / 2, h * 0.62);
  }

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.beginPath();
  const barX = w * 0.32;
  const barY = h * 0.92;
  const barW = w * 0.36;
  const barH = h * 0.012;
  const br = barH / 2;
  ctx.moveTo(barX + br, barY);
  ctx.arcTo(barX + barW, barY, barX + barW, barY + barH, br);
  ctx.arcTo(barX + barW, barY + barH, barX, barY + barH, br);
  ctx.arcTo(barX, barY + barH, barX, barY, br);
  ctx.arcTo(barX, barY, barX + barW, barY, br);
  ctx.closePath();
  ctx.fill();
}

function buildPhone(screenTexture: THREE.CanvasTexture): THREE.Group {
  const group = new THREE.Group();
  const height = PHONE_HEIGHT_RATIO;
  const depth = PHONE_THICKNESS_RATIO;

  const chassis = new THREE.Mesh(
    makeBody(1, height, depth, 0.12),
    new THREE.MeshStandardMaterial({
      color: 0x2a2d33,
      metalness: 0.82,
      roughness: 0.32,
    }),
  );
  chassis.castShadow = false;
  chassis.userData.overlay = "body";
  group.add(chassis);

  const rim = new THREE.Mesh(
    makeBody(0.98, height * 0.985, depth * 0.22, 0.11),
    new THREE.MeshStandardMaterial({
      color: 0x8a8e96,
      metalness: 0.88,
      roughness: 0.28,
    }),
  );
  rim.position.z = depth * 0.28;
  rim.userData.overlay = "body";
  group.add(rim);

  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, height * 0.94),
    new THREE.MeshPhysicalMaterial({
      color: 0x050608,
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
      emissive: 0xffffff,
      emissiveMap: screenTexture,
      emissiveIntensity: 0.7,
    }),
  );
  glass.position.z = glassRestZ(depth);
  glass.userData.overlay = "screen";
  group.add(glass);

  const btnMat = new THREE.MeshStandardMaterial({
    color: 0x3a3d44,
    metalness: 0.7,
    roughness: 0.4,
  });
  const silent = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.045, 0.012), btnMat);
  silent.position.set(-0.51, height * 0.28, 0);
  const volUp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.014), btnMat);
  volUp.position.set(-0.512, height * 0.12, 0);
  const volDown = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.014), btnMat);
  volDown.position.set(-0.512, height * 0.02, 0);
  const power = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.11, 0.014), btnMat);
  power.position.set(0.512, height * 0.1, 0);
  for (const btn of [silent, volUp, volDown, power]) btn.userData.overlay = "body";
  group.add(silent, volUp, volDown, power);

  const shadow = makeSoftShadow(1.5, height * 0.9);
  shadow.userData.restY = -height * 0.08;
  shadow.position.set(0.04, shadow.userData.restY, -depth * 0.9);
  shadow.userData.overlay = "body";
  group.add(shadow);

  group.userData.glass = glass;
  group.userData.shadow = shadow;
  group.userData.depth = depth;
  return group;
}

export function applyOverlayMode(phone: THREE.Group, mode: PhoneOverlayMode): void {
  const onDevice = mode === "onDevice";
  phone.traverse((obj: THREE.Object3D) => {
    if (obj.userData.overlay === "body") obj.visible = !onDevice;
  });
  const glass = phone.userData.glass as THREE.Mesh | undefined;
  const depth = (phone.userData.depth as number | undefined) ?? PHONE_THICKNESS_RATIO;
  if (glass) {
    glass.scale.set(onDevice ? 1.1 : 1, onDevice ? 1.05 : 1, 1);
    glass.position.z = onDevice ? depth * 0.08 : glassRestZ(depth);
  }
}

export function createScene(pixelRatio = Math.min(window.devicePixelRatio || 1, 2)): PhoneScene | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
    });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = "phone-3d-overlay";
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, 0.01, 8);
  camera.position.set(0, 0, 2);

  const screenCanvas = document.createElement("canvas");
  screenCanvas.width = 360;
  screenCanvas.height = 780;
  const screenCtx = screenCanvas.getContext("2d");
  if (!screenCtx) {
    renderer.dispose();
    return null;
  }
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.anisotropy = 4;

  const phone = buildPhone(screenTexture);
  scene.add(phone);

  return {
    renderer,
    scene,
    camera,
    phone,
    screenCtx,
    screenTexture,
    lighting: new PhoneLighting(renderer, scene),
    match: new CameraMatchPass(renderer),
    sampler: new RoomSampler(),
  };
}

export function disposeScene(bundle: PhoneScene): void {
  bundle.scene.traverse((obj: THREE.Object3D) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshBasicMaterial) mat.map?.dispose();
        mat.dispose();
      }
    }
  });
  bundle.screenTexture.dispose();
  bundle.lighting.dispose();
  bundle.match.dispose();
  bundle.renderer.dispose();
}

export function fitCamera(bundle: PhoneScene, width: number, height: number): number {
  if (width < 2 || height < 2) return 1;
  bundle.renderer.setSize(width, height);
  bundle.match.resize();
  const aspect = width / height;
  bundle.camera.left = 0;
  bundle.camera.right = 1;
  bundle.camera.top = 1 / aspect;
  bundle.camera.bottom = 0;
  bundle.camera.updateProjectionMatrix();
  return aspect;
}

/** Light the phone from the video under it, then render it with that camera's look. */
export function renderPhone(
  bundle: PhoneScene,
  video: HTMLVideoElement | null,
  focus: { x: number; y: number } | null,
): void {
  const canvas = bundle.renderer.domElement;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  const room = video && focus ? bundle.sampler.sample(video, cssW, cssH, focus) : null;
  if (!video || !room) {
    bundle.match.render(bundle.scene, bundle.camera, { ...lookOnScreen(NEUTRAL_LOOK, 1), black: 0 }, 0);
    return;
  }
  bundle.lighting.update(
    room.light,
    room.frame,
    (bundle.phone.userData.glass as THREE.Mesh).material as THREE.MeshPhysicalMaterial,
    bundle.phone.userData.shadow,
  );
  const cover = getVideoCoverTransform(video.videoWidth, video.videoHeight, cssW, cssH);
  const devicePx = cover.scale * bundle.renderer.getPixelRatio();
  bundle.match.render(
    bundle.scene,
    bundle.camera,
    { ...lookOnScreen(room.look, devicePx), black: room.look.black },
    video.currentTime,
  );
}

/** Place the phone. `anchor` is in display space: pass it mirrored for the preview, as is for export. */
export function posePhone(bundle: PhoneScene, anchor: PhoneAnchor, aspect: number, mode: PhoneOverlayMode): void {
  bundle.phone.visible = true;
  applyOverlayMode(bundle.phone, mode);
  bundle.phone.position.set(anchor.x, (1 - anchor.y) / aspect, 0);
  bundle.phone.scale.setScalar(anchor.scale);
  bundle.phone.rotation.order = "ZYX";
  // The anchor turns clockwise on a y-down picture; the scene is y-up.
  bundle.phone.rotation.z = -anchor.rotationRad;
  bundle.phone.rotation.x = -anchor.pitchRad;
  bundle.phone.rotation.y = anchor.rollRad;
}

/** Light and draw from measurements the caller already has, at one device pixel per video pixel. */
export function renderPhoneFrame(
  bundle: PhoneScene,
  light: RoomLight,
  look: CameraLook,
  frame: HTMLCanvasElement,
  time: number,
): void {
  bundle.lighting.update(
    light,
    frame,
    (bundle.phone.userData.glass as THREE.Mesh).material as THREE.MeshPhysicalMaterial,
    bundle.phone.userData.shadow,
  );
  bundle.match.render(bundle.scene, bundle.camera, { ...lookOnScreen(look, 1), black: look.black }, time);
}
