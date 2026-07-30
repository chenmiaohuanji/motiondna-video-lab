import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { projects } from "@/db/schema";

export async function GET() {
  const rows = await getDb().select().from(projects).orderBy(desc(projects.updatedAt));
  return Response.json({ data: rows });
}

export async function POST(request: Request) {
  const body = await request.json() as { name?: string; category?: string };
  if (!body.name?.trim()) return Response.json({ error: "项目名称不能为空" }, { status: 400 });
  const project = {
    id: crypto.randomUUID(),
    name: body.name.trim(),
    category: body.category ?? "自定义",
    status: "draft",
  };
  await getDb().insert(projects).values(project);
  return Response.json({ data: project }, { status: 201 });
}
