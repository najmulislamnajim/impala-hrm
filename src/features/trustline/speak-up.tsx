"use client";

import { Check, Copy, KeyRound, LifeBuoy, Loader2, Lock, MessageCircle, Send, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Choice, toOptions } from "@/components/kit/fields";
import { Status } from "@/components/kit/page";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmtDay, dayOf } from "@/lib/dates";
import { cn } from "@/lib/format";
import { caseKeyForReporter, codeHash, openText, sealReport, sealText } from "@/lib/trust-crypto";
import { CATEGORIES, STAGES } from "./shared";
import { OpenFile, PickFile, readFile } from "./file";

type Thread = { code: string; hash: string; key: CryptoKey; ref: string; stage: string; outcome: string; messages: { id: string; sender: string; text: string; fileCipher: string | null; at: Date }[] };

function Report() {
  const setup = api.trustline.setup.useQuery();
  const send = api.trustline.report.useMutation({ meta: { quiet: true } });
  const [v, setV] = useState({ category: "", siteId: "", severity: "medium", anonymous: true, name: "", text: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ref: string; code: string } | null>(null);
  if (done) return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-full bg-mint text-mint-ink"><Check /></span><div><h2 className="text-lg font-bold">Your report was sent</h2><p className="text-sm text-muted-foreground">Case {done.ref}</p></div></div>
      <div className="rounded-2xl bg-yellow p-5 text-yellow-ink"><p className="text-sm font-semibold">Save this code now. It is shown only once.</p><p className="my-3 font-mono text-xl font-bold tracking-wider break-all">{done.code}</p><Button size="sm" onClick={() => navigator.clipboard.writeText(done.code).then(() => toast.success("Code copied"), () => toast.error("Could not copy. Write it down."))}><Copy />Copy the code</Button></div>
      <p className="text-sm">With this code you can read replies and answer questions, and nobody learns who you are. We can&apos;t bring back a lost code.</p>
    </div>
  );
  const submit = async () => {
    if (!setup.data?.publicKey) return;
    setBusy(true);
    try {
      const body = v.anonymous || !v.name.trim() ? v.text : `From: ${v.name.trim()}\n\n${v.text}`;
      const { code, ...sealed } = await sealReport(setup.data.publicKey, body, file ? await readFile(file) : undefined);
      const r = await send.mutateAsync({ ...sealed, category: v.category, siteId: v.siteId || null, severity: v.severity as "medium", anonymous: v.anonymous });
      setDone({ ref: r.ref, code });
    } catch (e) { if (!send.isError && e instanceof Error) toast.error(e.message); }
    setBusy(false);
  };
  if (setup.data && !setup.data.ready) return <p className="rounded-xl bg-yellow p-4 text-sm text-yellow-ink">Trustline is not set up yet. Please try again later.</p>;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Your name">{[[true, "Stay anonymous", "Nobody learns who you are"], [false, "Give my name", "Only the committee sees it"]].map(([a, t, s]) => <button key={String(t)} type="button" role="radio" aria-checked={v.anonymous === a} onClick={() => setV({ ...v, anonymous: a as boolean })} className={cn("rounded-2xl border p-4 text-left transition", v.anonymous === a ? "border-primary bg-lavender text-lavender-ink" : "hover:border-ring")}><span className="block text-sm font-semibold">{t}</span><span className="text-xs">{s}</span></button>)}</div>
      {!v.anonymous && <div className="flex flex-col gap-1.5"><Label htmlFor="n">Your name</Label><Input id="n" className="h-10" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5"><Label htmlFor="c">What is it about</Label><Choice id="c" value={v.category} options={toOptions(CATEGORIES)} onChange={(category) => setV({ ...v, category })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="s">Where</Label><Choice id="s" none="I would rather not say" value={v.siteId} options={(setup.data?.sites ?? []).map((x) => ({ value: x.id, label: x.name }))} onChange={(siteId) => setV({ ...v, siteId })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="u">How serious</Label><Choice id="u" value={v.severity} options={[{ value: "low", label: "Not urgent" }, { value: "medium", label: "Serious" }, { value: "high", label: "Someone is in danger" }]} onChange={(severity) => setV({ ...v, severity })} /></div>
      </div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="t">What happened</Label><Textarea id="t" rows={7} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} placeholder="Say what you saw, when, and who was there. Leave out details that could show who you are." /></div>
      <PickFile file={file} onChange={setFile} />
      {file && v.anonymous && <p className="text-xs text-muted-foreground">Photos and documents can hold hidden details, such as a name or a place. Check the file before you send it.</p>}
      <Button size="lg" disabled={busy || !setup.data || !v.category || v.text.trim().length < 10}>{busy ? <Loader2 className="animate-spin" /> : <Lock />}{busy ? "Encrypting" : "Encrypt and send"}</Button>
      <p className="flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-success" />Your words are encrypted on this device. Only the committee can open them. IT, HR and managers can&apos;t.</p>
    </form>
  );
}

function Follow() {
  const utils = api.useUtils();
  const reply = api.trustline.followReply.useMutation({ meta: { quiet: true } });
  const [code, setCode] = useState("");
  const [t, setT] = useState<Thread | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async (c: string) => {
    const hash = await codeHash(c);
    const r = await utils.trustline.follow.fetch({ codeHash: hash }, { staleTime: 0 });
    const key = await caseKeyForReporter(r.reporterKey, c);
    setT({ code: c, hash, key, ref: r.ref, stage: r.stage, outcome: r.outcome, messages: await Promise.all(r.messages.map(async (m) => ({ ...m, text: await openText(key, m.cipher) }))) });
  };
  const open = async () => { setBusy(true); setError(""); try { await load(code); } catch { setError("We can't find a case for this code. Check each letter."); } setBusy(false); };
  const send = async () => {
    if (!t) return;
    setBusy(true);
    try { await reply.mutateAsync({ codeHash: t.hash, cipher: await sealText(t.key, text), fileCipher: file ? await sealText(t.key, await readFile(file)) : null }); setText(""); setFile(null); await load(t.code); } catch (e) { if (e instanceof Error) setError(e.message); }
    setBusy(false);
  };
  if (!t) return <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void open(); }}><div className="flex flex-col gap-1.5"><Label htmlFor="code">Your code</Label><Input id="code" className="h-11 font-mono tracking-wider uppercase" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE-FGHJK-MNPQR-STUVW" /></div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button size="lg" disabled={busy || code.replace(/[^a-z0-9]/gi, "").length < 20}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Open my case</Button></form>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between"><h2 className="font-bold">Case {t.ref}</h2><Status value={t.stage === "closed" ? "closed" : "in_progress"} name={STAGES.find((s) => s.value === t.stage)?.label} /></div>
      {t.outcome && <p className="rounded-xl bg-mint p-4 text-sm text-mint-ink"><span className="font-semibold">Outcome: </span>{t.outcome}</p>}
      <ul className="flex flex-col gap-3">{t.messages.map((m) => <li key={m.id} className={cn("max-w-[85%] rounded-2xl px-4 py-3 text-sm", m.sender === "reporter" ? "self-end bg-lavender text-lavender-ink" : "self-start bg-muted")}><p className="text-xs opacity-80">{m.sender === "reporter" ? "You" : "Committee"}, {fmtDay(dayOf(m.at))}</p><p className="mt-1 whitespace-pre-line">{m.text}</p>{m.fileCipher && <OpenFile cipher={m.fileCipher} caseKey={t.key} />}</li>)}</ul>
      {t.stage !== "closed" && <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}><Textarea aria-label="Your message" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write to the committee" /><div className="flex items-center justify-between gap-2"><PickFile file={file} onChange={setFile} /><Button disabled={busy || !text.trim()}><Send />Send</Button></div></form>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button variant="ghost" className="self-start" onClick={() => { setT(null); setCode(""); }}>Close this case on this device</Button>
    </div>
  );
}

export function SpeakUp() {
  const [tab, setTab] = useState<"report" | "follow">("report");
  return (
    <div className="min-h-dvh bg-app px-5 py-8">
      <div className="mx-auto max-w-2xl">
        <Logo />
        <h1 className="mt-8 text-3xl font-bold tracking-tight">Trustline</h1>
        <p className="mt-2 text-muted-foreground">Tell us about something that is wrong at work. You don&apos;t need to sign in.</p>
        <div className="my-6 flex gap-2"><Button variant={tab === "report" ? "default" : "outline"} onClick={() => setTab("report")}><MessageCircle />Make a report</Button><Button variant={tab === "follow" ? "default" : "outline"} onClick={() => setTab("follow")}><KeyRound />Follow my case</Button></div>
        <div className="rounded-3xl border bg-card p-6 shadow-card">{tab === "report" ? <Report /> : <Follow />}</div>
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><LifeBuoy className="size-4 shrink-0" />If someone is in danger now, call 999 first.</p>
      </div>
    </div>
  );
}
