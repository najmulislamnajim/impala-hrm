"use client";

import { Archive, BellRing, Check, ExternalLink, FileText, Folder, History, Link2, Pencil, Pin, Plus, Search, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { FormButton, FormModal, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Prose, Status } from "@/components/kit/page";
import { tone } from "@/components/kit/tone";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Out } from "@/lib/api";
import { ago, fmtDateTime, fmtDay } from "@/lib/dates";
import { cn, plural } from "@/lib/format";

type Library = Out["documents"]["list"];
type Doc = Library["documents"][number];
type Policy = Out["policies"]["list"][number];
const ACCESS = [{ value: "all", label: "Everyone" }, { value: "managers", label: "Managers" }, { value: "hr", label: "HR only" }, { value: "departments", label: "Chosen departments" }, { value: "people", label: "Chosen people" }];
const kb = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const docFields = (org: ReturnType<typeof useOrg>, folders: Library["folders"], isNew: boolean): Field[] => [
  ...(isNew ? [{ name: "file", label: "File", type: "file" as const, scope: "document", required: true, wide: true }] : []),
  { name: "title", label: "Title", required: !isNew, hint: isNew ? "Leave empty to use the file name" : undefined }, { name: "folderId", label: "Folder", type: "select", required: !isNew, none: isNew ? "Choose for me" : undefined, options: folders.map((f) => ({ value: f.id, label: f.name })) },
  { name: "access", label: "Who can open it", type: "select", required: true, options: ACCESS }, ...(isNew ? [{ name: "employeeId", label: "Belongs to one person", type: "person" as const, hint: "Only they and HR can open it" }] : []),
  { name: "departmentIds", label: "Departments", type: "multi", options: org.deptOptions, show: (v) => v.access === "departments" }, { name: "peopleIds", label: "People", type: "people", show: (v) => v.access === "people" },
  { name: "tags", label: "Tags", type: "tags", hint: isNew ? "More tags are added from the file's text" : undefined }, { name: "description", label: "Description", type: "textarea", rows: 2 },
];
const accessIds = (v: Values) => (v.access === "departments" ? v.departmentIds : v.access === "people" ? v.peopleIds : []);

function DocView({ doc, library, onClose }: { doc: Doc; library: Library; onClose: () => void }) {
  const [me, org] = [useMe(), useOrg()];
  const versions = api.documents.versions.useQuery({ id: doc.id });
  const addVersion = api.documents.addVersion.useMutation();
  const update = api.documents.update.useMutation();
  const archive = api.documents.archive.useMutation({ onSuccess: onClose });
  const manage = me.can("documents.manage");
  const viewable = doc.file && /pdf|image|text/.test(doc.file.mime);
  return (
    <Modal open onClose={onClose} title={doc.title} about={doc.description || undefined} wide>
      <div className="flex flex-wrap gap-1.5"><Chip tone="lavender">{library.folders.find((f) => f.id === doc.folderId)?.name}</Chip><Chip>{ACCESS.find((a) => a.value === doc.access)?.label}</Chip>{doc.tags.map((t) => <Chip key={t} tone="sky">{t}</Chip>)}</div>
      {viewable && <iframe title={doc.title} src={`/api/files/${doc.file!.id}?view`} className="h-96 w-full rounded-xl border bg-muted" />}
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><History className="size-4" />Versions</h3>
        <Load q={versions} rows={2}>{(v) => <ul className="divide-y rounded-xl border text-sm">{v.map((x) => <li key={x.id} className="flex items-center gap-3 px-3 py-2"><Chip tone={x.version === doc.version ? "mint" : "gray"}>v{x.version}</Chip><span className="min-w-0 flex-1"><span className="block truncate">{x.note || x.name}</span><span className="text-xs text-muted-foreground">{org.nameOf(x.byId)}, {fmtDateTime(x.createdAt)}, {kb(x.size)}</span></span><Button size="sm" variant="ghost" asChild><a href={`/api/files/${x.fileId}`}>Download</a></Button></li>)}</ul>}</Load>
      </div>
      {manage && (
        <div className="flex flex-wrap justify-end gap-2">
          <Confirm title="Archive this document?" body="People can no longer open it. HR can bring it back from the database." yes="Archive" size="default" onYes={() => archive.mutate({ id: doc.id })}><Archive />Archive</Confirm>
          <FormButton variant="outline" title="Edit details" fields={docFields(org, library.folders, false)} initial={{ ...doc, departmentIds: doc.access === "departments" ? doc.accessIds : [], peopleIds: doc.access === "people" ? doc.accessIds : [] }} onSubmit={(v) => update.mutateAsync({ id: doc.id, title: v.title, folderId: v.folderId, tags: v.tags, description: v.description, access: v.access, accessIds: accessIds(v) })}><Pencil />Edit</FormButton>
          <FormButton title="Upload a new version" about="Older versions stay available." columns={1} submit="Upload" fields={[{ name: "file", label: "File", type: "file", scope: "document", required: true }, { name: "note", label: "What changed" }]} onSubmit={(v) => addVersion.mutateAsync({ id: doc.id, fileId: v.file.id, note: v.note, text: v.file.text })}><Upload />New version</FormButton>
        </div>
      )}
    </Modal>
  );
}

function Files({ library, manage }: { library: Library; manage: boolean }) {
  const org = useOrg();
  const [folder, setFolder] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useParam("doc");
  const saveFolder = api.documents.saveFolder.useMutation();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = library.documents.filter((d) => (!folder || d.folderId === folder) && words.every((w) => `${d.title} ${d.description} ${d.tags.join(" ")} ${d.text}`.toLowerCase().includes(w)));
  const doc = library.documents.find((d) => d.id === open);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_1fr]">
      <Panel title="Folders" action={manage && <FormButton size="icon-sm" variant="ghost" title="New folder" columns={1} fields={[{ name: "name", label: "Name", required: true }, { name: "color", label: "Colour", type: "color" }]} onSubmit={(v) => saveFolder.mutateAsync({ name: v.name, color: v.color })}><Plus /><span className="sr-only">New folder</span></FormButton>}>
        <ul className="-mx-2 flex flex-col gap-0.5">
          {[{ id: "", name: "All documents", color: "gray", count: library.documents.length }, ...library.folders].map((f) => <li key={f.id}><button type="button" aria-pressed={folder === f.id} onClick={() => setFolder(f.id)} className={cn("flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm hover:bg-secondary", folder === f.id && "bg-lavender font-semibold")}><span className={cn("grid size-7 place-items-center rounded-lg", tone(f.color))}><Folder className="size-3.5" /></span><span className="min-w-0 flex-1 truncate text-left">{f.name}</span><span className="text-xs text-muted-foreground">{f.count}</span></button></li>)}
        </ul>
      </Panel>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="relative"><Search className="absolute top-3 left-3 size-4 text-muted-foreground" /><Input type="search" aria-label="Search documents" placeholder="Search titles, tags and the text inside files" className="h-10 bg-card pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {!found.length ? <Panel><Empty icon={FileText} title={library.documents.length ? "No document matches" : "No documents yet"} /></Panel> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {found.map((d) => (
              <button key={d.id} type="button" onClick={() => setOpen(d.id)} className="flex flex-col rounded-2xl border bg-card p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-ring">
                <div className="flex w-full items-start justify-between"><span className="grid size-10 place-items-center rounded-xl bg-lavender text-lavender-ink"><FileText className="size-5" /></span><Chip>v{d.version}</Chip></div>
                <p className="mt-3 line-clamp-2 text-sm font-semibold">{d.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{d.employeeId ? `${org.nameOf(d.employeeId)}, ` : ""}{ago(d.updatedAt)}{d.file && `, ${kb(d.file.size)}`}</p>
                <div className="mt-3 flex flex-wrap gap-1">{d.tags.slice(0, 3).map((t) => <Chip key={t} tone="sky">{t}</Chip>)}</div>
              </button>
            ))}
          </div>
        )}
      </div>
      {doc && <DocView doc={doc} library={library} onClose={() => setOpen("")} />}
    </div>
  );
}

const POLICY: Field[] = [{ name: "title", label: "Title", required: true }, { name: "category", label: "Category", required: true }, { name: "body", label: "Text", type: "textarea", required: true, rows: 14, hint: "Start a line with ## for a heading, or - for a list" }, { name: "reviewOn", label: "Review on", type: "date" }, { name: "requiresAck", label: "Everyone must accept it", type: "switch" }];
function Policies({ manage }: { manage: boolean }) {
  const q = api.policies.list.useQuery();
  const [open, setOpen] = useParam("policy");
  const save = api.policies.save.useMutation();
  const setStatus = api.policies.setStatus.useMutation();
  const ack = api.policies.ack.useMutation();
  const remind = api.policies.remind.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, title: v.title, category: v.category, body: v.body, requiresAck: v.requiresAck, reviewOn: v.reviewOn || null });
  const buttons = (p: Policy) => (
    <>
      {p.status === "published" && p.requiresAck && !p.acked && <Button size="sm" disabled={ack.isPending} onClick={() => ack.mutate({ id: p.id })}><Check />I read and accept</Button>}
      {manage && p.status === "draft" && <Button size="sm" variant="outline" onClick={() => setStatus.mutate({ id: p.id, status: "review" })}>Send to review</Button>}
      {manage && p.status !== "published" && <Button size="sm" variant="secondary" onClick={() => setStatus.mutate({ id: p.id, status: "published" })}>Publish</Button>}
      {manage && p.status === "published" && p.requiresAck && p.missing.length > 0 && <Button size="sm" variant="outline" disabled={remind.isPending} onClick={() => remind.mutate({ id: p.id, employeeIds: p.missing })}><BellRing />Remind {p.missing.length}</Button>}
      {manage && <FormButton size="sm" variant="ghost" wide title="Edit policy" about={p.status === "published" ? "Changing the text starts a new version that everyone accepts again." : undefined} fields={POLICY} initial={p} onSubmit={send(p.id)}><Pencil />Edit</FormButton>}
    </>
  );
  return (
    <>
      {manage && <div className="flex justify-end"><FormButton size="sm" wide title="New policy" fields={POLICY} initial={{ category: "General", requiresAck: true }} submit="Save draft" onSubmit={send()}><Plus />New policy</FormButton></div>}
      <Load q={q}>
        {(rows) => {
          const p = rows.find((x) => x.id === open);
          return (
            <>
              {!rows.length && <Panel><Empty title="No policies yet" /></Panel>}
              <div className="grid gap-4 md:grid-cols-2">
                {rows.map((r) => (
                  <Panel key={r.id}>
                    <div className="flex items-start justify-between gap-2"><button type="button" className="text-left font-semibold hover:underline" onClick={() => setOpen(r.id)}>{r.title}</button><Status value={r.status} /></div>
                    <p className="mt-1 text-xs text-muted-foreground">{r.category}, version {r.version}{r.reviewOn && `, review on ${fmtDay(r.reviewOn)}`}</p>
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{r.body.replace(/^## .*$/gm, "").trim()}</p>
                    {r.ackPct !== null && r.requiresAck && r.status === "published" && <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>Accepted</span><span className="font-semibold">{r.ackPct}%</span></div><Meter value={r.ackPct} /></div>}
                    {r.acked && <p className="mt-3 flex items-center gap-1 text-xs font-medium text-success"><Check className="size-3.5" />You accepted this version</p>}
                    <div className="mt-3 flex flex-wrap gap-2">{buttons(r)}</div>
                  </Panel>
                ))}
              </div>
              {p && <Modal open wide onClose={() => setOpen("")} title={p.title} about={`Version ${p.version}${p.publishedAt ? `, published ${ago(p.publishedAt)}` : ""}`}><Prose text={p.body} />{manage && p.missing.length > 0 && p.status === "published" && p.requiresAck && <div><h3 className="mb-2 text-sm font-semibold">{plural(p.missing.length, "person has", "people have")} not accepted yet</h3><div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">{p.missing.map((x) => <Person key={x} id={x} size="sm" />)}</div></div>}{manage && <PolicyHistory id={p.id} />}<div className="flex flex-wrap justify-end gap-2">{buttons(p)}</div></Modal>}
            </>
          );
        }}
      </Load>
    </>
  );
}
function PolicyHistory({ id }: { id: string }) {
  const org = useOrg();
  const q = api.policies.history.useQuery({ id });
  if (!q.data?.length) return null;
  return <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-semibold">Version history</summary>{q.data.map((v) => <details key={v.id} className="mt-2 border-t pt-2"><summary className="cursor-pointer">Version {v.version}, {fmtDateTime(v.createdAt)}, {org.nameOf(v.byId)}</summary><Prose className="mt-2 text-muted-foreground" text={v.body} /></details>)}</details>;
}

const LINK: Field[] = [{ name: "title", label: "Title", required: true }, { name: "url", label: "Web address", type: "url", required: true }, { name: "category", label: "Group" }, { name: "description", label: "Description" }, { name: "pinned", label: "Pin to the top", type: "switch" }];
function Links({ links, manage }: { links: Library["links"]; manage: boolean }) {
  const save = api.documents.saveLink.useMutation();
  const remove = api.documents.deleteLink.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, title: v.title, url: v.url, category: v.category || "General", description: v.description, pinned: v.pinned });
  return (
    <Panel title="Useful links" action={manage && <FormButton size="sm" title="Add a link" fields={LINK} initial={{ url: "https://" }} onSubmit={send()}><Plus />Add</FormButton>}>
      {!links.length ? <Empty icon={Link2} title="No links yet" /> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {links.map((l) => (
            <li key={l.id} className="flex items-start gap-3 rounded-xl border p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky text-sky-ink"><Link2 className="size-4" /></span>
              <div className="min-w-0 flex-1"><a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-semibold hover:underline">{l.title}<ExternalLink className="size-3" />{l.pinned && <Pin className="size-3 text-primary" />}</a><p className="text-xs text-muted-foreground">{l.category}. {l.description}</p></div>
              {manage && <span className="flex"><FormButton size="icon-sm" variant="ghost" title="Edit link" fields={LINK} initial={l} onSubmit={send(l.id)}><Pencil /><span className="sr-only">Edit</span></FormButton><Confirm size="icon-sm" title="Remove this link?" body={l.title} yes="Remove" onYes={() => remove.mutate({ id: l.id })}><Trash2 /><span className="sr-only">Remove</span></Confirm></span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function DocumentsPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("documents.manage");
  const [adding, setAdding] = useNew();
  const q = api.documents.list.useQuery();
  const policies = api.policies.list.useQuery();
  const create = api.documents.create.useMutation();
  return (
    <Page title="Documents" about="Files, policies and links, with versions and access rules." actions={manage && <Button onClick={() => setAdding(true)}><Upload />Upload</Button>}>
      <Load q={q}>
        {(library) => (
          <>
            <PageTabs tabs={[{ key: "files", name: "Files", body: <Files library={library} manage={manage} /> }, { key: "policies", name: "Policies", count: policies.data?.filter((p) => p.status === "published" && p.requiresAck && !p.acked).length, body: <Policies manage={manage} /> }, { key: "links", name: "Useful links", body: <Links links={library.links} manage={manage} /> }]} />
            <FormModal open={adding} onClose={() => setAdding(false)} title="Upload a document" about="PDF, Word, Excel, text and images up to 15 MB. The folder and tags are chosen from what the file says." submit="Save document" fields={docFields(org, library.folders, true)} initial={{ access: "hr" }} onSubmit={(v) => create.mutateAsync({ fileId: v.file.id, title: v.title || v.file.name.replace(/\.\w+$/, ""), folderId: v.folderId || null, tags: v.tags, description: v.description, access: v.access, accessIds: accessIds(v), employeeId: v.employeeId || null, text: v.file.text })} />
          </>
        )}
      </Load>
    </Page>
  );
}
