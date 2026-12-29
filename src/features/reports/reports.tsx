"use client";

import { Clock, Download, Plus, Printer, Save, Trash2, TrendingDown, Users, Wallet, X } from "lucide-react";
import { useState } from "react";
import { Bars, Lines, RankBars } from "@/components/kit/charts";
import { Choice, Combo } from "@/components/kit/fields";
import { FormButton } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Page, PageTabs, Panel, Stat, Stats } from "@/components/kit/page";
import { csv, DataTable, download } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Planning } from "@/features/planning/planning";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtMonthShort, fmtShort } from "@/lib/dates";
import { hours, label, num, plural, taka, takaShort } from "@/lib/format";
import { REPORT_SETS, setOf } from "@/lib/report-sets";
import type { Permission } from "@/lib/permissions";

type Spec = Out["reports"]["saved"][number]["spec"];
const perc = (n: number) => `${num(n)}%`;

function Insights() {
  const [me, org] = [useMe(), useOrg()];
  const [companyId, setCompany] = useState("");
  const q = api.reports.insights.useQuery({ companyId }, { placeholderData: (o) => o });
  const money = me.can("people.salary");
  return (
    <>
      <div className="no-print flex justify-end"><Choice label="Company" className="w-56" none="All companies" value={companyId} options={org.companyOptions} onChange={setCompany} /></div>
      <Load q={q}>
        {(d) => (
          <>
            <Stats>
              <Stat icon={Users} name="People" value={d.headcount} sub={`${d.joined} joined, ${d.left} left in 12 months`} tone="lavender" />
              <Stat icon={TrendingDown} name="Turnover, 12 months" value={perc(d.turnover)} good={d.turnover < 12} sub={d.turnover < 12 ? "Below 12%" : "Above 12%"} tone="pink" />
              <Stat icon={Clock} name="Average service" value={`${num(d.tenure)} years`} sub={`${d.women}% women`} tone="sky" />
              <Stat icon={Wallet} name="Leave taken this year" value={plural(d.leaveDays, "day")} sub={`${d.training}% of courses finished`} tone="mint" />
            </Stats>
            <div className="grid gap-5 lg:grid-cols-2">
              <Panel title="Headcount" hint="End of each month"><Lines x="month" data={d.trend.map((t) => ({ month: fmtMonthShort(t.month), people: t.people }))} series={[{ key: "people", name: "People" }]} /></Panel>
              <Panel title="Joined and left"><Bars x="month" data={d.trend.map((t) => ({ month: fmtMonthShort(t.month), joined: t.joined, left: t.left }))} series={[{ key: "joined", name: "Joined" }, { key: "left", name: "Left" }]} /></Panel>
              <Panel title="Absence and late arrivals" hint="Share of working days"><Lines x="month" fmt={perc} data={d.absence.map((a) => ({ month: fmtMonthShort(a.month), absent: a.absent, late: a.late }))} series={[{ key: "absent", name: "Absent" }, { key: "late", name: "Late" }]} /></Panel>
              <Panel title="Length of service"><RankBars items={d.tenureBands.map((t) => ({ name: t.name, value: t.people }))} /></Panel>
              <Panel title="People in each department"><RankBars items={d.departments.map((x) => ({ name: x.name, value: x.people }))} /></Panel>
              {money && <Panel title="Payroll paid" hint="Net pay, last 6 months"><Bars x="month" fmt={takaShort} data={d.payroll.map((p) => ({ month: fmtMonthShort(p.month), net: p.net }))} series={[{ key: "net", name: "Net pay" }]} /></Panel>}
            </div>
            {money && <Panel title="Salary cost against budget" hint="A month, by department" flush><DataTable rows={d.departments} file="department-cost" columns={[{ key: "n", head: "Department", cell: (x) => <span className="font-medium">{x.name}</span>, value: (x) => x.name }, { key: "p", head: "People", right: true, cell: (x) => x.people, value: (x) => x.people }, { key: "c", head: "Cost", right: true, cell: (x) => taka(x.cost ?? 0), value: (x) => x.cost }, { key: "b", head: "Budget", right: true, cell: (x) => (x.budget ? taka(x.budget) : "Not set"), value: (x) => x.budget }, { key: "d", head: "", cell: (x) => x.budget && <Chip tone={(x.cost ?? 0) > x.budget ? "pink" : "mint"}>{(x.cost ?? 0) > x.budget ? `${taka((x.cost ?? 0) - x.budget)} over` : "Within budget"}</Chip> }]} /></Panel>}
          </>
        )}
      </Load>
    </>
  );
}

const cellText = (v: unknown, type?: string) => (v === null || v === undefined || v === "" ? "" : type === "money" ? taka(Number(v)) : type === "date" ? fmtDay(String(v)) : typeof v === "number" ? num(v) : String(v));
const EMPTY: Spec = { dataset: "people", columns: ["name", "department", "company", "title"], groupBy: "", measure: "count", filters: [], chart: "table" };
function Builder({ start, id, onSaved }: { start: Spec; id?: string; onSaved: () => void }) {
  const me = useMe();
  const [s, setS] = useState<Spec>(start);
  const set = setOf(s.dataset);
  const fields = Object.entries(set.fields);
  const options = fields.map(([value, f]) => ({ value, label: f.name }));
  const numbers = fields.filter(([, f]) => f.type === "number" || f.type === "money");
  const run = api.reports.run.useQuery(s, { placeholderData: (o) => o, enabled: Boolean(s.groupBy || s.columns.length), retry: false });
  const q = { ...run, data: run.data as { columns: string[]; rows: Record<string, unknown>[]; total: number } | undefined };
  const save = api.reports.save.useMutation({ onSuccess: onSaved });
  const [fn, field] = s.measure.split(":");
  const valueType = fn === "count" ? "number" : set.fields[field]?.type;
  const valueName = fn === "count" ? "Count" : `${fn === "sum" ? "Total" : "Average"} ${set.fields[field]?.name.toLowerCase()}`;
  const nameOf = (c: string) => (c === "value" ? valueName : (set.fields[c]?.name ?? c));
  const typeOf = (c: string) => (c === "value" ? valueType : set.fields[c]?.type);
  const pick = (dataset: string) => { const f = Object.keys(setOf(dataset).fields); setS({ ...EMPTY, dataset, columns: f.slice(0, 4) }); };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[19rem_1fr] print:block">
      <Panel title="Build your report" className="no-print">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5"><Label htmlFor="b-d">Data</Label><Choice id="b-d" value={s.dataset} onChange={pick} options={Object.entries(REPORT_SETS).filter(([, x]) => !("needs" in x) || me.can(x.needs as Permission)).map(([value, x]) => ({ value, label: x.name }))} /><p className="text-xs text-muted-foreground">{set.about}</p></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="b-g">Group by</Label><Choice id="b-g" none="Show every row" value={s.groupBy} options={fields.filter(([, f]) => f.type === "text").map(([value, f]) => ({ value, label: f.name }))} onChange={(groupBy) => setS({ ...s, groupBy, chart: groupBy ? (s.chart === "table" ? "bar" : s.chart) : "table" })} /></div>
          {s.groupBy ? (
            <>
              <div className="flex flex-col gap-1.5"><Label htmlFor="b-m">Show</Label><Choice id="b-m" value={s.measure} onChange={(measure) => setS({ ...s, measure })} options={[{ value: "count", label: "Number of rows" }, ...numbers.flatMap(([k, f]) => [{ value: `sum:${k}`, label: `Total ${f.name.toLowerCase()}` }, { value: `avg:${k}`, label: `Average ${f.name.toLowerCase()}` }])]} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="b-c">As</Label><Choice id="b-c" value={s.chart} onChange={(chart) => setS({ ...s, chart: chart as Spec["chart"] })} options={[{ value: "bar", label: "Bars" }, { value: "line", label: "Line" }, { value: "table", label: "Table only" }]} /></div>
            </>
          ) : <div className="flex flex-col gap-1.5"><Label htmlFor="b-cols">Columns</Label><Combo id="b-cols" multiple value={s.columns} options={options} onChange={(columns) => setS({ ...s, columns })} /></div>}
          <div className="flex flex-col gap-2">
            <Label>Filters</Label>
            {s.filters.map((f, i) => <div key={i} className="flex gap-1.5"><Choice label="Filter field" value={f.field} options={options} onChange={(x) => setS({ ...s, filters: s.filters.map((y, n) => (n === i ? { ...y, field: x } : y)) })} /><Input aria-label="Filter text" placeholder="contains" className="h-9 bg-card" value={f.value} onChange={(e) => setS({ ...s, filters: s.filters.map((y, n) => (n === i ? { ...y, value: e.target.value } : y)) })} /><Button size="icon" variant="ghost" aria-label="Remove filter" onClick={() => setS({ ...s, filters: s.filters.filter((_, n) => n !== i) })}><X /></Button></div>)}
            <Button size="sm" variant="outline" className="self-start" onClick={() => setS({ ...s, filters: [...s.filters, { field: options[0].value, value: "" }] })}><Plus />Filter</Button>
          </div>
        </div>
      </Panel>
      <Panel title={s.groupBy ? `${valueName} by ${nameOf(s.groupBy).toLowerCase()}` : set.name} hint={q.data && plural(q.data.total, "row")} flush action={
        <span className="no-print flex gap-2">
          <Button size="sm" variant="outline" disabled={!q.data?.rows.length} onClick={() => q.data && download(`report-${s.dataset}.csv`, csv([q.data.columns.map(nameOf), ...q.data.rows.map((r) => q.data!.columns.map((c) => r[c]))]))}><Download />CSV</Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer />PDF</Button>
          <FormButton size="sm" title="Save this report" columns={1} fields={[{ name: "name", label: "Name", required: true }, { name: "schedule", label: "Email it to me", type: "select", required: true, options: [{ value: "none", label: "Never" }, { value: "weekly", label: "Every week" }, { value: "monthly", label: "Every month" }] }]} initial={{ schedule: "none" }} onSubmit={(v) => save.mutateAsync({ id, name: v.name, schedule: v.schedule, spec: s })}><Save />Save</FormButton>
        </span>
      }>
        <Load q={q}>
          {(d) => (
            <>
              {s.groupBy && s.chart !== "table" && d.rows.length > 0 && <div className="px-5 pb-5">{s.chart === "bar" ? <RankBars fmt={(n) => cellText(n, valueType)} items={d.rows.slice(0, 20).map((r) => ({ name: String(r[s.groupBy] || "Not set"), value: Number(r.value) || 0 }))} /> : <Lines x="k" fmt={(n) => (valueType === "money" ? takaShort(n) : num(n))} data={d.rows.map((r) => ({ k: String(r[s.groupBy]), value: Number(r.value) || 0 })).sort((a, b) => a.k.localeCompare(b.k))} series={[{ key: "value", name: valueName }]} />}</div>}
              <DataTable<Record<string, unknown>> rows={d.rows} empty="No rows match" size={15} rowKey={(r) => JSON.stringify(r)} columns={d.columns.map((c) => ({ key: c, head: nameOf(c), right: ["number", "money"].includes(typeOf(c) ?? ""), cell: (r) => cellText(r[c], typeOf(c)), value: (r) => r[c] as string | number | null }))} />
            </>
          )}
        </Load>
      </Panel>
    </div>
  );
}

function Adoption() {
  const q = api.reports.adoption.useQuery();
  return (
    <Load q={q}>
      {(d) => !d ? <Panel><Empty title="Only people who see the whole company can open this" /></Panel> : (
        <>
          <Stats>
            <Stat icon={Clock} name="Time saved by the assistant" value={hours(d.minutes)} sub={`Estimate: ${d.perAction} minutes for each action`} tone="mint" />
            <Stat icon={Users} name="People using the assistant" value={d.people} sub="Last 12 weeks" tone="lavender" />
            <Stat icon={Users} name="Active people" value={d.activePeople} sub="Last 30 days" tone="sky" />
            <Stat icon={Clock} name="Steps done by automations" value={d.automated} tone="yellow" />
          </Stats>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Assistant actions each week"><Bars x="week" data={d.weekly.map((w) => ({ week: fmtShort(w.week), actions: w.actions }))} series={[{ key: "actions", name: "Actions" }]} /></Panel>
            <Panel title="Most used by the assistant">{!d.tools.length ? <Empty small title="No actions yet" /> : <RankBars items={d.tools.map((t) => ({ name: label(t.tool), value: t.count }))} />}</Panel>
            <Panel title="Changes in each module" className="lg:col-span-2"><RankBars items={d.modules.map((m) => ({ name: label(m.module), value: m.changes }))} /></Panel>
          </div>
        </>
      )}
    </Load>
  );
}

export default function ReportsPage() {
  const me = useMe();
  const saved = api.reports.saved.useQuery();
  const remove = api.reports.remove.useMutation();
  const [open, setOpen] = useState<{ id?: string; spec: Spec }>({ spec: EMPTY });
  return (
    <Page title="Reports" about="Company figures, plus reports you build yourself." actions={<Button variant="outline" onClick={() => window.print()}><Printer />Print or save PDF</Button>}>
      <PageTabs tabs={[
        { key: "insights", name: "Insights", body: <Insights /> },
        { key: "planning", name: "Planning", body: <Planning /> },
        { key: "builder", name: "Report builder", body: (
          <>
            {(saved.data?.length ?? 0) > 0 && <div className="no-print flex flex-wrap gap-2">{saved.data!.map((r) => <span key={r.id} className="flex items-center rounded-xl border bg-card pl-1 shadow-card"><Button size="sm" variant="ghost" aria-pressed={open.id === r.id} className={open.id === r.id ? "font-bold text-primary" : ""} onClick={() => setOpen({ id: r.id, spec: r.spec })}>{r.name}{r.schedule !== "none" && <Chip tone="sky">{label(r.schedule)}</Chip>}</Button><Confirm size="icon-sm" title="Delete this report?" body={r.name} onYes={() => { remove.mutate({ id: r.id }); if (open.id === r.id) setOpen({ spec: EMPTY }); }}><Trash2 /><span className="sr-only">Delete</span></Confirm></span>)}<Button size="sm" variant="ghost" onClick={() => setOpen({ spec: { ...EMPTY } })}><Plus />New report</Button></div>}
            <Builder key={open.id ?? "new"} id={open.id} start={open.spec} onSaved={() => undefined} />
          </>
        ) },
        { key: "adoption", name: "Platform use", show: me.role.scope === "all", body: <Adoption /> },
      ]} />
    </Page>
  );
}
