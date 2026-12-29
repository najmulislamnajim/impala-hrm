"use client";

import { ArrowLeft, Building2, DoorClosed, DoorOpen, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use } from "react";
import { FormButton } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { num, plural, taka } from "@/lib/format";
import { companyFields, companyValues, NEW_SITE, SITE, siteStart, siteValues } from "./fields";
import { EditSite, siteColumns } from "./lists";

export default function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [me, org, router] = [useMe(), useOrg(), useRouter()];
  const q = api.companies.get.useQuery({ id });
  const save = api.companies.save.useMutation();
  const close = api.companies.setClosed.useMutation();
  const remove = api.companies.remove.useMutation({ onSuccess: () => router.replace("/companies") });
  const addDepts = api.companies.addDepartments.useMutation();
  const dropDept = api.companies.removeDepartment.useMutation();
  const addSites = api.companies.addSites.useMutation();
  const newSite = api.companies.saveSite.useMutation();
  const dropSite = api.companies.removeSite.useMutation();
  const manage = me.can("companies.manage", "admin.settings");
  return (
    <Load q={q}>
      {({ company: c, departments, sites, openJobs }) => {
        const people = org.people.filter((p) => p.companyId === c.id && p.status !== "exited");
        const [otherDepts, otherSites] = [org.deptOptions.filter((o) => !departments.some((d) => d.id === o.value)), org.siteOptions.filter((o) => !sites.some((s) => s.id === o.value))];
        const addDepartment = manage && <FormButton size="sm" title={`Add departments to ${c.short}`} columns={1} submit="Add" fields={[...(otherDepts.length ? [{ name: "departmentIds", label: "From the group's list", type: "multi" as const, options: otherDepts }] : []), { name: "names", label: "New departments", type: "tags", placeholder: "Type a name and press Enter" }]} onSubmit={(v) => addDepts.mutateAsync({ companyId: c.id, departmentIds: v.departmentIds ?? [], names: v.names })}><Plus />Add departments</FormButton>;
        return (
          <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
            <title>{`${c.name} | Impala HRMS`}</title>
            <Button asChild variant="ghost" size="sm" className="w-fit"><Link href="/companies"><ArrowLeft />All companies</Link></Button>
            <section className="flex flex-wrap items-start gap-4 rounded-3xl border bg-card p-6 shadow-card">
              <span className="grid size-14 place-items-center rounded-2xl bg-lavender text-lavender-ink"><Building2 className="size-6" /></span>
              <div className="min-w-0 flex-1">
                <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">{c.name}<Chip tone={c.color}>{c.short}</Chip>{c.closed && <Status value="closed" />}</h1>
                {c.work && <p className="text-sm text-muted-foreground">{c.work}</p>}
                <p className="mt-2 text-sm">{[plural(people.length, "person", "people"), plural(departments.length, "department"), plural(sites.length, "site"), plural(openJobs, "open job")].join(" · ")}</p>
              </div>
              {manage && (
                <div className="flex flex-wrap gap-2">
                  <FormButton wide variant="outline" title={`Edit ${c.short}`} fields={companyFields(c.netProfit !== null)} initial={{ ...c, color: c.color === "violet" ? "lavender" : c.color }} onSubmit={(v) => save.mutateAsync({ id: c.id, ...companyValues(v) })}><Pencil />Edit</FormButton>
                  {c.closed
                    ? <Button variant="outline" disabled={close.isPending} onClick={() => close.mutate({ id: c.id, closed: false })}><DoorOpen />Open again</Button>
                    : <Confirm variant="outline" size="default" title={`Close ${c.name}?`} body="Nobody new can join it. Old records and reports stay, and you can open it again." yes="Close company" onYes={() => close.mutate({ id: c.id, closed: true })}><DoorClosed />Close</Confirm>}
                  <Confirm size="icon" title={`Delete ${c.name}?`} body="This can't be undone. A company with people or records can't be deleted, only closed." onYes={() => remove.mutate({ id: c.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm>
                </div>
              )}
            </section>
            <PageTabs tabs={[
              { key: "departments", name: "Departments", body: (
                <Panel title="Departments" hint="People can only be added to the departments on this list" action={departments.length > 0 && addDepartment} flush={departments.length > 0}>
                  {!departments.length ? <Empty title="No departments yet" body={`Add the departments ${c.short} has. You can pick from the group's list or type new names.`} action={addDepartment} /> : (
                    <DataTable rows={departments} size={20} columns={[
                      { key: "n", head: "Department", cell: (d) => <span className="font-medium">{d.name}</span>, value: (d) => d.name },
                      { key: "p", head: "People", right: true, cell: (d) => num(d.people), value: (d) => d.people },
                      { key: "x", head: "", right: true, hide: !manage, cell: (d) => <Confirm size="icon-sm" title={`Remove ${d.name} from ${c.short}?`} body="Other companies keep it. You can add it back later." yes="Remove" onYes={() => dropDept.mutate({ companyId: c.id, departmentId: d.id })}><X /><span className="sr-only">Remove {d.name}</span></Confirm> },
                    ]} />
                  )}
                </Panel>
              ) },
              { key: "sites", name: "Sites", body: (
                <Panel title="Sites" hint="Offices, factories and depots where this company's people work" flush={sites.length > 0} action={manage && <>
                  {otherSites.length > 0 && <FormButton size="sm" variant={sites.length ? "outline" : "default"} title={`Add a site to ${c.short}`} columns={1} submit="Add" fields={[{ name: "siteIds", label: "Sites in the group", type: "multi", required: true, options: otherSites }]} onSubmit={(v) => addSites.mutateAsync({ companyId: c.id, siteIds: v.siteIds })}><Plus />Choose a site</FormButton>}
                  <FormButton size="sm" variant="outline" title={`New site for ${c.short}`} submit="Add site" fields={SITE} initial={siteStart(NEW_SITE)} onSubmit={(v) => newSite.mutateAsync({ companyId: c.id, ...siteValues(v) })}><Plus />New site</FormButton>
                </>}>
                  {!sites.length ? <Empty title="No sites yet" body={`Add at least one place where ${c.short} works. Every employee needs a site.`} /> : (
                    <DataTable rows={sites} size={20} columns={[
                      ...siteColumns,
                      { key: "p", head: "People", right: true, cell: (s) => num(s.people), value: (s) => s.people },
                      { key: "x", head: "", right: true, hide: !manage, cell: (s) => <span className="flex justify-end"><EditSite site={s} /><Confirm size="icon-sm" title={`Remove ${s.name} from ${c.short}?`} body="Other companies keep it. You can add it back later." yes="Remove" onYes={() => dropSite.mutate({ companyId: c.id, siteId: s.id })}><X /><span className="sr-only">Remove {s.name}</span></Confirm></span> },
                    ]} />
                  )}
                </Panel>
              ) },
              { key: "people", name: "People", body: (
                <Panel title={plural(people.length, "person", "people")} flush={people.length > 0} action={me.can("people.manage") && !c.closed && <Button asChild size="sm"><Link href={`/people?new=1&company=${c.id}`}><UserPlus />Add an employee</Link></Button>}>
                  {!people.length ? <Empty title="Nobody works here yet" body={departments.length && sites.length ? "Add the first employee." : "Add a department and a site first. Then you can add employees."} /> : (
                    <DataTable rows={people} size={20} search={(p) => `${p.name} ${p.code} ${p.title}`} onRow={(p) => router.push(`/people/${p.id}`)} filters={[{ key: "d", name: "All departments", options: departments.map((d) => ({ value: d.id, label: d.name })), match: (p, v) => p.departmentId === v }]} columns={[
                      { key: "n", head: "Person", cell: (p) => <Person id={p.id} />, value: (p) => p.name }, { key: "c", head: "ID", cell: (p) => p.code, value: (p) => p.code },
                      { key: "d", head: "Department", cell: (p) => org.deptOf(p.departmentId), value: (p) => org.deptOf(p.departmentId) }, { key: "s", head: "Site", cell: (p) => org.siteOf(p.siteId), value: (p) => org.siteOf(p.siteId) }, { key: "m", head: "Manager", cell: (p) => org.nameOf(p.managerId), value: (p) => org.nameOf(p.managerId) },
                    ]} />
                  )}
                </Panel>
              ) },
              { key: "details", name: "Details", body: <Panel title="Company details"><Facts columns={3} items={[["Name", c.name], ["Short name", c.short], ["What it does", c.work], ["Address", c.address], ["Phone", c.phone], ["Email", c.email], ["Website", c.website], ["Trade licence", c.tradeLicence], ["VAT number (BIN)", c.bin], ...(c.netProfit === null ? [] : [["Net profit last year", c.netProfit ? taka(c.netProfit) : ""] as [string, string]])]} /></Panel> },
            ]} />
          </div>
        );
      }}
    </Load>
  );
}
