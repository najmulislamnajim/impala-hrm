import { eq } from "drizzle-orm";
import { candidates, db, documents, documentVersions, expenses, files } from "@/db";
import { canRead } from "@/server/modules/documents";
import { has, visibleIds } from "@/server/scope";
import { getViewer, type Viewer } from "@/server/session";
import { load } from "@/server/storage";

/** A file opens only through the record it belongs to, or for the person who uploaded it. */
async function mayOpen(v: Viewer, f: typeof files.$inferSelect) {
  if (f.uploadedById === v.id) return true;
  const docs = await db.select({ d: documents }).from(documentVersions).innerJoin(documents, eq(documentVersions.documentId, documents.id)).where(eq(documentVersions.fileId, f.id));
  if (docs.some(({ d }) => canRead(v, d))) return true;
  const claims = await db.select().from(expenses).where(eq(expenses.fileId, f.id));
  if (claims.length && (has(v, "expenses.approve") || has(v, "payroll.manage"))) {
    const ids = await visibleIds(v);
    if (claims.some((c) => !ids || ids.includes(c.employeeId))) return true;
  }
  if (!has(v, "hiring.manage")) return false;
  return (await db.select({ id: candidates.id }).from(candidates).where(eq(candidates.cvFileId, f.id))).length > 0;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await getViewer();
  if (!v) return new Response("Please sign in.", { status: 401 });
  const [f] = /^[0-9a-f-]{36}$/.test(id) ? await db.select().from(files).where(eq(files.id, id)) : [];
  if (!f || !(await mayOpen(v, f))) return new Response("File not found.", { status: 404 });
  const bytes = await load(f.path).catch(() => null);
  if (!bytes) return new Response("File not found.", { status: 404 });
  const inline = new URL(req.url).searchParams.has("view") && /^(image\/|application\/pdf)/.test(f.mime);
  return new Response(new Uint8Array(bytes), { headers: { "content-type": f.mime, "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`, "x-content-type-options": "nosniff", "cache-control": "private, no-store", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" } });
}
