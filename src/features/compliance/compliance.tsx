"use client";

import { CheckCircle2, Pencil, Plus, XCircle } from "lucide-react";
import { useState } from "react";
import { Choice, DatePick, PeoplePick } from "@/components/kit/fields";
import { FormButton, type Field } from "@/components/kit/form";
import { useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { addDays, fmtDay, today } from "@/lib/dates";
import { cn, num, plural, taka } from "@/lib/format";

const Line = ({ name, note, value, strong, faded }: { name: string; note?: string; value: string; strong?: boolean; faded?: boolean }) => <li className={cn("flex justify-between gap-4 border-b py-2 last:border-0", strong && "text-base font-bold", faded && "text-muted-foreground line-through decoration-1")}><span>{name}{note && <span className="block text-xs font-normal text-muted-foreground">{note}</span>}</span><span className="tabular-nums">{value}</span></li>;

function Settlement() {
  const [f, set] = useState({ employeeId: "", end: today(), kind: "resign" as "resign" | "retrench" });
  const q = api.compliance.settlement.useQuery(f, { enabled: Boolean(f.employeeId && f.end), retry: false });
  return (
    <Panel title="Final settlement" hint="Service benefit or gratuity, plus pay for unused earned leave">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5"><Label htmlFor="s-who">Person</Label><PeoplePick id="s-who" value={f.employeeId ? [f.employeeId] : []} onChange={(v) => set({ ...f, employeeId: v[0] ?? "" })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="s-end">Last day</Label><DatePick id="s-end" value={f.end} onChange={(end) => set({ ...f, end })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="s-kind">Why</Label><Choice id="s-kind" value={f.kind} onChange={(kind) => set({ ...f, kind: kind as typeof f.kind })} options={[{ value: "resign", label: "Resigns" }, { value: "retrench", label: "Company ends the job" }]} /></div>
      </div>
      {q.error && <p role="alert" className="mt-4 text-sm text-destructive">{q.error.message}</p>}
      {!f.employeeId ? <Empty small title="Choose a person" /> : q.data && (
        <ul className="mt-4 text-sm">
          <Line name="Service" value={`${plural(q.data.years, "year")}, ${plural(q.data.months, "month")}`} />
          <Line name="One day of basic pay" value={taka(q.data.daily)} />
          <Line name="Service benefit" note={`${q.data.serviceDays} days for each full year`} value={taka(q.data.service)} faded={q.data.useGratuity} />
          <Line name="Gratuity" note={`${q.data.gratuityDays} days for each of ${plural(q.data.gratuityYears, "year")}`} value={taka(q.data.gratuity)} faded={!q.data.useGratuity} />
          <Line name="Unused earned leave" note={plural(q.data.earnedLeft, "day")} value={taka(q.data.leavePay)} />
          <Line name="To pay" value={taka(q.data.total)} strong />
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Check the result with your lawyer before you pay. Rates come from Admin settings.</p>
    </Panel>
  );
}
function Maternity() {
  const org = useOrg();
  const [f, set] = useState({ employeeId: "", due: addDays(today(), 90) });
  const q = api.compliance.maternity.useQuery(f, { enabled: Boolean(f.employeeId && f.due), retry: false });
  return (
    <Panel title="Maternity benefit" hint="120 days, half before and half after the birth">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5"><Label htmlFor="m-who">Person</Label><PeoplePick id="m-who" value={f.employeeId ? [f.employeeId] : []} onChange={(v) => set({ ...f, employeeId: v[0] ?? "" })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="m-due">Due date</Label><DatePick id="m-due" value={f.due} onChange={(due) => set({ ...f, due })} /></div>
      </div>
      {q.error && <p role="alert" className="mt-4 text-sm text-destructive">{q.error.message}</p>}
      {!f.employeeId ? <Empty small title="Choose a person" /> : q.data && (
        <>
          {!q.data.eligible && <p className="mt-4 rounded-lg bg-yellow px-3 py-2 text-sm text-yellow-ink">{org.nameOf(f.employeeId)} will have less than 6 months of service on the due date, so paid leave may not apply.</p>}
          <ul className="mt-4 text-sm">
            <Line name="Leave" value={`${fmtDay(q.data.from)} to ${fmtDay(q.data.to)}`} />
            <Line name="Average daily pay" value={taka(q.data.daily)} />
            <Line name="Paid before the birth" value={taka(q.data.half)} />
            <Line name="Paid after the birth" value={taka(q.data.total - q.data.half)} />
            <Line name="Total" value={taka(q.data.total)} strong />
          </ul>
        </>
      )}
    </Panel>
  );
}

export default function CompliancePage() {
  const org = useOrg();
  const q = api.compliance.overview.useQuery();
  const save = api.compliance.saveLicence.useMutation();
  const fields: Field[] = [{ name: "name", label: "Licence", required: true }, { name: "siteId", label: "Site", type: "select", none: "Whole company", options: org.siteOptions }, { name: "expiresOn", label: "Valid until", type: "date", required: true }, { name: "note", label: "Note" }];
  const send = (id?: string) => (v: Record<string, unknown>) => save.mutateAsync({ id, name: String(v.name), siteId: (v.siteId as string) || null, expiresOn: String(v.expiresOn), note: String(v.note) });
  return (
    <Page title="Compliance" about="Bangladesh labour-law checks, licences and end-of-service sums.">
      <Load q={q}>
        {({ checks, licences }) => {
          const good = checks.filter((c) => c.ok).length;
          return (
            <PageTabs tabs={[
              { key: "checks", name: "Health check", count: checks.length - good, body: (
                <Panel title={`${good} of ${checks.length} checks pass`} hint={`${num((good / checks.length) * 100, 0)}% healthy, checked just now`}>
                  <ul className="divide-y">{checks.map((c) => <li key={c.title} className="flex gap-3 py-3">{c.ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />}<div><p className="text-sm font-semibold">{c.title}</p><p className="text-xs text-muted-foreground">{c.rule}</p><p className={cn("mt-1 text-sm", !c.ok && "text-destructive")}>{c.detail}</p></div></li>)}</ul>
                </Panel>
              ) },
              { key: "licences", name: "Licences", count: licences.filter((l) => l.expiresOn < addDays(today(), 60)).length, body: (
                <Panel title="Licences and permits" flush action={<FormButton size="sm" title="Add a licence" fields={fields} onSubmit={send()}><Plus />Add</FormButton>}>
                  <DataTable rows={licences} file="licences" columns={[
                    { key: "name", head: "Licence", cell: (l) => <span className="font-medium">{l.name}</span>, value: (l) => l.name },
                    { key: "site", head: "Site", cell: (l) => org.siteOf(l.siteId) || "Whole company", value: (l) => org.siteOf(l.siteId) },
                    { key: "end", head: "Valid until", cell: (l) => fmtDay(l.expiresOn), value: (l) => l.expiresOn },
                    { key: "state", head: "", cell: (l) => <Chip tone={l.expiresOn < today() ? "pink" : l.expiresOn < addDays(today(), 60) ? "yellow" : "mint"}>{l.expiresOn < today() ? "Expired" : l.expiresOn < addDays(today(), 60) ? "Renew soon" : "In date"}</Chip> },
                    { key: "note", head: "Note", cell: (l) => <span className="text-muted-foreground">{l.note}</span> },
                    { key: "act", head: "", right: true, cell: (l) => <FormButton size="icon-sm" variant="ghost" title={l.name} fields={fields} initial={l} onSubmit={send(l.id)}><Pencil /><span className="sr-only">Edit</span></FormButton> },
                  ]} />
                </Panel>
              ) },
              { key: "sums", name: "Calculators", body: <div className="grid items-start gap-5 lg:grid-cols-2"><Settlement /><Maternity /></div> },
            ]} />
          );
        }}
      </Load>
    </Page>
  );
}
