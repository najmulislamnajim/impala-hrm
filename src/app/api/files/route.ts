import { store } from "@/server/storage";
import { getViewer } from "@/server/session";

const SCOPES = ["document", "receipt", "cv", "general"];
export async function POST(req: Request) {
  const v = await getViewer();
  if (!v) return Response.json({ error: "Please sign in." }, { status: 401 });
  const form = await req.formData();
  const file = form.get("file");
  const scope = String(form.get("scope") ?? "general");
  if (!(file instanceof File) || !SCOPES.includes(scope)) return Response.json({ error: "Choose a file." }, { status: 400 });
  try {
    const r = await store(file, scope, v.id);
    return Response.json({ id: r.file.id, name: r.file.name, size: r.file.size, text: r.text });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Upload failed." }, { status: 400 });
  }
}
