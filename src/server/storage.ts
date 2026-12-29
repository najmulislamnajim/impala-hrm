import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, files } from "@/db";

const root = () => path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_DIR ?? ".local/storage");
/** Extension to type. The type comes from this list, never from the browser. */
export const TYPES: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", txt: "text/plain", csv: "text/csv", md: "text/markdown", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
export const MAX_BYTES = 15 * 1024 * 1024;

export async function store(file: File, scope: string, uploadedById: string | null, allowed = Object.keys(TYPES)) {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!allowed.includes(ext)) throw new Error(`Use one of these file types: ${allowed.join(", ")}.`);
  if (!file.size) throw new Error("This file is empty.");
  if (file.size > MAX_BYTES) throw new Error("The file is larger than 15 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const key = `${randomUUID()}.${ext}`;
  await mkdir(root(), { recursive: true });
  await writeFile(path.join(root(), key), bytes);
  const [row] = await db.insert(files).values({ name: path.basename(file.name).slice(0, 200), mime: TYPES[ext], size: bytes.length, path: key, scope, uploadedById }).returning();
  return { file: row, text: await readText(bytes, ext) };
}
export const load = (key: string) => readFile(path.join(/*turbopackIgnore: true*/ root(), path.basename(key)));

/** Text inside a file, for search and CV screening. Empty when the file has none, such as a scan. */
async function readText(bytes: Buffer, ext: string): Promise<string> {
  try {
    if (["txt", "csv", "md"].includes(ext)) return bytes.toString("utf8").replaceAll("\0", "").slice(0, 200_000);
    if (ext === "pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      return (await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true })).text.replaceAll("\0", "").slice(0, 200_000);
    }
    if (ext === "docx") return (await (await import("mammoth")).default.extractRawText({ buffer: bytes })).value.slice(0, 200_000);
  } catch {
    // A damaged or locked file is still kept. It just can't be searched.
  }
  return "";
}
