import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { PhoneOverlayMode } from "../core/settings";
import { PHONE_HEIGHT_RATIO, PHONE_THICKNESS_RATIO } from "../tracking/phoneBounds";
import { toMirroredPreviewAnchor } from "../tracking/phoneAnchor";
import type { HandTrackingResult } from "../tracking/types";

interface Props {
  tracking: HandTrackingResult | null;
  showWatermark: boolean;
  overlayMode?: PhoneOverlayMode;
}

interface PhoneScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  phone: THREE.Group;
  screenCtx: CanvasRenderingContext2D;
  screenTexture: THREE.CanvasTexture;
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

function makeBody(width: number, height: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(roundedRect(width, height, radius), {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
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

function paintScreen(ctx: CanvasRenderingContext2D, watermark: boolean): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#2a3344");
  g.addColorStop(0.55, "#141820");
  g.addColorStop(1, "#1a1e28");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.3, h * 0.22, 8, w * 0.3, h * 0.22, w * 0.7);
  glow.addColorStop(0, "rgba(80, 96, 120, 0.35)");
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const { time, date } = lockClock(new Date());
  ctx.fillStyle = "#f3f5f8";
  ctx.textAlign = "center";
  ctx.font = `600 ${Math.round(w * 0.22)}px -apple-system, "SF Pro Display", system-ui, sans-serif`;
  ctx.fillText(time, w / 2, h * 0.28);
  ctx.globalAlpha = 0.72;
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
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.font = `600 ${Math.round(w * 0.045)}px system-ui, sans-serif`;
    ctx.fillText("Jadoo Studio", w / 2, h * 0.62);
  }

  ctx.fillStyle = "rgba(255,255,255,0.14)";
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
      map: screenTexture,
      roughness: 0.18,
      metalness: 0.04,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
      emissive: 0x0a0c12,
      emissiveIntensity: 0.35,
    }),
  );
  glass.position.z = depth * 0.56;
  glass.userData.overlay = "screen";
  group.add(glass);

  const island = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.055, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x05060a, roughness: 0.4, metalness: 0.2 }),
  );
  island.position.set(0, height * 0.38, depth * 0.52);
  island.userData.overlay = "body";
  group.add(island);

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

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, height * 0.55),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  shadow.position.set(0.04, -height * 0.08, -depth * 0.9);
  shadow.userData.overlay = "body";
  group.add(shadow);

  group.userData.glass = glass;
  group.userData.island = island;
  group.userData.depth = depth;
  return group;
}

function applyOverlayMode(phone: THREE.Group, mode: PhoneOverlayMode): void {
  const onDevice = mode === "onDevice";
  phone.traverse((obj: THREE.Object3D) => {
    if (obj.userData.overlay === "body") obj.visible = !onDevice;
  });
  const glass = phone.userData.glass as THREE.Mesh | undefined;
  const island = phone.userData.island as THREE.Mesh | undefined;
  const depth = (phone.userData.depth as number | undefined) ?? PHONE_THICKNESS_RATIO;
  if (glass) {
    glass.scale.set(onDevice ? 1.1 : 1, onDevice ? 1.05 : 1, 1);
    glass.position.z = onDevice ? depth * 0.08 : depth * 0.56;
  }
  if (island) island.position.z = onDevice ? depth * 0.1 : depth * 0.52;
}

function createScene(): PhoneScene | null {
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, 0.01, 8);
  camera.position.set(0, 0, 2);

  scene.add(new THREE.AmbientLight(0xffffff, 0.62));
  const key = new THREE.DirectionalLight(0xf2f4f8, 1.05);
  key.position.set(-0.6, 0.9, 1.4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xc8d0dc, 0.35);
  fill.position.set(0.7, -0.2, 1.1);
  scene.add(fill);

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
  };
}

function disposeScene(bundle: PhoneScene): void {
  bundle.scene.traverse((obj: THREE.Object3D) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) mat.dispose();
    }
  });
  bundle.screenTexture.dispose();
  bundle.renderer.dispose();
}

function fitCamera(bundle: PhoneScene, width: number, height: number): number {
  if (width < 2 || height < 2) return 1;
  bundle.renderer.setSize(width, height);
  const aspect = width / height;
  bundle.camera.left = 0;
  bundle.camera.right = 1;
  bundle.camera.top = 1 / aspect;
  bundle.camera.bottom = 0;
  bundle.camera.updateProjectionMatrix();
  return aspect;
}

export function Phone3DOverlay({ tracking, showWatermark, overlayMode = "virtual" }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PhoneScene | null>(null);
  const aspectRef = useRef(1);
  const watermarkRef = useRef(showWatermark);
  watermarkRef.current = showWatermark;
  const overlayModeRef = useRef(overlayMode);
  overlayModeRef.current = overlayMode;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const bundle = createScene();
    if (!bundle) return;
    sceneRef.current = bundle;
    host.appendChild(bundle.renderer.domElement);

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      aspectRef.current = fitCamera(bundle, w, h);
      bundle.renderer.render(bundle.scene, bundle.camera);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    return () => {
      ro.disconnect();
      bundle.renderer.domElement.remove();
      disposeScene(bundle);
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const bundle = sceneRef.current;
    const raw = tracking?.phoneAnchor;
    if (!bundle) return;
    if (!raw) {
      bundle.phone.visible = false;
      bundle.renderer.render(bundle.scene, bundle.camera);
      return;
    }

    const anchor = toMirroredPreviewAnchor(raw);
    const aspect = aspectRef.current || 1;
    bundle.phone.visible = true;
    applyOverlayMode(bundle.phone, overlayModeRef.current);
    bundle.phone.position.set(anchor.x, (1 - anchor.y) / aspect, 0);
    bundle.phone.scale.setScalar(anchor.scale);
    bundle.phone.rotation.order = "ZYX";
    bundle.phone.rotation.z = anchor.rotationRad;
    bundle.phone.rotation.x = -anchor.pitchRad;
    bundle.phone.rotation.y = anchor.rollRad;

    paintScreen(bundle.screenCtx, watermarkRef.current);
    bundle.screenTexture.needsUpdate = true;
    bundle.renderer.render(bundle.scene, bundle.camera);
  }, [tracking, showWatermark, overlayMode]);

  return (
    <div
      ref={hostRef}
      className="phone-3d-host"
      data-has-phone={tracking?.phoneAnchor ? "1" : "0"}
      aria-hidden
    />
  );
}
