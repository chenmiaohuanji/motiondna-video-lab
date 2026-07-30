import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { projects } from "@/db/schema";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
  const { id } = await context.params;
  const [project] = await getDb().select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!project) return Response.json({ error: "项目不存在" }, { status: 404 });
  return Response.json({ data: project });
}

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const body = await request.json() as { name?: string; category?: string; status?: string };
  const values = { ...body, updatedAt: new Date().toISOString() };
  await getDb().update(projects).set(values).where(eq(projects.id, id));
  return Response.json({ data: { id, ...values } });
}

export async function DELETE(_: Request, context: Context) {
  const { id } = await context.params;
  await getDb().delete(projects).where(eq(projects.id, id));
  return new Response(null, { status: 204 });
}
