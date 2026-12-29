"use client";

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Gauge, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Lines } from "@/components/kit/charts";
import { Choice, SearchBox } from "@/components/kit/fields";
import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Facts, Load, Meter, Page, Panel } from "@/components/kit/page";
import { useParam } from "@/components/kit/use-new";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtMonthShort, monthOf, monthStart, today } from "@/lib/dates";
import { cn, label, num } from "@/lib/format";

type Kpi = Out["kpis"]["list"]["kpis"][number];
const show = (k: Pick<Kpi, "unit" | "kind">, n: number) => (k.kind === "qualitative" ? `${num(n)} of 5` : `${num(n)}${k.unit === "%" ? "%" : k.unit ? ` ${k.unit}` : ""}`);
const color = (score: number | null) => (score === null ? undefined : score >= 95 ? "var(--success)" : score >= 75 ? "var(--primary)" : "var(--destructive)");

/** Six points with no axes. The full chart opens in the dialog. */
function Spark({ k }: { k: Kpi }) {
  const v = k.values.slice(-6).map((x) => x.value);
  if (v.length < 2) return <div className="h-10" />;
  const [min, max] = [Math.min(...v), Math.max(...v)];
  const pts = v.map((y, i) => [4 + (i / (v.length - 1)) * 112, 34 - ((y - min) / (max - min || 1)) * 28] as const);
  return <svg viewBox="0 0 120 40" className="h-10 w-28" role="img" aria-label={`Last ${v.length} values: ${v.map((x) => num(x)).join(", ")}`}><polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--chart-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /><circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="3.500" fill="var(--chart-1)" /></svg>;
}

export default function KpisPage() {
  const [me, org] = [useMe(), useOrg()];
  const manage = me.can("performance.manage");
  const [open, setOpen] = useParam("kpi");
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const list = api.kpis.list.useQuery();
  const save = api.kpis.save.useMutation();
  const record = api.kpis.record.useMutation();
  const remove = api.kpis.remove.useMutation({ onSuccess: () => setOpen("") });
  const fields: Field[] = [
    { name: "name", label: "Name", required: true, wide: true }, { name: "source", label: "Value comes from", type: "select", none: "Typed in by the owner", options: list.data?.sources ?? [], hint: "Live sources update by themselves every day" }, { name: "kind", label: "Type", type: "select", required: true, options: [{ value: "quantitative", label: "A number" }, { value: "qualitative", label: "A rating from 1 to 5" }] },
    { name: "unit", label: "Unit" }, { name: "target", label: "Target", type: "number", required: true }, { name: "ownerId", label: "Owner", type: "person", required: true }, { name: "departmentId", label: "Department", type: "select", none: "Whole company", options: org.deptOptions },
    { name: "frequency", label: "Updated", type: "select", required: true, options: ["weekly", "monthly", "quarterly"].map((v) => ({ value: v, label: label(v) })) }, { name: "industryAverage", label: "Industry average", type: "number" }, { name: "alertBelow", label: "Alert when below", type: "number" }, { name: "alertAbove", label: "Alert when above", type: "number" },
    { name: "higherIsBetter", label: "Higher is better", type: "switch", wide: true }, { name: "description", label: "Details", type: "textarea", rows: 2 },
  ];
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, name: v.name, description: v.description, kind: v.kind, unit: v.unit, target: v.target, higherIsBetter: v.higherIsBetter, frequency: v.frequency, source: v.source || null, ownerId: v.ownerId, departmentId: v.departmentId || null, industryAverage: v.industryAverage ?? null, alertBelow: v.alertBelow ?? null, alertAbove: v.alertAbove ?? null });
  const log = (k: Kpi) => k.canEdit && !k.source && <FormButton size="sm" variant="secondary" title={`Record ${k.name}`} columns={1} fields={[{ name: "period", label: "For", type: "date", required: true }, { name: "value", label: k.kind === "qualitative" ? "Rating, 1 to 5" : `Value ${k.unit && `(${k.unit})`}`, type: "number", required: true }, { name: "note", label: "Note" }]} initial={{ period: monthStart(monthOf(today())) }} onSubmit={(v) => record.mutateAsync({ id: k.id, period: v.period, value: v.value, note: v.note })}>Record</FormButton>;
  return (
    <Page title="KPIs" about="The numbers each team watches, with targets and alerts." actions={manage && <FormButton wide title="New KPI" fields={fields} initial={{ kind: "quantitative", frequency: "monthly", higherIsBetter: true, unit: "%" }} onSubmit={send()}><Plus />New KPI</FormButton>}>
      <Load q={list}>
        {({ kpis }) => {
          const rows = kpis.filter((k) => (!dept || k.departmentId === dept) && k.name.toLowerCase().includes(q.toLowerCase()));
          const k = kpis.find((x) => x.id === open);
          return (
            <>
              <div className="flex flex-wrap gap-2"><SearchBox value={q} onChange={setQ} /><Choice label="Department" className="w-48" none="All departments" value={dept} options={org.deptOptions} onChange={setDept} /></div>
              {!rows.length && <Panel><Empty icon={Gauge} title="No KPIs here" /></Panel>}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {rows.map((x) => {
                  const change = x.last && x.previous ? x.last.value - x.previous.value : null;
                  return (
                    <article key={x.id} className={cn("flex flex-col rounded-2xl border bg-card p-5 shadow-card", x.alert && "border-destructive/50")}>
                      <div className="flex items-start justify-between gap-2"><button type="button" className="text-left text-sm font-semibold hover:underline" onClick={() => setOpen(x.id)}>{x.name}</button>{x.source ? <Chip tone="mint"><RefreshCw className="size-3" />Live</Chip> : <Chip>{label(x.frequency)}</Chip>}</div>
                      <p className="text-xs text-muted-foreground">{org.deptOf(x.departmentId) || "Whole company"}</p>
                      <div className="mt-3 flex items-end justify-between"><div><p className="text-2xl font-bold">{x.last ? show(x, x.last.value) : "No value"}</p>{change !== null && Math.abs(change) >= 0.05 && <p className={cn("flex items-center text-xs font-medium", change > 0 === x.higherIsBetter ? "text-success" : "text-destructive")}>{change > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{num(Math.abs(change))} since last time</p>}</div><Spark k={x} /></div>
                      <div className="mt-3"><div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>Target {show(x, x.target)}</span><span>{x.score ?? 0}%</span></div><Meter value={x.score ?? 0} tone={color(x.score)} /></div>
                      {x.alert && <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-destructive"><AlertTriangle className="size-3.5" />{x.alert === "below" ? `Below the alert line of ${show(x, x.alertBelow!)}` : `Above the alert line of ${show(x, x.alertAbove!)}`}</p>}
                      <div className="mt-4 flex items-center justify-between border-t pt-3"><Person id={x.ownerId} size="sm" sub={null} />{log(x)}</div>
                    </article>
                  );
                })}
              </div>
              {k && (
                <Modal open wide onClose={() => setOpen("")} title={k.name} about={k.description || undefined}>
                  <Lines height={240} x="period" fmt={(n) => show(k, n)} data={k.values.map((v) => ({ period: k.frequency === "weekly" ? fmtDay(v.period).slice(0, 6) : fmtMonthShort(monthOf(v.period)), value: v.value }))} series={[{ key: "value", name: k.name }]} target={{ value: k.target, name: "Target" }} />
                  <Facts columns={3} items={[["Now", k.last ? show(k, k.last.value) : "No value"], ["Target", show(k, k.target)], ["Industry average", k.industryAverage === null ? "" : show(k, k.industryAverage)], ["Other teams", k.teamAverage === null ? "No other team tracks this" : show(k, k.teamAverage)], ["Alert below", k.alertBelow === null ? "" : show(k, k.alertBelow)], ["Alert above", k.alertAbove === null ? "" : show(k, k.alertAbove)]]} />
                  {k.values.some((v) => v.note) && <ul className="flex flex-col gap-2 border-l pl-4 text-sm">{k.values.filter((v) => v.note).reverse().map((v) => <li key={v.id}><p>{v.note}</p><p className="text-xs text-muted-foreground">{fmtDay(v.period)}, {show(k, v.value)}</p></li>)}</ul>}
                  <div className="flex justify-between">{manage ? <Confirm title="Delete this KPI?" body={`${k.name} and all its values. This can't be undone.`} onYes={() => remove.mutate({ id: k.id })}><Trash2 />Delete</Confirm> : <span />}<span className="flex gap-2">{log(k)}{manage && <FormButton size="sm" variant="outline" wide title="Edit KPI" fields={fields} initial={k} onSubmit={send(k.id)}><Pencil />Edit</FormButton>}</span></div>
                </Modal>
              )}
            </>
          );
        }}
      </Load>
    </Page>
  );
}
