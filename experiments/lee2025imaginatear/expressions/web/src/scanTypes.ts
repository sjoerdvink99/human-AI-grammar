import type { CameraPose, Instance3D, Mask2D, PointCloud } from "../../shared/types";

export interface ScanArtifacts {
  createdAt: string;
  frames: {
    pose: CameraPose;
    rgbRaw: string;
    rgbEnhanced: string;
    enhancement: { exposure: number; gamma: number; contrast: number; denoise: number };
    sensorDepth: string;
    inferredDepth: number[][];
    completedDepth: string;
    fill: { scale: number; filled: number };
  }[];
  rawMaskCount: number;
  masks: Mask2D[];
  crops: { id: string; objectCrop: string; contextCrop: string }[];
  pointCloud: PointCloud;
  instances: Instance3D[];
}
