export type GenerationStatus = "queued" | "processing" | "succeeded" | "failed" | "cancelled";

export type GenerationInput = {
  prompt: string;
  negativePrompt?: string;
  duration: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  resolution: "720p" | "1080p";
  seed?: number;
};

export type GenerationTask = {
  id: string;
  status: GenerationStatus;
  progress: number;
  outputUrl?: string;
  error?: string;
};

export interface VideoModelAdapter {
  readonly id: string;
  textToVideo(input: GenerationInput): Promise<GenerationTask>;
  imageToVideo(input: GenerationInput & { imageUrl: string }): Promise<GenerationTask>;
  startEndFrameVideo(input: GenerationInput & { startFrameUrl: string; endFrameUrl: string }): Promise<GenerationTask>;
  extendVideo(input: { taskId: string; seconds: number }): Promise<GenerationTask>;
  getTaskStatus(taskId: string): Promise<GenerationTask>;
  cancelTask(taskId: string): Promise<void>;
  downloadResult(taskId: string): Promise<Response>;
}

export class MockVideoAdapter implements VideoModelAdapter {
  readonly id = "motiondna-mock";

  private task(): GenerationTask {
    return { id: crypto.randomUUID(), status: "queued", progress: 0 };
  }

  async textToVideo(): Promise<GenerationTask> { return this.task(); }
  async imageToVideo(): Promise<GenerationTask> { return this.task(); }
  async startEndFrameVideo(): Promise<GenerationTask> { return this.task(); }
  async extendVideo(): Promise<GenerationTask> { return this.task(); }
  async getTaskStatus(taskId: string): Promise<GenerationTask> {
    return { id: taskId, status: "succeeded", progress: 100, outputUrl: "/demo-result.mp4" };
  }
  async cancelTask(): Promise<void> {}
  async downloadResult(): Promise<Response> {
    return new Response("MotionDNA demo result", { headers: { "content-type": "video/mp4" } });
  }
}
