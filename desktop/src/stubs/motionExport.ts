/** Export tracked phone transform for Unreal / Blender — build later. */

export interface PhoneTransformSample {
  timeMs: number;
  position: [number, number, number];
  rotationQuat: [number, number, number, number];
}

export type MotionExportFormat = "gltf" | "csv" | "unreal_json";

export interface MotionExportTarget {
  format: MotionExportFormat;
  label: string;
  export(samples: PhoneTransformSample[], destinationPath: string): Promise<void>;
}

export class StubMotionExport implements MotionExportTarget {
  format: MotionExportFormat = "gltf";
  label = "glTF animation (stub)";

  async export(_samples: PhoneTransformSample[], _destinationPath: string): Promise<void> {
    throw new Error("Motion export not implemented yet");
  }
}
