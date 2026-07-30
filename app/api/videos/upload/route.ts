import { env } from "cloudflare:workers";

export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "请选择视频文件" }, { status: 400 });
  if (!["video/mp4", "video/quicktime", "video/webm"].includes(file.type)) {
    return Response.json({ error: "仅支持 MP4、MOV、WEBM" }, { status: 415 });
  }
  const id = crypto.randomUUID();
  const key = `uploads/${id}/${file.name}`;
  await env.VIDEOS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return Response.json({
    data: {
      id,
      fileKey: key,
      name: file.name,
      size: file.size,
      analysisStatus: "uploaded",
    },
  }, { status: 201 });
}
