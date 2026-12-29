"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { FormButton, type Field } from "@/components/kit/form";
import { useOrg } from "@/components/kit/org";
import { Chip, Confirm, Panel } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { api } from "@/lib/api";
import { fmtClock } from "@/lib/dates";
import { num } from "@/lib/format";
import { DAYS, NEW_SITE, SITE, siteStart, siteValues } from "./fields";

type Company = ReturnType<typeof useOrg>["companies"][number];
const Used = ({ by }: { by: Company[] }) => !by.length ? <span className="text-xs text-muted-foreground">No company yet</span> : <span className="flex max-w-xl flex-wrap gap-1">{by.map((c) => <Link key={c.id} href={`/companies/${c.id}`} className="hover:opacity-80"><Chip tone={c.color}>{c.short}</Chip></Link>)}</span>;

/** Every department name in the group and the companies that use it. */
export function Departments({ manage }: { manage: boolean }) {
  const org = useOrg();
  const save = api.companies.saveDepartment.useMutation();
  const remove = api.companies.deleteDepartment.useMutation();
  const name: Field = { name: "name", label: "Name", required: true };
  const rows = org.departments.map((d) => ({ ...d, by: org.companies.filter((c) => c.departmentIds.includes(d.id)), people: org.people.filter((p) => p.status !== "exited" && p.departmentId === d.id).length }));
  return (
    <Panel title="Departments in the group" hint="One name for every company, so you can compare the same department across the group" flush>
      <DataTable rows={rows} size={20} file="departments" search={(d) => d.name} empty="No departments yet" emptyBody="Add the first one, then choose which companies use it." tools={manage && <FormButton size="sm" title="Add a department" columns={1} submit="Add department" fields={[name, { name: "companyIds", label: "Companies that have it", type: "multi", options: org.openCompanyOptions }]} onSubmit={(v) => save.mutateAsync({ name: v.name, companyIds: v.companyIds })}><Plus />Add department</FormButton>} columns={[
        { key: "n", head: "Department", cell: (d) => <span className="font-medium">{d.name}</span>, value: (d) => d.name },
        { key: "c", head: "Companies", cell: (d) => <Used by={d.by} />, value: (d) => d.by.map((c) => c.short).join(", ") },
        { key: "p", head: "People", right: true, cell: (d) => num(d.people), value: (d) => d.people },
        { key: "x", head: "", right: true, hide: !manage, cell: (d) => <span className="flex justify-end"><FormButton size="icon-sm" variant="ghost" title="Rename department" about="The new name shows in every company." columns={1} fields={[name]} initial={{ name: d.name }} onSubmit={(v) => save.mutateAsync({ id: d.id, name: v.name })}><Pencil /><span className="sr-only">Rename {d.name}</span></FormButton><Confirm size="icon-sm" title={`Delete ${d.name}?`} body="It leaves every company. A department with people or records can't be deleted." onYes={() => remove.mutate({ id: d.id })}><Trash2 /><span className="sr-only">Delete {d.name}</span></Confirm></span> },
      ]} />
    </Panel>
  );
}

type Site = ReturnType<typeof useOrg>["sites"][number];
export const siteColumns = [
  { key: "n", head: "Site", cell: (s: Site) => <span><span className="font-medium">{s.name}</span><span className="block text-xs text-muted-foreground">{s.address}</span></span>, value: (s: Site) => s.name },
  { key: "h", head: "Hours", cell: (s: Site) => `${fmtClock(s.startTime)} to ${fmtClock(s.endTime)}`, value: (s: Site) => s.startTime },
  { key: "w", head: "Weekly holiday", cell: (s: Site) => s.weekend.map((d) => DAYS[d].label).join(", ") },
];
export function EditSite({ site }: { site: Site }) {
  const save = api.companies.saveSite.useMutation();
  return <FormButton size="icon-sm" variant="ghost" title={`Edit ${site.name}`} about="Hours and holidays change for every company at this site." fields={SITE} initial={siteStart(site)} onSubmit={(v) => save.mutateAsync({ id: site.id, ...siteValues(v) })}><Pencil /><span className="sr-only">Edit {site.name}</span></FormButton>;
}

/** Offices, factories and depots, and the companies that work there. */
export function Sites({ manage }: { manage: boolean }) {
  const org = useOrg();
  const save = api.companies.saveSite.useMutation();
  const remove = api.companies.deleteSite.useMutation();
  const used = (s: Site) => org.companies.filter((c) => c.siteIds.includes(s.id));
  return (
    <Panel title="Offices, factories and depots" hint="Hours and weekly holidays here decide attendance and leave" flush>
      <DataTable rows={org.sites} size={20} search={(s) => `${s.name} ${s.address}`} empty="No sites yet" tools={manage && <FormButton size="sm" title="Add a site" submit="Add site" fields={SITE} initial={siteStart(NEW_SITE)} onSubmit={(v) => save.mutateAsync(siteValues(v))}><Plus />Add site</FormButton>} columns={[
        ...siteColumns,
        { key: "g", head: "Clock-in area", cell: (s) => (s.lat ? `${num(s.radiusM)} m` : "Not set") },
        { key: "c", head: "Companies", cell: (s) => <Used by={used(s)} />, value: (s) => used(s).map((c) => c.short).join(", ") },
        { key: "x", head: "", right: true, hide: !manage, cell: (s) => <span className="flex justify-end"><EditSite site={s} /><Confirm size="icon-sm" title={`Delete ${s.name}?`} body="A site with people or records can't be deleted." onYes={() => remove.mutate({ id: s.id })}><Trash2 /><span className="sr-only">Delete {s.name}</span></Confirm></span> },
      ]} />
    </Panel>
  );
}
