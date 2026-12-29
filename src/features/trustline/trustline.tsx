"use client";

import { AlertOctagon, Download, EyeOff, FileLock2, KeyRound, Link2, Lock, LockOpen, Send, ShieldAlert, ShieldCheck, StickyNote, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Choice } from "@/components/kit/fields";
import { FormButton, Modal } from "@/components/kit/form";
import { Faces, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable, download } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { dayOf, fmtDateTime, fmtDay } from "@/lib/dates";
import { cn, plural } from "@/lib/format";
import { caseKeyForCommittee, makeCommitteeKeys, openCommitteeKey, openText, sealText } from "@/lib/trust-crypto";
import { OpenFile, PickFile, readFile } from "./file";
import { SEVERITY, STAGES } from "./shared";

function CaseView({ id, privateKey, committee, onClose }: { id: string; privateKey: CryptoKey; committee: string[]; onClose: () => void }) {
  const org = useOrg();
  const q = api.trustline.case.useQuery({ id }, { retry: false });
  const update = api.trustline.updateCase.useMutation({ meta: { quiet: true } });
  const reply = api.trustline.reply.useMutation({ meta: { quiet: true } });
  const logExport = api.trustline.logExport.useMutation({ meta: { quiet: true } });
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!q.data) return;
    let live = true;
    void (async () => {
      try {
        const k = await caseKeyForCommittee(privateKey, q.data.committeeKey);
        const open = Object.fromEntries(await Promise.all(q.data.messages.map(async (m) => [m.id, await openText(k, m.cipher).catch(() => "This message could not be opened.")] as const)));
        if (live) { setKey(k); setTexts(open); }
      } catch { if (live) toast.error("Your key can't open this case."); }
    })();
    return () => { live = false; };
  }, [q.data, privateKey]);
  const send = async (internal: boolean) => {
    if (!key) return;
    setBusy(true);
    try { await reply.mutateAsync({ id, internal, cipher: await sealText(key, text), fileCipher: file ? await sealText(key, await readFile(file)) : null }); setText(""); setFile(null); } catch (e) { if (!reply.isError && e instanceof Error) toast.error(e.message); }
    setBusy(false);
  };
  return (
    <Modal open wide onClose={onClose} title={q.data ? `Case ${q.data.ref}` : "Case"} about={q.data && `${q.data.category}, ${org.siteOf(q.data.siteId) || "place not given"}, received ${fmtDay(q.data.createdOn)}`}>
      <Load q={q}>
        {(c) => {
          const set = (p: Omit<Parameters<typeof update.mutate>[0], "id">) => update.mutate({ id, ...p });
          const exportCase = () => { logExport.mutate({ id }); download(`${c.ref}.txt`, [`Case ${c.ref}`, `${c.category}, ${org.siteOf(c.siteId)}`, `Stage: ${c.stage}. Severity: ${c.severity}. Received: ${c.createdOn}`, c.outcome && `Outcome: ${c.outcome}`, "", "MESSAGES", ...c.messages.map((m) => `[${m.sender === "reporter" ? fmtDay(dayOf(m.at)) : fmtDateTime(m.at)}] ${m.internal ? "Internal note" : m.sender === "reporter" ? "Reporter" : "Committee"}: ${texts[m.id] ?? ""}`), "", "HISTORY", ...c.events.map((e) => `${e.seq}. [${e.actor === "Reporter" ? fmtDay(dayOf(e.at)) : fmtDateTime(e.at)}] ${e.actor}: ${e.action}. ${e.detail} (${e.hash.slice(0, 16)})`)].join("\n"), "text/plain"); };
          return (
            <>
              <div className="flex flex-wrap items-center gap-2"><Chip tone="gray">{c.anonymous ? <><EyeOff className="size-3" />Anonymous</> : "Gave a name"}</Chip>{c.escalated && <Chip tone="pink"><AlertOctagon className="size-3" />Escalated</Chip>}<Chip tone={c.intact ? "mint" : "pink"}>{c.intact ? <><ShieldCheck className="size-3" />History is intact</> : "History was changed"}</Chip><Button size="sm" variant="ghost" className="ml-auto" disabled={!key} onClick={exportCase}><Download />Export</Button></div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5"><Label htmlFor="cs">Stage</Label><Choice id="cs" value={c.stage} options={STAGES.filter((s) => s.value !== "closed" || c.stage === "closed")} onChange={(stage) => set({ stage: stage as "new" })} /></div>
                <div className="flex flex-col gap-1.5"><Label htmlFor="cv">Severity</Label><Choice id="cv" value={c.severity} options={SEVERITY} onChange={(severity) => set({ severity: severity as "low" })} /></div>
                <div className="flex flex-col gap-1.5"><Label htmlFor="co">Owner</Label><Choice id="co" none="Nobody yet" value={c.ownerId ?? ""} options={committee.map((m) => ({ value: m, label: org.nameOf(m) }))} onChange={(o) => set({ ownerId: o || null })} /></div>
              </div>
              <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => set({ escalated: !c.escalated })}><AlertOctagon />{c.escalated ? "Remove escalation" : "Escalate"}</Button>{c.stage !== "closed" && <FormButton size="sm" variant="outline" title="Close this case" about="The reporter can read the outcome with their code." submit="Close case" columns={1} fields={[{ name: "outcome", label: "Outcome", type: "textarea", required: true }]} onSubmit={(v) => update.mutateAsync({ id, stage: "closed", outcome: v.outcome })}><Lock />Close case</FormButton>}</div>
              {c.outcome && <p className="rounded-xl bg-mint p-4 text-sm text-mint-ink"><span className="font-semibold">Outcome: </span>{c.outcome}</p>}
              <ul className="flex flex-col gap-3">{c.messages.map((m) => <li key={m.id} className={cn("max-w-[85%] rounded-2xl px-4 py-3 text-sm", m.internal ? "self-end border border-dashed bg-yellow text-yellow-ink" : m.sender === "reporter" ? "self-start bg-muted" : "self-end bg-lavender text-lavender-ink")}><p className="text-xs opacity-80">{m.internal ? `Note by ${org.nameOf(m.byId)}, hidden from the reporter` : m.sender === "reporter" ? "Reporter" : org.nameOf(m.byId)}, {m.sender === "reporter" ? fmtDay(dayOf(m.at)) : fmtDateTime(m.at)}</p><p className="mt-1 whitespace-pre-line">{texts[m.id] ?? "Opening"}</p>{m.fileCipher && key && <OpenFile cipher={m.fileCipher} caseKey={key} />}</li>)}</ul>
              {c.stage !== "closed" && <div className="flex flex-col gap-2"><Textarea aria-label="Message" rows={3} className="bg-card" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write to the reporter, or add a note for the committee" /><div className="flex flex-wrap items-center justify-between gap-2"><PickFile file={file} onChange={setFile} /><span className="flex gap-2"><Button variant="outline" disabled={busy || !key || !text.trim()} onClick={() => void send(true)}><StickyNote />Internal note</Button><Button disabled={busy || !key || !text.trim()} onClick={() => void send(false)}><Send />Reply to reporter</Button></span></div></div>}
              <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-semibold">History, {plural(c.events.length, "entry", "entries")}</summary><p className="mt-1 text-xs text-muted-foreground">Each line is chained to the one before, so nobody can change or remove one without a trace.</p><ol className="mt-3 flex flex-col gap-2 border-l pl-4">{c.events.map((e) => <li key={e.id}><p><span className="font-medium">{e.action}</span>{e.detail && `. ${e.detail}`}</p><p className="text-xs text-muted-foreground">{e.actor}, {e.actor === "Reporter" ? fmtDay(dayOf(e.at)) : fmtDateTime(e.at)} <span className="font-mono">{e.hash.slice(0, 10)}</span></p></li>)}</ol></details>
            </>
          );
        }}
      </Load>
    </Modal>
  );
}

function Unlock({ locked, onKey }: { locked: string; onKey: (k: CryptoKey) => void }) {
  const [pass, setPass] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "bad">("idle");
  return (
    <Panel className="mx-auto w-full max-w-md">
      <form className="flex flex-col items-center gap-4 text-center" onSubmit={(e) => { e.preventDefault(); setState("busy"); openCommitteeKey(locked, pass).then(onKey, () => setState("bad")); }}>
        <span className="grid size-14 place-items-center rounded-2xl bg-lavender text-lavender-ink"><FileLock2 className="size-7" /></span>
        <div><h2 className="font-bold">The case room is locked</h2><p className="mt-1 text-sm text-muted-foreground">The committee passphrase opens it in this browser. It is never sent to the server.</p></div>
        <Input type="password" aria-label="Committee passphrase" autoComplete="off" className="h-10" value={pass} onChange={(e) => setPass(e.target.value)} />
        {state === "bad" && <p role="alert" className="text-sm text-destructive">That passphrase is not right.</p>}
        <Button size="lg" className="w-full" disabled={!pass || state === "busy"}><LockOpen />{state === "busy" ? "Opening" : "Open the case room"}</Button>
      </form>
    </Panel>
  );
}

function CommitteeRoom() {
  const [me, org] = [useMe(), useOrg()];
  const [open, setOpen] = useParam("case");
  const [key, setKey] = useState<CryptoKey | null>(null);
  const keys = api.trustline.keys.useQuery();
  const cases = api.trustline.cases.useQuery();
  const saveKeys = api.trustline.saveKeys.useMutation();
  const saveCommittee = api.trustline.saveCommittee.useMutation();
  return (
    <Load q={keys}>
      {(k) => {
        if (!k.publicKey) return <Panel><Empty icon={KeyRound} title="Set up the committee key" body="The passphrase locks every case. Nobody, not even IT, can bring it back if it is lost." action={<FormButton title="Set up Trustline" columns={1} submit="Make the key" fields={[{ name: "committee", label: "Committee members", type: "people", required: true }, { name: "pass", label: "Passphrase, 12 characters or more", type: "password", required: true }, { name: "again", label: "Write it again", type: "password", required: true }]} initial={{ committee: [me.id] }} onSubmit={async (v) => { if (String(v.pass).length < 12) { toast.error("Use 12 characters or more."); throw new Error("short"); } if (v.pass !== v.again) { toast.error("The two passphrases are different."); throw new Error("different"); } return saveKeys.mutateAsync({ ...(await makeCommitteeKeys(v.pass)), committee: v.committee }); }}><KeyRound />Set up</FormButton>} /></Panel>;
        if (!k.member) return <Panel><Empty icon={Lock} title="You are not on the committee" body="Only committee members can open cases." /></Panel>;
        if (!key) return <Unlock locked={k.lockedPrivateKey} onKey={setKey} />;
        const rows = cases.data ?? [];
        return (
          <>
            <Stats><Stat icon={ShieldAlert} name="Open cases" value={rows.filter((c) => c.stage !== "closed").length} tone="lavender" /><Stat icon={ShieldAlert} name="High severity" value={rows.filter((c) => c.severity === "high" && c.stage !== "closed").length} tone="pink" /><Stat icon={Users} name="Without an owner" value={rows.filter((c) => !c.ownerId && c.stage !== "closed").length} tone="yellow" /><Stat icon={ShieldCheck} name="Closed" value={rows.filter((c) => c.stage === "closed").length} tone="mint" /></Stats>
            <Panel title="Cases" flush action={<span className="flex items-center gap-2"><Faces ids={k.committee} /><FormButton size="sm" variant="outline" title="Change the committee" about="New members also need the passphrase. Share it in person." columns={1} fields={[{ name: "committee", label: "Members", type: "people", required: true }]} initial={{ committee: k.committee }} onSubmit={(v) => saveCommittee.mutateAsync({ committee: v.committee })}><Users />Committee</FormButton><Button size="sm" variant="ghost" onClick={() => setKey(null)}><Lock />Lock</Button></span>}><DataTable rows={rows} onRow={(c) => setOpen(c.id)} empty="No cases" filters={[{ key: "s", name: "Any stage", options: STAGES, match: (c, v) => c.stage === v }]} columns={[{ key: "r", head: "Case", cell: (c) => <span className="font-mono font-medium">{c.ref}</span>, value: (c) => c.ref }, { key: "c", head: "About", cell: (c) => c.category, value: (c) => c.category }, { key: "p", head: "Place", cell: (c) => org.siteOf(c.siteId) || "Not given", value: (c) => org.siteOf(c.siteId) }, { key: "v", head: "Severity", cell: (c) => <span className="flex gap-1"><Status value={c.severity} />{c.escalated && <Chip tone="pink">Escalated</Chip>}</span>, value: (c) => c.severity }, { key: "o", head: "Owner", cell: (c) => org.nameOf(c.ownerId) || <span className="text-destructive">Nobody</span>, value: (c) => org.nameOf(c.ownerId) }, { key: "d", head: "Received", cell: (c) => fmtDay(c.createdOn), value: (c) => c.createdOn }, { key: "s", head: "Stage", cell: (c) => <Chip tone={c.stage === "closed" ? "mint" : c.stage === "new" ? "yellow" : "sky"}>{STAGES.find((s) => s.value === c.stage)?.label}</Chip>, value: (c) => c.stage }]} /></Panel>
            {open && <CaseView key={open} id={open} privateKey={key} committee={k.committee} onClose={() => setOpen("")} />}
          </>
        );
      }}
    </Load>
  );
}

export default function TrustlinePage() {
  const me = useMe();
  return (
    <Page title="Trustline" about="A safe way to report something that is wrong." actions={<><Button variant="outline" onClick={() => navigator.clipboard.writeText(`${window.location.origin}/speak-up`).then(() => toast.success("Link copied. Put it on a poster or a notice board."), () => toast.error("Could not copy the link"))}><Link2 />Copy the link</Button><Button asChild><Link href="/speak-up" target="_blank">Make a report</Link></Button></>}>
      {me.can("trustline.cases") ? <CommitteeRoom /> : (
        <div className="rounded-3xl bg-aurora p-8 md:p-12"><ShieldCheck className="size-10 text-primary" /><h2 className="mt-4 max-w-lg text-2xl font-bold text-balance">Your report opens for the committee and nobody else</h2><ul className="mt-5 grid max-w-2xl gap-3 sm:grid-cols-2">{["You can stay anonymous", "Your words are encrypted on your own device", "You get a code to read replies and answer", "IT, HR and managers can't open it"].map((x) => <li key={x} className="flex items-center gap-2 rounded-xl bg-card/80 px-4 py-3 text-sm font-medium"><Lock className="size-4 shrink-0 text-primary" />{x}</li>)}</ul><p className="mt-5 max-w-lg text-sm">The report page needs no sign-in. For the most privacy, open it on your own phone.</p></div>
      )}
    </Page>
  );
}
