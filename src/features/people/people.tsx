"use client";

import { UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { Choice, SearchBox } from "@/components/kit/fields";
import { FormModal } from "@/components/kit/form";
import { Face, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtService } from "@/lib/dates";
import { cn, plural, taka } from "@/lib/format";
import { usePlaceFields } from "../companies/place";
import { Groups } from "./groups";
import { LEVELS, personFields, personValues } from "./fields";

type Row = Out["people"]["list"][number];

function Cards({ rows }: { rows: Row[] }) {
  const org = useOrg();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter((r) => (!dept || r.departmentId === dept) && words.every((w) => `${r.name} ${r.title} ${r.code} ${r.skills.join(" ")} ${r.interests.join(" ")} ${r.languages.join(" ")}`.toLowerCase().includes(w)));
  return (
    <>
      <div className="flex flex-wrap gap-2"><SearchBox className="w-72" placeholder="Name, skill, language or interest" value={q} onChange={setQ} /><Choice label="Department" className="w-48" none="All departments" options={org.deptOptions} value={dept} onChange={setDept} /></div>
      {!found.length ? <Panel><Empty title="Nobody matches" /></Panel> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {found.map((r) => (
            <button key={r.id} type="button" onClick={() => router.push(`/people/${r.id}`)} className="flex flex-col rounded-2xl border bg-card p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-ring">
              <div className="flex items-start justify-between"><Face name={r.name} size="lg" />{r.status !== "active" && <Status value={r.status} />}</div>
              <p className="mt-3 font-semibold">{r.name}</p>
              <p className="text-sm text-muted-foreground">{r.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{org.companyOf(r.companyId)?.name}, {org.siteOf(r.siteId)}</p>
              <div className="mt-3 flex flex-wrap gap-1">{r.skills.slice(0, 3).map((s) => <Chip key={s} tone="lavender">{s}</Chip>)}</div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Tree({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string[] | null>(null);
  const kids = useMemo(() => { const m = new Map<string, Row[]>(); for (const r of rows) if (r.managerId) m.set(r.managerId, [...(m.get(r.managerId) ?? []), r]); return m; }, [rows]);
  const roots = rows.filter((r) => !r.managerId || !rows.some((x) => x.id === r.managerId));
  const shown = open ?? [...roots.map((r) => r.id), ...roots.flatMap((r) => (kids.get(r.id) ?? []).map((k) => k.id))];
  const branch = (r: Row, depth: number): React.ReactNode => {
    const mine = kids.get(r.id) ?? [];
    const on = shown.includes(r.id);
    return (
      <li key={r.id} className={cn(depth > 0 && "relative ml-5 border-l pl-5")}>
        <div className="flex items-center gap-2 py-1.5">
          <button type="button" className="rounded-xl border bg-card px-3 py-2 text-left shadow-card hover:border-ring" onClick={() => router.push(`/people/${r.id}`)}><Person id={r.id} /></button>
          {mine.length > 0 && <Button size="sm" variant="ghost" aria-expanded={on} onClick={() => setOpen(on ? shown.filter((x) => x !== r.id) : [...shown, r.id])}>{on ? "Hide" : "Show"} {plural(mine.length, "report")}</Button>}
        </div>
        {on && mine.length > 0 && <ul>{mine.map((k) => branch(k, depth + 1))}</ul>}
      </li>
    );
  };
  return <Panel title="Who reports to whom"><ul className="thin-scroll overflow-x-auto">{roots.map((r) => branch(r, 0))}</ul></Panel>;
}

export default function PeoplePage() {
  const [me, org, router] = [useMe(), useOrg(), useRouter()];
  const [adding, setAdding] = useNew();
  const [from] = useParam("company");
  const q = api.people.list.useQuery();
  const place = usePlaceFields();
  const create = api.people.create.useMutation();
  // Closing the form also changes the address, so a new person's profile opens instead of closing.
  const added = useRef("");
  const manage = me.can("people.manage");
  const money = me.can("people.salary");
  return (
    <Page title="People" about="Everyone in the group, with their skills, managers and history." actions={manage && <Button onClick={() => setAdding(true)}><UserPlus />Add an employee</Button>}>
      <Load q={q}>
        {(all) => {
          const here = all.filter((r) => r.status !== "exited");
          return (
            <PageTabs tabs={[
              { key: "list", name: "List", body: (
                <Panel title={plural(here.length, "person", "people")} flush>
                  <DataTable rows={all} file="people" onRow={(r) => router.push(`/people/${r.id}`)} search={(r) => `${r.name} ${r.code} ${r.title} ${r.email} ${r.skills.join(" ")}`} filters={[
                    { key: "c", name: "All companies", options: org.companyOptions, match: (r, v) => r.companyId === v }, { key: "d", name: "All departments", options: org.deptOptions, match: (r, v) => r.departmentId === v },
                    { key: "s", name: "Any status", options: [{ value: "active", label: "Active" }, { value: "probation", label: "Probation" }, { value: "exited", label: "Left" }], match: (r, v) => r.status === v }, { key: "l", name: "Any level", options: LEVELS, match: (r, v) => r.seniority === v },
                  ]} columns={[
                    { key: "name", head: "Person", cell: (r) => <Person id={r.id} />, value: (r) => r.name },
                    { key: "code", head: "ID", cell: (r) => <span className="text-muted-foreground">{r.code}</span>, value: (r) => r.code },
                    { key: "company", head: "Company", cell: (r) => org.companyOf(r.companyId)?.short, value: (r) => org.companyOf(r.companyId)?.name },
                    { key: "dept", head: "Department", cell: (r) => org.deptOf(r.departmentId), value: (r) => org.deptOf(r.departmentId) },
                    { key: "manager", head: "Manager", cell: (r) => org.nameOf(r.managerId), value: (r) => org.nameOf(r.managerId) },
                    { key: "joined", head: "Service", cell: (r) => <span title={fmtDay(r.joinedOn)}>{fmtService(r.joinedOn)}</span>, value: (r) => r.joinedOn },
                    { key: "gross", head: "Gross", right: true, hide: !money, cell: (r) => (r.gross === null ? "" : taka(r.gross)), value: (r) => r.gross },
                    { key: "status", head: "Status", cell: (r) => <Status value={r.status} name={r.status === "exited" ? "Left" : undefined} />, value: (r) => r.status },
                  ]} />
                </Panel>
              ) },
              { key: "directory", name: "Directory", body: <Cards rows={here} /> },
              { key: "chart", name: "Org chart", body: <Tree rows={here} /> },
              { key: "groups", name: "Groups", body: <Groups /> },
            ]} />
          );
        }}
      </Load>
      <FormModal open={adding} onClose={() => (added.current ? router.push(`/people/${added.current}`) : setAdding(false))} wide title="Add an employee" about="They get an employee ID, a login and any checklist your automations start." submit="Add employee" fields={personFields(place(), { isNew: true, money })} initial={{ grade: "staff", seniority: "junior", employmentType: "permanent", payMethod: "bank", companyId: from && org.companyOf(from) ? from : me.companyId }} onSubmit={async (v) => { added.current = (await create.mutateAsync(personValues(v) as Parameters<typeof create.mutateAsync>[0])).id; }} />
    </Page>
  );
}
