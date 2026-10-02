import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

type PoseSnap = { bone: THREE.Bone; quaternion: THREE.Quaternion };

export class StageModel {
  readonly canvas: HTMLCanvasElement;
  hasModel = false;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 50);
  private readonly loader = new GLTFLoader();
  private readonly desk: THREE.Mesh;
  private readonly chair: THREE.Mesh;
  private host: THREE.Object3D | null = null;
  private running = false;
  private seated = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setClearColor(0x090807);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const hemi = new THREE.HemisphereLight(0xfff4e5, 0x2a241c, 1.1);
    const key = new THREE.DirectionalLight(0xfff1df, 2.2);
    key.position.set(1.2, 2.2, 1.6);
    const fill = new THREE.DirectionalLight(0xc9d7e8, 0.6);
    fill.position.set(-1.6, 1.2, 0.8);
    this.scene.add(hemi, key, fill);

    const wood = new THREE.MeshStandardMaterial({ color: 0x2a241c, roughness: 0.85 });
    this.desk = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wood);
    this.chair = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wood);
    this.chair.visible = false;
    this.scene.add(this.desk, this.chair);
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.focusAboveCard();
    this.camera.updateProjectionMatrix();
  }

  setVisible(show: boolean): void {
    const on = show && this.hasModel;
    this.canvas.hidden = !on;
    this.canvas.parentElement?.classList.toggle("has-model", on);
    if (!on) {
      this.running = false;
      return;
    }
    this.canvas.parentElement?.getBoundingClientRect();
    this.resize();
    if (this.host) this.frameHost(this.host, this.seated);
    this.start();
  }

  async load(file: File): Promise<string> {
    const name = file.name.toLowerCase();
    if (!name.endsWith(".glb") && !name.endsWith(".gltf")) {
      throw new Error("Use a .glb or .gltf file.");
    }
    const url = URL.createObjectURL(file);
    try {
      const gltf = await this.loader.loadAsync(url);
      this.replaceHost(gltf.scene);
      this.seated = sitIfPossible(gltf.scene);
      this.frameHost(gltf.scene, this.seated);
      this.hasModel = true;
      this.setVisible(true);
      return this.seated
        ? `${file.name} is seated at the desk.`
        : `${file.name} is at the desk. No leg bones were found, so the desk covers the lower body.`;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Use a")) throw error;
      throw new Error("Could not read that file. A single .glb works from this button.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(tick);
    };
    tick();
  }

  private replaceHost(next: THREE.Object3D): void {
    if (this.host) {
      this.scene.remove(this.host);
      disposeObject(this.host);
    }
    this.host = next;
    this.scene.add(next);
  }

  private frameHost(host: THREE.Object3D, seated: boolean): void {
    host.position.set(0, 0, 0);
    host.scale.setScalar(1);
    host.updateMatrixWorld(true);
    const raw = boundsOf(host);
    const rawSize = raw.getSize(new THREE.Vector3());
    const scale = 1.7 / Math.max(rawSize.y, 0.001);
    host.scale.setScalar(scale);
    host.updateMatrixWorld(true);

    const fitted = boundsOf(host);
    const center = fitted.getCenter(new THREE.Vector3());
    host.position.x -= center.x;
    host.position.z -= center.z;
    host.position.y -= fitted.min.y;
    host.updateMatrixWorld(true);

    const box = boundsOf(host);
    const size = box.getSize(new THREE.Vector3());
    const mid = box.getCenter(new THREE.Vector3());
    const eyeY = box.max.y - size.y * 0.08;
    this.camera.position.set(mid.x, eyeY, box.max.z + Math.max(size.y * 1.05, 1.4));
    this.camera.lookAt(mid.x, eyeY - size.y * 0.12, mid.z);
    this.focusAboveCard();
    this.camera.updateProjectionMatrix();

    this.desk.scale.set(Math.max(size.x * 1.6, 1.1), 0.05, Math.max(size.z * 0.9, 0.45));
    this.desk.position.set(mid.x, eyeY - size.y * 0.38, box.max.z + size.z * 0.2);

    this.chair.visible = seated;
    this.chair.scale.set(Math.max(size.x * 0.55, 0.4), 0.06, Math.max(size.z * 0.5, 0.35));
    this.chair.position.set(mid.x, box.min.y + 0.02, mid.z);
  }

  private focusAboveCard(): void {
    const stage = this.canvas.getBoundingClientRect();
    const width = Math.max(1, stage.width);
    const height = Math.max(1, stage.height);
    this.camera.clearViewOffset();
    this.camera.aspect = width / height;
  }
}

function boundsOf(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  let count = 0;
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone) {
      obj.getWorldPosition(point);
      box.expandByPoint(point);
      count += 1;
    }
  });
  if (count < 4) return new THREE.Box3().setFromObject(root);
  return box;
}

function sitIfPossible(root: THREE.Object3D): boolean {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone) bones.push(obj);
  });
  const snap: PoseSnap[] = bones.map((bone) => ({ bone, quaternion: bone.quaternion.clone() }));
  const hips = findBone(bones, (name) => name.includes("hips") || name.endsWith("pelvis"));
  const hipsPosition = hips?.position.clone();
  const posed = poseSeated(root, bones);
  if (!posed) {
    for (const item of snap) item.bone.quaternion.copy(item.quaternion);
    if (hips && hipsPosition) hips.position.copy(hipsPosition);
    root.updateMatrixWorld(true);
    return false;
  }
  root.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh;
    mesh.skeleton?.update();
  });
  return true;
}

function poseSeated(root: THREE.Object3D, bones: THREE.Bone[]): boolean {
  const leftThigh = findBone(bones, (name) => side(name, "left") && thigh(name));
  const rightThigh = findBone(bones, (name) => side(name, "right") && thigh(name));
  const leftShin = findBone(bones, (name) => side(name, "left") && shin(name));
  const rightShin = findBone(bones, (name) => side(name, "right") && shin(name));
  if (!leftThigh || !rightThigh || !leftShin || !rightShin) return false;

  const leftFoot = findBone(bones, (name) => side(name, "left") && name.includes("foot"));
  const rightFoot = findBone(bones, (name) => side(name, "right") && name.includes("foot"));
  const spine = findBone(bones, (name) => name.endsWith("spine"));
  const leftArm = findBone(bones, (name) => upperArm(name, "left"));
  const rightArm = findBone(bones, (name) => upperArm(name, "right"));
  const leftFore = findBone(bones, (name) => side(name, "left") && name.includes("forearm"));
  const rightFore = findBone(bones, (name) => side(name, "right") && name.includes("forearm"));
  const hips = findBone(bones, (name) => name.includes("hips") || name.endsWith("pelvis"));

  root.updateMatrixWorld(true);
  const floorY = Math.min(worldPoint(leftFoot ?? leftShin).y, worldPoint(rightFoot ?? rightShin).y);
  const up = new THREE.Vector3(0, 1, 0);
  const down = up.clone().negate();
  const across = worldPoint(leftThigh).sub(worldPoint(rightThigh)).normalize();
  const forward = new THREE.Vector3().crossVectors(across, up).normalize();
  if (forward.lengthSq() < 0.5) return false;

  if (spine) aimBone(root, spine, up.clone().multiplyScalar(0.94).add(forward.clone().multiplyScalar(0.34)));
  aimBone(root, leftThigh, forward.clone().multiplyScalar(0.96).add(down.clone().multiplyScalar(0.28)));
  aimBone(root, rightThigh, forward.clone().multiplyScalar(0.96).add(down.clone().multiplyScalar(0.28)));
  aimBone(root, leftShin, down.clone().multiplyScalar(0.97).add(forward.clone().multiplyScalar(0.18)));
  aimBone(root, rightShin, down.clone().multiplyScalar(0.97).add(forward.clone().multiplyScalar(0.18)));
  if (leftFoot) aimBone(root, leftFoot, forward.clone().multiplyScalar(0.92).add(down.clone().multiplyScalar(0.28)));
  if (rightFoot) aimBone(root, rightFoot, forward.clone().multiplyScalar(0.92).add(down.clone().multiplyScalar(0.28)));
  if (leftArm) {
    aimBone(
      root,
      leftArm,
      down.clone().multiplyScalar(0.55).add(across.clone().multiplyScalar(0.25)).add(forward.clone().multiplyScalar(0.55)),
    );
  }
  if (rightArm) {
    aimBone(
      root,
      rightArm,
      down.clone().multiplyScalar(0.55).add(across.clone().negate().multiplyScalar(0.25)).add(forward.clone().multiplyScalar(0.55)),
    );
  }
  if (leftFore) {
    aimBone(
      root,
      leftFore,
      forward.clone().multiplyScalar(0.75).add(down.clone().multiplyScalar(0.55)).add(across.clone().multiplyScalar(0.15)),
    );
  }
  if (rightFore) {
    aimBone(
      root,
      rightFore,
      forward.clone().multiplyScalar(0.75).add(down.clone().multiplyScalar(0.55)).add(across.clone().negate().multiplyScalar(0.15)),
    );
  }

  if (hips?.parent) {
    const ankle = Math.min(worldPoint(leftFoot ?? leftShin).y, worldPoint(rightFoot ?? rightShin).y);
    const target = worldPoint(hips);
    target.y -= ankle - floorY;
    hips.position.copy(hips.parent.worldToLocal(target));
    root.updateMatrixWorld(true);
  }
  return true;
}

function aimBone(root: THREE.Object3D, bone: THREE.Bone, desired: THREE.Vector3): void {
  root.updateMatrixWorld(true);
  const child = bone.children.find((item) => item instanceof THREE.Bone);
  if (!child || !bone.parent) return;
  const current = worldPoint(child).sub(worldPoint(bone));
  if (current.lengthSq() < 1e-8) return;
  const delta = new THREE.Quaternion().setFromUnitVectors(current.normalize(), desired.clone().normalize());
  const worldQ = new THREE.Quaternion();
  bone.getWorldQuaternion(worldQ);
  const parentQ = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentQ);
  bone.quaternion.copy(parentQ.invert().multiply(delta.multiply(worldQ)));
  root.updateMatrixWorld(true);
}

function worldPoint(obj: THREE.Object3D): THREE.Vector3 {
  return obj.getWorldPosition(new THREE.Vector3());
}

function upperArm(name: string, which: "left" | "right"): boolean {
  return (
    side(name, which) &&
    name.includes("arm") &&
    !name.includes("fore") &&
    !name.includes("hand") &&
    !name.includes("shoulder")
  );
}

function findBone(bones: THREE.Bone[], test: (name: string) => boolean): THREE.Bone | undefined {
  return bones.find((bone) => test(compact(bone.name)));
}

function compact(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function side(name: string, which: "left" | "right"): boolean {
  return name.includes(which);
}

function thigh(name: string): boolean {
  return (name.includes("upleg") || name.includes("thigh") || name.includes("upperleg")) && !name.includes("arm");
}

function shin(name: string): boolean {
  return (
    (name.includes("shin") || name.includes("calf") || name.endsWith("leg") || name.includes("lowerleg")) &&
    !name.includes("upleg") &&
    !name.includes("thigh") &&
    !name.includes("upper") &&
    !name.includes("arm") &&
    !name.includes("foot")
  );
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const item of material) item.dispose();
    } else {
      material?.dispose();
    }
  });
}
