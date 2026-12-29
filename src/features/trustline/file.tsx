"use client";

import { FileLock2, Paperclip } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { openText } from "@/lib/trust-crypto";

/** Files are turned into text and encrypted in the browser together with the message. */
export type SealedFile = { name: string; type: string; data: string };
const MAX = 5_000_000;
export async function readFile(f: File): Promise<string> {
  if (f.size > MAX) throw new Error("Choose a file under 5 MB.");
  const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("This file could not be read.")); r.readAsDataURL(f); });
  return JSON.stringify({ name: f.name, type: f.type, data } satisfies SealedFile);
}
export function PickFile({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  return <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-1.5 text-sm hover:border-ring"><Paperclip className="size-4" />{file?.name ?? "Add a file or photo"}<input type="file" className="sr-only" onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > MAX) return void toast.error("Choose a file under 5 MB."); onChange(f); }} /></label>;
}
export function OpenFile({ cipher, caseKey }: { cipher: string; caseKey: CryptoKey }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const f = JSON.parse(await openText(caseKey, cipher)) as SealedFile;
      // Always saved as a plain download, so a hostile file can never run inside this site.
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: "application/octet-stream" }));
      Object.assign(document.createElement("a"), { href: url, download: f.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("This file could not be opened."); }
    setBusy(false);
  };
  return <Button size="sm" variant="outline" className="mt-2" disabled={busy} onClick={open}><FileLock2 />Open the attached file</Button>;
}
