"use client";

import { AlertTriangle, Laptop, LifeBuoy, PackageCheck, Pencil, Plus, ShieldCheck, UserPlus, Wrench } from "lucide-react";
import { toOptions } from "@/components/kit/fields";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Facts, Load, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { api } from "@/lib/api";
import { fmtDateTime, fmtDay } from "@/lib/dates";
import { plural, sum, taka } from "@/lib/format";

const FIELDS: Field[] = [{ name: "tag", label: "Tag", required: true }, { name: "kind", label: "Type", type: "select", required: true, options: toOptions(["Laptop", "Desktop", "Phone", "Tablet", "Monitor", "Printer", "Access card", "Vehicle", "Other"]) }, { name: "name", label: "Name and model", required: true }, { name: "serial", label: "Serial number" }, { name: "os", label: "System" }, { name: "value", label: "Price", type: "money" }, { name: "purchasedOn", label: "Bought on", type: "date" }, { name: "warrantyUntil", label: "Warranty until", type: "date" }, { name: "diskEncrypted", label: "Disk is encrypted", type: "switch" }, { name: "screenLock", label: "Screen lock is on", type: "switch" }, { name: "osUpdated", label: "System is up to date", type: "switch" }];
const STATUS = [{ value: "in_stock", label: "In stock" }, { value: "assigned", label: "In use" }, { value: "repair", label: "In repair" }, { value: "lost", label: "Lost" }, { value: "retired", label: "Retired" }];
const nameOf = (s: string) => STATUS.find((x) => x.value === s)?.label;
const pack = (v: Values, id?: string) => ({ id, tag: v.tag, kind: v.kind, name: v.name, serial: v.serial, os: v.os, value: v.value ?? 0, purchasedOn: v.purchasedOn || null, warrantyUntil: v.warrantyUntil || null, diskEncrypted: v.diskEncrypted, screenLock: v.screenLock, osUpdated: v.osUpdated });

function Device({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useMe();
  const org = useOrg();
  const manage = me.can("tech.manage");
  const q = api.tech.device.useQuery({ id });
  const save = api.tech.saveDevice.useMutation();
  const assign = api.tech.assignDevice.useMutation();
  const status = api.tech.setDeviceStatus.useMutation();
  const report = api.tech.reportIssue.useMutation();
  return (
    <Modal open wide onClose={onClose} title={q.data ? `${q.data.tag}, ${q.data.name}` : "Device"}>
      <Load q={q}>
        {(d) => (
          <>
            <div className="flex flex-wrap items-center gap-2"><Status value={d.status} name={nameOf(d.status)} /><span className="ml-auto flex flex-wrap gap-2">{manage && d.status === "in_stock" && <FormButton size="sm" title="Give this device to someone" columns={1} submit="Give" fields={[{ name: "employeeId", label: "Person", type: "person", required: true }]} onSubmit={(v) => assign.mutateAsync({ id, employeeId: v.employeeId })}><UserPlus />Give to someone</FormButton>}{manage && <FormButton size="sm" variant="outline" title="Change the status" columns={1} fields={[{ name: "status", label: "Status", type: "select", required: true, options: STATUS.filter((s) => s.value !== "assigned" && s.value !== d.status) }, { name: "note", label: "Note", type: "textarea", rows: 2 }]} onSubmit={(v) => status.mutateAsync({ id, status: v.status, note: v.note })}><Wrench />Status</FormButton>}{manage && <FormButton size="sm" variant="ghost" title="Edit device" fields={FIELDS} initial={d} onSubmit={(v) => save.mutateAsync(pack(v, id))}><Pencil />Edit</FormButton>}{d.employeeId === me.id && <FormButton size="sm" variant="outline" title="Report a problem" columns={1} submit="Send to IT" fields={[{ name: "note", label: "What is wrong", type: "textarea", required: true }]} onSubmit={(v) => report.mutateAsync({ id, note: v.note })}><LifeBuoy />Report a problem</FormButton>}</span></div>
            <Facts columns={3} items={[["Type", d.kind], ["Serial number", d.serial], ["System", d.os], ["With", d.employeeId ? org.nameOf(d.employeeId) : "Nobody"], ["Since", d.since && fmtDay(d.since)], ["Last seen", d.lastSeenAt && fmtDateTime(d.lastSeenAt)], ["Bought on", d.purchasedOn && fmtDay(d.purchasedOn)], ["Warranty until", d.warrantyUntil && fmtDay(d.warrantyUntil)], ["Price", manage ? taka(d.value) : ""]]} />
            <div className="flex flex-wrap gap-2">{([["Disk encryption", d.diskEncrypted], ["Screen lock", d.screenLock], ["System update", d.osUpdated]] as const).map(([n, ok]) => <Chip key={n} tone={ok ? "mint" : "yellow"}>{n}: {ok ? "on" : "off"}</Chip>)}</div>
            <div><h3 className="mb-2 text-sm font-semibold">History</h3><ol className="flex flex-col gap-2 border-l pl-4 text-sm">{d.events.map((e) => <li key={e.id}><span className="font-medium">{e.action}</span>{e.detail && `. ${e.detail}`}<span className="block text-xs text-muted-foreground">{[org.nameOf(e.byId), fmtDateTime(e.at)].filter(Boolean).join(", ")}</span></li>)}</ol></div>
          </>
        )}
      </Load>
    </Modal>
  );
}

export default function DevicesPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("tech.manage");
  const [open, setOpen] = useParam("device");
  const q = api.tech.devices.useQuery();
  const save = api.tech.saveDevice.useMutation();
  return (
    <Page title="Devices" about={manage ? "Who has what, and whether it is safe." : "The equipment you use."} actions={manage && <FormButton title="Add a device" fields={FIELDS} initial={{ kind: "Laptop", value: 0 }} onSubmit={(v) => save.mutateAsync(pack(v))}><Plus />Add a device</FormButton>}>
      <Load q={q}>
        {(rows) => {
          const mine = rows.filter((d) => d.employeeId === me.id);
          const risky = rows.filter((d) => d.issues.length || d.warrantySoon);
          return (
            <>
              {manage && <Stats><Stat icon={Laptop} name="In use" value={rows.filter((d) => d.status === "assigned").length} tone="lavender" /><Stat icon={PackageCheck} name="In stock" value={rows.filter((d) => d.status === "in_stock").length} sub={taka(sum(rows.filter((d) => d.status === "in_stock"), (d) => d.value))} tone="mint" /><Stat icon={AlertTriangle} name="With a safety problem" value={rows.filter((d) => d.issues.length).length} tone="pink" /><Stat icon={ShieldCheck} name="Warranty ends in 60 days" value={rows.filter((d) => d.warrantySoon).length} tone="yellow" /></Stats>}
              <PageTabs tabs={[
                { key: "all", name: "All devices", show: manage, body: <Panel title={plural(rows.length, "device")} flush><DataTable rows={rows} file="devices" onRow={(d) => setOpen(d.id)} search={(d) => `${d.tag} ${d.name} ${d.serial} ${org.nameOf(d.employeeId)}`} filters={[{ key: "s", name: "Any status", options: STATUS, match: (d, v) => d.status === v }, { key: "k", name: "Any type", options: toOptions([...new Set(rows.map((d) => d.kind))]), match: (d, v) => d.kind === v }]} columns={[{ key: "t", head: "Tag", cell: (d) => <span className="font-mono text-xs font-medium">{d.tag}</span>, value: (d) => d.tag }, { key: "n", head: "Device", cell: (d) => <span><span className="font-medium">{d.name}</span><span className="block text-xs text-muted-foreground">{[d.kind, d.os].filter(Boolean).join(", ")}</span></span>, value: (d) => d.name }, { key: "p", head: "With", cell: (d) => d.employeeId && <Person id={d.employeeId} size="sm" sub={null} />, value: (d) => org.nameOf(d.employeeId) }, { key: "i", head: "Safety", cell: (d) => d.issues.length > 0 ? <span title={d.issues.join(". ")}><Chip tone="pink">{plural(d.issues.length, "problem")}</Chip></span> : <Chip tone="mint">Fine</Chip>, value: (d) => d.issues.join("; ") }, { key: "s", head: "Status", cell: (d) => <Status value={d.status} name={nameOf(d.status)} />, value: (d) => d.status }]} /></Panel> },
                { key: "health", name: "Needs attention", count: risky.length, show: manage, body: <Panel title="Needs attention">{!risky.length ? <Empty icon={ShieldCheck} title="Every device is fine" /> : <ul className="divide-y">{risky.map((d) => <li key={d.id}><button type="button" onClick={() => setOpen(d.id)} className="flex w-full flex-wrap items-center gap-3 py-3 text-left hover:bg-muted/50"><span className="w-56 text-sm"><span className="font-semibold">{d.name}</span><span className="block text-xs text-muted-foreground">{d.tag}{d.employeeId && `, ${org.nameOf(d.employeeId)}`}</span></span><span className="flex flex-1 flex-wrap gap-1.5">{d.issues.map((i) => <Chip key={i} tone="pink">{i}</Chip>)}{d.warrantySoon && <Chip tone="yellow">Warranty ends {fmtDay(d.warrantyUntil)}</Chip>}</span></button></li>)}</ul>}</Panel> },
                { key: "mine", name: "Yours", body: <Panel title="Your equipment">{!mine.length ? <Empty icon={Laptop} title="No equipment is in your name" /> : <ul className="grid gap-4 sm:grid-cols-2">{mine.map((d) => <li key={d.id}><button type="button" onClick={() => setOpen(d.id)} className="flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition hover:border-ring"><span className="grid size-11 place-items-center rounded-xl bg-lavender text-lavender-ink"><Laptop className="size-5" /></span><span className="flex-1 text-sm"><span className="font-semibold">{d.name}</span><span className="block text-xs text-muted-foreground">{d.tag}{d.since && `, since ${fmtDay(d.since)}`}</span></span>{d.issues.length > 0 && <Chip tone="yellow">{d.issues[0]}</Chip>}</button></li>)}</ul>}</Panel> },
              ]} />
              {open && <Device key={open} id={open} onClose={() => setOpen("")} />}
            </>
          );
        }}
      </Load>
    </Page>
  );
}
