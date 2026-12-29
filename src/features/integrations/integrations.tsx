"use client";

import { CheckCircle2, Mail, Plug, PlugZap, Send, Unplug, UserPlus, XCircle } from "lucide-react";
import { useState } from "react";
import { FormButton, Modal } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { api, type Out } from "@/lib/api";
import { fmtDateTime } from "@/lib/dates";
import { plural } from "@/lib/format";

type Item = Out["tech"]["integrations"]["items"][number];
type Found = Out["tech"]["directory"]["people"];
function Import({ people, onClose }: { people: Found; onClose: () => void }) {
  const org = useOrg();
  const [pick, setPick] = useState(() => new Set(people.map((p) => p.email)));
  const go = api.tech.importPeople.useMutation({ onSuccess: onClose });
  const flip = (e: string) => setPick((s) => { const n = new Set(s); if (!n.delete(e)) n.add(e); return n; });
  return (
    <Modal open wide onClose={onClose} title={`${plural(people.length, "person", "people")} not in Impala HRM yet`}>
      <ul className="thin-scroll max-h-72 divide-y overflow-y-auto rounded-xl border">{people.map((p) => <li key={p.email}><label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted"><Checkbox checked={pick.has(p.email)} onCheckedChange={() => flip(p.email)} /><span className="flex-1 font-medium">{p.name}<span className="block text-xs font-normal text-muted-foreground">{p.email}</span></span>{p.title}</label></li>)}</ul>
      <FormButton disabled={!pick.size} title={`Add ${plural(pick.size, "person", "people")}`} columns={1} submit="Add them" fields={[{ name: "companyId", label: "Company", type: "select", required: true, options: org.companyOptions }, { name: "departmentId", label: "Department", type: "select", required: true, options: org.deptOptions }, { name: "siteId", label: "Site", type: "select", required: true, options: org.siteOptions }]} onSubmit={(v) => go.mutateAsync({ people: people.filter((p) => pick.has(p.email)).map((p) => ({ ...p, title: p.title.slice(0, 200) })), companyId: v.companyId, departmentId: v.departmentId, siteId: v.siteId })}><UserPlus />Add {pick.size} as employees</FormButton>
    </Modal>
  );
}

function Card({ i, onFound }: { i: Item; onFound: (p: Found) => void }) {
  const manage = useMe().can("people.manage");
  const connect = api.tech.connect.useMutation();
  const test = api.tech.test.useMutation();
  const off = api.tech.disconnect.useMutation();
  const read = api.tech.directory.useMutation({ onSuccess: (r) => onFound(r.people) });
  const on = i.status !== "off";
  return (
    <article className="flex flex-col rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-2"><span className="grid size-11 place-items-center rounded-xl bg-lavender text-base font-bold text-lavender-ink">{i.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span>{on ? <Status value={i.status === "error" ? "failed" : "active"} name={i.status === "error" ? "Not working" : i.live ? "Connected" : "Saved"} /> : !i.live && <Chip>Settings only</Chip>}</div>
      <h3 className="mt-3 font-semibold">{i.name}</h3><p className="text-sm text-muted-foreground">{i.description}</p>
      <ul className="mt-3 flex flex-col gap-1 text-xs">{i.does.map((d) => <li key={d} className="flex gap-1.5"><CheckCircle2 className="size-3.5 shrink-0 text-success" />{d}</li>)}</ul>
      {on && i.lastResult && <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs">{i.status === "error" && <XCircle className="mr-1 inline size-3.5 text-destructive" />}{i.lastResult}{i.lastAt && <span className="block text-muted-foreground">{fmtDateTime(i.lastAt)}</span>}</p>}
      <div className="mt-auto flex flex-wrap gap-1.5 pt-4">
        <FormButton size="sm" variant={on ? "outline" : "default"} title={`${on ? "Change" : "Connect"} ${i.name}`} about="Secrets are encrypted before they are stored, and never shown again." columns={1} submit="Save and test" fields={i.fields.map((f) => ({ name: f.key, label: f.label, type: f.secret ? ("password" as const) : ("text" as const), required: f.required && !i.saved.includes(f.key), hint: f.hint, placeholder: i.saved.includes(f.key) ? "Saved. Leave empty to keep it" : undefined }))} initial={i.values} onSubmit={(v) => connect.mutateAsync({ key: i.key as "slack", values: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x ?? "")])) })}><Plug />{on ? "Settings" : "Connect"}</FormButton>
        {on && <Button size="sm" variant="ghost" disabled={test.isPending} onClick={() => test.mutate({ key: i.key as "slack" })}><PlugZap />Test</Button>}
        {on && manage && ["google", "entra", "okta"].includes(i.key) && <Button size="sm" variant="ghost" disabled={read.isPending} onClick={() => read.mutate({ key: i.key as "okta" })}><UserPlus />{read.isPending ? "Reading" : "Import people"}</Button>}
        {on && <Confirm size="sm" title={`Disconnect ${i.name}?`} body="Its saved keys are deleted." yes="Disconnect" onYes={() => off.mutate({ key: i.key })}><Unplug />Disconnect</Confirm>}
      </div>
    </article>
  );
}

export default function IntegrationsPage() {
  const [found, setFound] = useState<Found | null>(null);
  const q = api.tech.integrations.useQuery();
  const send = api.tech.sendOutbox.useMutation();
  return (
    <Page title="Integrations" about="Connect the services you already use.">
      <Load q={q}>
        {(d) => (
          <PageTabs tabs={[
            { key: "all", name: "Services", body: <>{[...new Set(d.items.map((i) => i.category))].map((c) => <section key={c}><h2 className="mb-3 font-semibold">{c}</h2><div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{d.items.filter((i) => i.category === c).map((i) => <Card key={i.key} i={i} onFound={setFound} />)}</div></section>)}</> },
            { key: "outbox", name: "Messages out", count: d.outbox.filter((o) => o.status !== "sent").length, body: (
              <Panel title="Messages out" hint={d.smtp ? "Email is sent through your mail server" : "No mail server is set, so email waits here"} flush action={<Button size="sm" variant="outline" disabled={send.isPending} onClick={() => send.mutate()}><Send />Send waiting messages</Button>}>
                <DataTable rows={d.outbox} empty="No messages yet" columns={[{ key: "at", head: "Time", cell: (o) => fmtDateTime(o.createdAt), value: (o) => o.createdAt.toISOString() }, { key: "c", head: "Channel", cell: (o) => <span className="flex items-center gap-1.5 capitalize"><Mail className="size-3.5" />{o.channel}</span>, value: (o) => o.channel }, { key: "t", head: "To", cell: (o) => <span className="block max-w-52 truncate">{o.recipient}</span>, value: (o) => o.recipient }, { key: "s", head: "Subject", cell: (o) => <span className="block max-w-xs truncate" title={o.body}>{o.subject || o.body}</span>, value: (o) => o.subject }, { key: "x", head: "Status", cell: (o) => <span title={o.error ?? ""}><Status value={o.status} name={o.status === "queued" ? "Waiting" : undefined} /></span>, value: (o) => o.status }]} />
              </Panel>
            ) },
          ]} />
        )}
      </Load>
      {found && <Import people={found} onClose={() => setFound(null)} />}
    </Page>
  );
}
