interface Landmark { x: number; y: number; z: number }
interface Files { wasmLoaderPath: string; wasmBinaryPath: string }
export class FilesetResolver { static forVisionTasks(base: string): Promise<Files> }
export class HandLandmarker {
  static createFromOptions(files: Files, options: object): Promise<HandLandmarker>;
  detectForVideo(image: ImageBitmap | VideoFrame, t: number): { landmarks: Landmark[][]; handedness: { categoryName: string }[][] };
  close(): void;
}
