"use client";

import { CheckCircle2, Loader2, Paperclip } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const FIELDS = [["name", "Your name", "text"], ["email", "Email", "email"], ["phone", "Phone", "tel"], ["location", "Where you live", "text"], ["experience", "Years of experience", "number"], ["expectedSalary", "Expected salary a month, in taka", "number"]] as const;

export function Apply({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const [file, setFile] = useState("");
  if (state === "done") return <div role="status" className="rounded-2xl bg-mint p-8 text-center text-mint-ink"><CheckCircle2 className="mx-auto mb-3 size-10" /><p className="text-lg font-bold">Your application is in</p><p className="text-sm">We read every one. You will hear from us by email.</p></div>;
  return (
    <form
      className="grid gap-4 rounded-2xl border bg-card p-6 shadow-card sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("busy");
        setError("");
        const body = new FormData(e.currentTarget);
        body.set("slug", slug);
        const r = await fetch("/api/apply", { method: "POST", body }).then(async (x) => (x.ok ? null : ((await x.json().catch(() => null))?.error ?? "Something went wrong. Please try again.")), () => "You seem to be offline. Please try again.");
        setError(r ?? "");
        setState(r ? "idle" : "done");
      }}
    >
      <h2 className="text-lg font-bold sm:col-span-2">Apply for this job</h2>
      {FIELDS.map(([name, text, type]) => <div key={name} className="flex flex-col gap-1.5"><Label htmlFor={name}>{text}</Label><Input id={name} name={name} type={type} min={type === "number" ? 0 : undefined} required className="h-10" /></div>)}
      <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="skills">Your skills, with commas between them</Label><Input id="skills" name="skills" className="h-10" /></div>
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-3 text-sm hover:border-ring sm:col-span-2"><Paperclip className="size-4 text-primary" />{file || "Add your CV (PDF, Word or text)"}<input type="file" name="cv" accept=".pdf,.docx,.txt" className="sr-only" onChange={(e) => setFile(e.target.files?.[0]?.name ?? "")} /></label>
      {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
      <p className="text-xs text-muted-foreground sm:col-span-2">We use what you send only to decide on this job.</p>
      <Button size="lg" className="sm:col-span-2" disabled={state === "busy"}>{state === "busy" && <Loader2 className="animate-spin" />}Send application</Button>
    </form>
  );
}
