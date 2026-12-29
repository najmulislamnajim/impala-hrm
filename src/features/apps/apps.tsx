"use client";

import { AppWindow, CheckCircle2, CircleDollarSign, Download, Pencil, Plus, RefreshCw, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { fmtDay } from "@/lib/dates";
import { pct, sum, taka } from "@/lib/format";

type App = Out["tech"]["apps"][number];
function Access({ a, onClose }: { a: App; onClose: () => void }) {
  const org = useOrg();
  const grant = api.tech.grantApp.useMutation();
  const set = api.tech.setAccess.useMutation();
  const queued = a.access.filter((x) => x.status === "queued");
  const old = a.access.filter((x) => x.status === "installed" && x.version !== a.version);
  return (
    <Modal open wide onClose={onClose} title={a.name} about={`${a.used} of ${a.licences || "unlimited"} licences in use. Version ${a.version}.`}>
      <div className="flex flex-wrap justify-end gap-2">{queued.length > 0 && <Button size="sm" variant="outline" onClick={() => set.mutate({ ids: queued.map((x) => x.id), status: "installed" })}><Download />Mark {queued.length} as installed</Button>}{old.length > 0 && <Button size="sm" variant="outline" onClick={() => set.mutate({ ids: old.map((x) => x.id), status: "installed" })}><RefreshCw />Mark {old.length} as updated</Button>}<FormButton size="sm" title={`Give ${a.name} to people`} columns={1} submit="Give access" fields={[{ name: "ids", label: "People", type: "people", required: true }]} onSubmit={(v) => grant.mutateAsync({ id: a.id, employeeIds: v.ids })}><UserPlus />Give access</FormButton></div>
      <DataTable rows={a.access} search={(x) => org.nameOf(x.employeeId)} empty="Nobody uses this app yet" columns={[{ key: "p", head: "Person", cell: (x) => <Person id={x.employeeId} size="sm" />, value: (x) => org.nameOf(x.employeeId) }, { key: "v", head: "Version", cell: (x) => x.version && <span className="flex items-center gap-1.5">{x.version}{x.version !== a.version && <Chip tone="yellow">Old</Chip>}</span>, value: (x) => x.version }, { key: "l", head: "Last used", cell: (x) => (x.lastUsedAt ? fmtDay(x.lastUsedAt.toISOString().slice(0, 10)) : ""), value: (x) => x.lastUsedAt?.toISOString() }, { key: "s", head: "Status", cell: (x) => <Status value={x.status} name={x.status === "queued" ? "To install" : undefined} />, value: (x) => x.status }, { key: "x", head: "", right: true, cell: (x) => <Confirm size="icon-sm" title="Take this app away?" body={`${org.nameOf(x.employeeId)} loses ${a.name}.`} yes="Remove" onYes={() => set.mutate({ ids: [x.id], status: "revoked" })}><X /><span className="sr-only">Remove</span></Confirm> }]} />
    </Modal>
  );
}

export default function AppsPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("tech.manage");
  const [open, setOpen] = useState("");
  const q = api.tech.apps.useQuery();
  const save = api.tech.saveApp.useMutation();
  const fields: Field[] = [{ name: "name", label: "Name", required: true }, { name: "vendor", label: "Maker" }, { name: "category", label: "Type", placeholder: "Office" }, { name: "version", label: "Latest version", required: true }, { name: "licences", label: "Licences bought", type: "number", hint: "0 means no limit" }, { name: "costPerSeat", label: "Cost of one licence a month", type: "money" }, { name: "renewsOn", label: "Renews on", type: "date" }, { name: "departmentIds", label: "Give to new people in", type: "multi", options: org.deptOptions, hint: "The app is queued when someone joins" }, { name: "managerOnly", label: "Only managers get it", type: "switch", wide: true }];
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, vendor: v.vendor, category: v.category, version: v.version, licences: v.licences ?? 0, costPerSeat: v.costPerSeat ?? 0, renewsOn: v.renewsOn || null, departmentIds: v.departmentIds, managerOnly: v.managerOnly });
  return (
    <Page title="Apps" about={manage ? "Software, licences and what they cost." : "The software you use."} actions={manage && <FormButton title="Add an app" fields={fields} initial={{ version: "1.0", licences: 0, costPerSeat: 0 }} onSubmit={send()}><Plus />Add an app</FormButton>}>
      <Load q={q}>
        {(rows) => {
          const mine = rows.filter((a) => a.mine);
          const a = rows.find((x) => x.id === open);
          return (
            <>
              {manage && <Stats><Stat icon={AppWindow} name="Apps" value={rows.length} tone="lavender" /><Stat icon={CircleDollarSign} name="Cost a month" value={taka(sum(rows, (x) => x.monthly))} tone="sky" /><Stat icon={Users} name="Paid but not used" value={taka(sum(rows, (x) => x.waste))} sub="A month, empty or idle licences" tone="yellow" /><Stat icon={RefreshCw} name="Old versions" value={sum(rows, (x) => x.outdated)} tone="pink" /></Stats>}
              <PageTabs tabs={[
                { key: "all", name: "All apps", show: manage, body: <Panel title="All apps" flush><DataTable rows={rows} file="apps" onRow={(x) => setOpen(x.id)} search={(x) => `${x.name} ${x.vendor} ${x.category}`} columns={[{ key: "n", head: "App", cell: (x) => <span><span className="font-medium">{x.name}</span><span className="block text-xs text-muted-foreground">{[x.vendor, x.category].filter(Boolean).join(", ")}</span></span>, value: (x) => x.name }, { key: "l", head: "Licences", cell: (x) => x.licences ? <span className="flex w-40 items-center gap-2"><Meter value={pct(x.used, x.licences)} /><span className="text-xs whitespace-nowrap">{x.used} of {x.licences}</span></span> : `${x.used}, no limit`, value: (x) => x.used }, { key: "i", head: "Not used for 30 days", right: true, cell: (x) => x.idle || "", value: (x) => x.idle }, { key: "o", head: "Old version", right: true, cell: (x) => x.outdated || "", value: (x) => x.outdated }, { key: "m", head: "A month", right: true, cell: (x) => taka(x.monthly), value: (x) => x.monthly }, { key: "r", head: "Renews", cell: (x) => x.renewsOn && fmtDay(x.renewsOn), value: (x) => x.renewsOn }, { key: "x", head: "", right: true, cell: (x) => <span onClick={(e) => e.stopPropagation()}><FormButton size="icon-sm" variant="ghost" title={`Edit ${x.name}`} fields={fields} initial={x} onSubmit={send(x.id)}><Pencil /><span className="sr-only">Edit {x.name}</span></FormButton></span> }]} /></Panel> },
                { key: "mine", name: "Yours", body: <Panel title="Your apps">{!mine.length ? <Empty icon={AppWindow} title="No apps in your name" /> : <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{mine.map((x) => <li key={x.id} className="flex items-center gap-3 rounded-2xl border p-4 text-sm"><span className="grid size-10 place-items-center rounded-xl bg-sky text-sky-ink"><AppWindow className="size-5" /></span><span className="flex-1"><span className="font-semibold">{x.name}</span><span className="block text-xs text-muted-foreground">{x.mine?.status === "queued" ? "IT will install it soon" : `Version ${x.mine?.version}`}</span></span>{x.mine?.status === "installed" && <CheckCircle2 className="size-4 text-success" />}</li>)}</ul>}</Panel> },
              ]} />
              {a && <Access a={a} onClose={() => setOpen("")} />}
            </>
          );
        }}
      </Load>
    </Page>
  );
}
