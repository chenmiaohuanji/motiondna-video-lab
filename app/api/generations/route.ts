import { getDb } from "@/db";
import { generationTasks } from "@/db/schema";
import { MockVideoAdapter } from "@/lib/video-model-adapter";

export async function POST(request: Request) {
  const body = await request.json() as { projectId?: string; promptVersionId?: string; prompt?: string };
  if (!body.projectId) return Response.json({ error: "projectId 必填" }, { status: 400 });

  const adapter = new MockVideoAdapter();
  const task = await adapter.textToVideo({
    prompt: body.prompt ?? "MotionDNA demo generation",
    duration: 8,
    aspectRatio: "9:16",
    resolution: "1080p",
  });
  await getDb().insert(generationTasks).values({
    id: task.id,
    projectId: body.projectId,
    promptVersionId: body.promptVersionId,
    model: adapter.id,
    status: task.status,
    progress: task.progress,
  });
  return Response.json({ data: task, demoMode: true }, { status: 202 });
}
