"use client";

import { CheckCircle2, Clock, FilePlus2, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Choice, DatePick, PeoplePick } from "@/components/kit/fields";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Load, Page, PageTabs, Panel, Prose, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { fmtDay, today } from "@/lib/dates";
import { hours, plural } from "@/lib/format";

type Template = Out["esign"]["templates"][number];
export const MERGE = ["name", "employee_id", "title", "department", "company", "company_address", "site", "manager", "email", "joining_date", "probation_end", "salary", "basic", "today"];
type Draft = { id?: string; templateId: string; aboutId: string; title: string; subject: string; message: string; body: string; dueOn: string; recipients: { employeeId: string | null; name: string; email: string }[] };
const NEW: Draft = { templateId: "", aboutId: "", title: "", subject: "", message: "Please read the document and sign it.", body: "", dueOn: "", recipients: [] };

/** Builds a document for signature. The draft saves itself while you type. */
function Composer({ start, templates, onClose }: { start: Draft; templates: Template[]; onClose: () => void }) {
  const [org, me, utils] = [useOrg(), useMe(), api.useUtils()];
  const [d, setD] = useState(start);
  const [saved, setSaved] = useState("");
  const [guest, setGuest] = useState({ name: "", email: "" });
  const rowId = useRef(start.id);
  const quiet = { meta: { quiet: true } };
  const save = api.esign.saveDraft.useMutation(quiet);
  const send = api.esign.send.useMutation({ onSuccess: onClose });
  const set = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setSaved("Saving"); };
  const ready = d.title.trim().length > 1 && d.body.trim().length > 0;
  const input = { ...d, templateId: d.templateId || null, aboutId: d.aboutId || null, dueOn: d.dueOn || null };
  const store = async () => { const r = await save.mutateAsync({ ...input, id: rowId.current }); rowId.current = r.id; setSaved("Draft saved"); return r.id; };
  const latest = useRef(store);
  useEffect(() => { latest.current = store; });
  useEffect(() => {
    if (!saved || saved !== "Saving" || !ready) return;
    const t = setTimeout(() => { latest.current().catch(() => setSaved("Not saved")); }, 1200);
    return () => clearTimeout(t);
  }, [d, saved, ready]);
  const load = async (templateId: string, aboutId: string) => {
    const t = templates.find((x) => x.id === templateId);
    if (!t) return;
    if (!aboutId) return set({ templateId, aboutId, title: d.title || t.name, body: t.body });
    const p = await utils.esign.preview.fetch({ templateId, aboutId });
    const who = org.person(aboutId);
    set({ templateId, aboutId, title: p.title, subject: `Please sign: ${t.name}`, body: p.body, recipients: d.recipients.length || !who ? d.recipients : [{ employeeId: who.id, name: who.name, email: who.email }] });
  };
  const blanks = [...new Set(d.body.match(/\{\{\s*\w+\s*\}\}/g) ?? [])];
  return (
    <Modal open onClose={onClose} title="Send a document to sign" wide>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-t">Template</Label><Choice id="c-t" value={d.templateId} onChange={(v) => { load(v, d.aboutId).catch(() => undefined); }} options={templates.map((t) => ({ value: t.id, label: t.name }))} placeholder="Start from a template" /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-a">About</Label><PeoplePick id="c-a" placeholder="Fill in this person's details" value={d.aboutId ? [d.aboutId] : []} onChange={(v) => { if (d.templateId) load(d.templateId, v[0] ?? "").catch(() => undefined); else set({ aboutId: v[0] ?? "" }); }} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-n">Title</Label><Input id="c-n" className="h-9 bg-card" value={d.title} onChange={(e) => set({ title: e.target.value })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-d">Sign before</Label><DatePick id="c-d" min={today()} value={d.dueOn} onChange={(dueOn) => set({ dueOn })} placeholder="In 7 days" clear /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-s">Email subject</Label><Input id="c-s" className="h-9 bg-card" value={d.subject} onChange={(e) => set({ subject: e.target.value })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="c-m">Message</Label><Input id="c-m" className="h-9 bg-card" value={d.message} onChange={(e) => set({ message: e.target.value })} /></div>
      </div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="c-b">Document</Label><Textarea id="c-b" rows={12} className="bg-card font-mono text-[0.8rem]" value={d.body} onChange={(e) => set({ body: e.target.value })} />{blanks.length > 0 && <p className="text-xs text-warning">Still empty: {blanks.join(", ")}</p>}</div>
      <div>
        <Label className="mb-1.5">Who signs, in this order</Label>
        <ol className="mb-2 flex flex-col gap-1.5">{d.recipients.map((r, i) => <li key={i} className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm"><Chip tone="lavender">{i + 1}</Chip><span className="min-w-0 flex-1 truncate">{r.name}{!r.employeeId && <span className="text-muted-foreground">, {r.email} (outside the company)</span>}</span><Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.name}`} onClick={() => set({ recipients: d.recipients.filter((_, n) => n !== i) })}><X /></Button></li>)}</ol>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <PeoplePick label="Add an employee" placeholder="Add an employee" value={[]} only={(p) => !d.recipients.some((r) => r.employeeId === p.id)} onChange={(v) => { const p = org.person(v[0]); if (p) set({ recipients: [...d.recipients, { employeeId: p.id, name: p.name, email: p.email }] }); }} />
          <Input aria-label="Outside person's name" placeholder="Or an outside name" className="h-9 bg-card" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
          <Input aria-label="Outside person's email" type="email" placeholder="Their email" className="h-9 bg-card" value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} />
          <Button variant="outline" disabled={guest.name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(guest.email)} onClick={() => { set({ recipients: [...d.recipients, { employeeId: null, ...guest }] }); setGuest({ name: "", email: "" }); }}><Plus />Add</Button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground" aria-live="polite">{saved}</span><Button disabled={!ready || !d.recipients.length || blanks.length > 0 || send.isPending || save.isPending} onClick={async () => { try { send.mutate({ id: await store() }); } catch { setSaved("Not saved"); } }}><Send />Send to sign</Button></div>
      <p className="sr-only">Signed in as {me.name}</p>
    </Modal>
  );
}

const TEMPLATE: Field[] = [{ name: "name", label: "Name", required: true }, { name: "category", label: "Group" }, { name: "body", label: "Text", type: "textarea", rows: 14, required: true, hint: `Fields you can use: ${MERGE.map((m) => `{{${m}}}`).join(" ")}` }];
export default function EsignPage() {
  const [me, org, router] = [useMe(), useOrg(), useRouter()];
  const canSend = me.can("esign.send");
  const [editing, setEditing] = useParam("draft");
  const q = api.esign.list.useQuery();
  const templates = api.esign.templates.useQuery();
  const draft = api.esign.get.useQuery({ id: editing }, { enabled: editing.length > 3 });
  const saveTemplate = api.esign.saveTemplate.useMutation();
  const dropTemplate = api.esign.deleteTemplate.useMutation();
  const cancel = api.esign.cancel.useMutation();
  const [view, setView] = useState<Template | null>(null);
  const send = (id?: string) => (v: Values) => saveTemplate.mutateAsync({ id, name: v.name, category: v.category || "General", body: v.body });
  const start: Draft | null = editing === "new" ? NEW : draft.data ? { ...NEW, ...draft.data, templateId: draft.data.templateId ?? "", aboutId: draft.data.aboutId ?? "", dueOn: draft.data.dueOn ?? "", recipients: draft.data.recipients.map((r) => ({ employeeId: r.employeeId, name: r.name, email: r.email })) } : null;
  return (
    <Page title="eSignatures" about="Offer letters, contracts and policies, signed online with a full record." actions={canSend && <Button onClick={() => setEditing("new")}><FilePlus2 />New document</Button>}>
      <Load q={q}>
        {({ rows, stats }) => (
          <>
            <Stats>
              <Stat icon={Send} name="Sent" value={stats.sent} tone="lavender" />
              <Stat icon={CheckCircle2} name="Finished" value={stats.completed} sub={`${stats.rate}% of sent documents`} tone="mint" />
              <Stat icon={Clock} name="Waiting" value={stats.waiting} sub={stats.declined ? `${stats.declined} declined` : undefined} tone="yellow" />
              <Stat icon={Clock} name="Average time to sign" value={stats.completed ? hours(stats.hours * 60) : "None yet"} tone="sky" />
            </Stats>
            <PageTabs tabs={[
              { key: "docs", name: "Documents", body: (
                <Panel flush title={plural(rows.length, "document")}>
                  <DataTable rows={rows} file="signatures" onRow={(r) => (r.status === "draft" ? setEditing(r.id) : router.push(`/esign/${r.id}`))} search={(r) => `${r.title} ${r.recipients.map((x) => x.name).join(" ")}`} filters={[{ key: "s", name: "Any status", options: ["draft", "sent", "completed", "declined", "cancelled"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), match: (r, v) => r.status === v }]} columns={[
                    { key: "title", head: "Document", cell: (r) => <span className="font-medium">{r.title}</span>, value: (r) => r.title },
                    { key: "who", head: "Signers", cell: (r) => <span className="flex flex-wrap gap-1">{r.recipients.map((x) => <Chip key={x.id} tone={x.status === "signed" ? "mint" : x.status === "declined" ? "pink" : "gray"}>{x.name}</Chip>)}</span>, value: (r) => r.recipients.map((x) => `${x.name} (${x.status})`).join("; ") },
                    { key: "by", head: "Sent by", cell: (r) => org.nameOf(r.createdById) || "Automation", value: (r) => org.nameOf(r.createdById) },
                    { key: "due", head: "Due", cell: (r) => <span className={r.status === "sent" && r.dueOn && r.dueOn < today() ? "font-semibold text-destructive" : ""}>{fmtDay(r.dueOn)}</span>, value: (r) => r.dueOn },
                    { key: "status", head: "Status", cell: (r) => <Status value={r.status} />, value: (r) => r.status },
                    { key: "act", head: "", right: true, cell: (r) => r.status === "draft" && r.createdById === me.id && <Confirm title="Discard this draft?" body={r.title} yes="Discard" size="icon-sm" onYes={() => cancel.mutate({ id: r.id })}><Trash2 /><span className="sr-only">Discard</span></Confirm> },
                  ]} />
                </Panel>
              ) },
              { key: "templates", name: "Templates", show: canSend, body: (
                <Panel title="Letter templates" action={<FormButton size="sm" wide title="New template" fields={TEMPLATE} initial={{ category: "General" }} onSubmit={send()}><Plus />New template</FormButton>}>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {templates.data?.map((t) => <div key={t.id} className="flex flex-col rounded-xl border p-4"><div className="flex items-start justify-between gap-2"><button type="button" className="text-left text-sm font-semibold hover:underline" onClick={() => setView(t)}>{t.name}</button><Chip tone="lavender">{t.category}</Chip></div><p className="mt-2 line-clamp-3 flex-1 text-xs text-muted-foreground">{t.body}</p><div className="mt-3 flex gap-1"><FormButton size="sm" variant="outline" wide title={t.name} fields={TEMPLATE} initial={t} onSubmit={send(t.id)}><Pencil />Edit</FormButton>{!t.builtin && me.can("documents.manage") && <Confirm title="Delete this template?" body={t.name} onYes={() => dropTemplate.mutate({ id: t.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm>}</div></div>)}
                  </div>
                </Panel>
              ) },
            ]} />
          </>
        )}
      </Load>
      {view && <Modal open wide onClose={() => setView(null)} title={view.name}><Prose text={view.body} /></Modal>}
      {start && templates.data && <Composer key={start.id ?? "new"} start={start} templates={templates.data} onClose={() => setEditing("")} />}
    </Page>
  );
}
