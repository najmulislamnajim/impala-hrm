"use client";

import { CalendarDays, CalendarPlus, Clock, Pencil, Plus, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { Decide } from "@/components/kit/decide";
import { FormButton, type Field, type Values } from "@/components/kit/form";
import { MonthGrid, MonthNav } from "@/components/kit/month-grid";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { useNew } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { fmtDay, fmtShort, monthEnd, monthOf, monthStart, today, weekday } from "@/lib/dates";
import { cn, num, plural } from "@/lib/format";
import { LeaveForm } from "./request";

type Request = Out["leave"]["requests"][number];
type LeaveType = Out["leave"]["types"][number];
const span = (r: { from: string; to: string }) => (r.from === r.to ? fmtDay(r.from) : `${fmtShort(r.from)} to ${fmtDay(r.to)}`);

function Mine({ requests, types }: { requests: Request[]; types: LeaveType[] }) {
  const me = useMe();
  const balances = api.leave.balances.useQuery({});
  const cancel = api.leave.cancel.useMutation();
  const typeOf = (id: string) => types.find((t) => t.id === id);
  return (
    <>
      <Load q={balances} rows={2}>
        {(all) => (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(all[me.id] ?? []).map((b) => (
              <div key={b.typeId} className="rounded-2xl border bg-card p-4 shadow-card">
                <Chip tone={typeOf(b.typeId)?.color}>{b.name}</Chip>
                <p className="mt-3 text-2xl font-bold tabular-nums">{num(b.left)}<span className="ml-1 text-sm font-medium text-muted-foreground">of {num(b.entitled)} days left</span></p>
                <Meter className="mt-2" value={b.entitled ? (b.left / b.entitled) * 100 : 0} />
                <p className="mt-2 text-xs text-muted-foreground">{num(b.used)} used{b.pending ? `, ${num(b.pending)} waiting` : ""}</p>
              </div>
            ))}
          </div>
        )}
      </Load>
      <Panel title="Your requests" flush>
        <DataTable rows={requests.filter((r) => r.employeeId === me.id)} empty="You have not asked for time off yet" columns={[
          { key: "type", head: "Type", cell: (r) => <Chip tone={typeOf(r.typeId)?.color}>{typeOf(r.typeId)?.name}</Chip>, value: (r) => typeOf(r.typeId)?.name },
          { key: "from", head: "Dates", cell: (r) => span(r), value: (r) => r.from },
          { key: "days", head: "Days", right: true, cell: (r) => num(r.days), value: (r) => r.days },
          { key: "reason", head: "Reason", cell: (r) => <span className="line-clamp-1 max-w-64">{r.reason}</span> },
          { key: "status", head: "Status", cell: (r) => <span className="flex items-center gap-2"><Status value={r.status} />{r.decisionNote && <span className="line-clamp-1 max-w-56 text-xs text-muted-foreground">{r.decisionNote}</span>}</span>, value: (r) => r.status },
          { key: "act", head: "", right: true, cell: (r) => (r.status === "pending" || (r.status === "approved" && r.from > today())) && <Confirm title="Cancel this request?" body={`${typeOf(r.typeId)?.name}, ${span(r)}`} yes="Cancel request" onYes={() => cancel.mutate({ id: r.id })}>Cancel</Confirm> },
        ]} />
      </Panel>
    </>
  );
}

function Approvals({ requests, types }: { requests: Request[]; types: LeaveType[] }) {
  const [me, org] = [useMe(), useOrg()];
  const decide = api.leave.decide.useMutation();
  const typeOf = (id: string) => types.find((t) => t.id === id);
  const waiting = requests.filter((r) => r.status === "pending" && r.employeeId !== me.id);
  return (
    <>
      {!waiting.length ? <Panel><Empty title="No requests are waiting" /></Panel> : (
        <div className="grid gap-4 md:grid-cols-2">
          {waiting.map((r) => (
            <Panel key={r.id}>
              <div className="flex items-start justify-between gap-3"><Person id={r.employeeId} link /><Chip tone={typeOf(r.typeId)?.color}>{typeOf(r.typeId)?.name}</Chip></div>
              <p className="mt-3 text-sm font-semibold">{span(r)}<span className="ml-2 font-normal text-muted-foreground">{r.halfDay ? "Half day" : plural(r.days, "day")}</span></p>
              {r.reason && <p className="mt-1 text-sm text-muted-foreground">{r.reason}</p>}
              {r.clashes.length > 0 && <p className="mt-2 rounded-lg bg-yellow px-2.5 py-1.5 text-xs text-yellow-ink">Same team away: {r.clashes.map((c) => `${org.nameOf(c.employeeId)} (${fmtShort(c.from)} to ${fmtShort(c.to)})`).join(", ")}</p>}
              <div className="mt-3 flex justify-end"><Decide onDecide={(v) => decide.mutateAsync({ id: r.id, ...v })} /></div>
            </Panel>
          ))}
        </div>
      )}
      <Panel title="All requests" flush>
        <DataTable file="time-off" rows={requests} search={(r) => `${org.nameOf(r.employeeId)} ${typeOf(r.typeId)?.name} ${r.reason}`} filters={[{ key: "status", name: "Any status", options: ["pending", "approved", "declined", "cancelled"].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), match: (r, v) => r.status === v }, { key: "type", name: "Any type", options: types.map((t) => ({ value: t.id, label: t.name })), match: (r, v) => r.typeId === v }]} columns={[
          { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} link />, value: (r) => org.nameOf(r.employeeId) },
          { key: "type", head: "Type", cell: (r) => <Chip tone={typeOf(r.typeId)?.color}>{typeOf(r.typeId)?.name}</Chip>, value: (r) => typeOf(r.typeId)?.name },
          { key: "from", head: "From", cell: (r) => fmtDay(r.from), value: (r) => r.from },
          { key: "to", head: "To", cell: (r) => fmtDay(r.to), value: (r) => r.to },
          { key: "days", head: "Days", right: true, cell: (r) => num(r.days), value: (r) => r.days },
          { key: "status", head: "Status", cell: (r) => <Status value={r.status} />, value: (r) => r.status },
        ]} />
      </Panel>
    </>
  );
}

function TeamCalendar({ types }: { types: LeaveType[] }) {
  const org = useOrg();
  const [month, setMonth] = useState(monthOf(today()));
  const away = api.leave.calendar.useQuery({ from: monthStart(month), to: monthEnd(month) });
  const holidays = api.leave.holidays.useQuery();
  return (
    <Panel title="Who is away" action={<MonthNav month={month} onChange={setMonth} />}>
      <MonthGrid month={month} cell={(d) => {
        const h = holidays.data?.find((x) => x.date === d);
        const here = away.data?.filter((a) => a.from <= d && a.to >= d) ?? [];
        return (
          <>
            {h && <span className="truncate rounded-md bg-ink px-1.5 py-0.5 font-medium text-ink-foreground" title={h.name}>{h.name}</span>}
            {!h && weekday(d) === 5 && <span className="text-muted-foreground">Weekend</span>}
            {here.slice(0, 3).map((a) => { const t = types.find((x) => x.id === a.typeId); return <span key={a.id} title={`${org.nameOf(a.employeeId)}${t ? `, ${t.name}` : ""}${a.status === "pending" ? ", waiting" : ""}`} className={cn("truncate rounded-md px-1.5 py-0.5 font-medium", tone(t?.color), a.status === "pending" && "opacity-60")}>{org.nameOf(a.employeeId)}</span>; })}
            {here.length > 3 && <span className="text-muted-foreground">+{here.length - 3} more</span>}
          </>
        );
      }} />
    </Panel>
  );
}

const TYPE_FIELDS: Field[] = [
  { name: "name", label: "Name", required: true }, { name: "color", label: "Colour", type: "color" },
  { name: "daysPerYear", label: "Days a year", type: "number", required: true }, { name: "daysPerYearFactory", label: "Days a year at plants", type: "number", hint: "Leave empty to use the same number" },
  { name: "gender", label: "Open to", type: "select", required: true, options: [{ value: "any", label: "Everyone" }, { value: "F", label: "Women" }, { value: "M", label: "Men" }] }, { name: "minServiceMonths", label: "After months of service", type: "number", required: true },
  { name: "maxPerRequest", label: "Most days in one request", type: "number" }, { name: "carryForward", label: "Days carried to next year", type: "number", required: true },
  { name: "paid", label: "Paid leave", type: "switch" }, { name: "countsHolidays", label: "Count weekends and holidays", type: "switch" }, { name: "active", label: "In use", type: "switch" },
  { name: "policy", label: "Policy text", type: "textarea" },
];
function Rules({ types }: { types: LeaveType[] }) {
  const holidays = api.leave.holidays.useQuery();
  const save = api.leave.saveType.useMutation();
  const adjust = api.leave.adjust.useMutation();
  const addDay = api.leave.saveHoliday.useMutation();
  const removeDay = api.leave.deleteHoliday.useMutation();
  const send = (id?: string) => (v: Values) => save.mutateAsync({ ...(v as Parameters<typeof save.mutateAsync>[0]), id });
  const start = { gender: "any", minServiceMonths: 0, carryForward: 0, paid: true, active: true, color: "sky" };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
      <Panel title="Leave types" flush action={<><FormButton size="sm" variant="outline" title="Adjust a balance" about="Add days, or take days away with a minus number." columns={1} fields={[{ name: "employeeId", label: "Person", type: "person", required: true }, { name: "typeId", label: "Type", type: "select", required: true, options: types.map((t) => ({ value: t.id, label: t.name })) }, { name: "days", label: "Days", type: "number", required: true }, { name: "note", label: "Reason", required: true }]} onSubmit={(v) => adjust.mutateAsync(v as Parameters<typeof adjust.mutateAsync>[0])}>Adjust a balance</FormButton><FormButton size="sm" title="New leave type" fields={TYPE_FIELDS} initial={start} onSubmit={send()}><Plus />Add type</FormButton></>}>
        <DataTable rows={types} columns={[
          { key: "name", head: "Type", cell: (t) => <Chip tone={t.color}>{t.name}</Chip>, value: (t) => t.name },
          { key: "days", head: "Days a year", right: true, cell: (t) => `${t.daysPerYear}${t.daysPerYearFactory ? ` / ${t.daysPerYearFactory} plant` : ""}`, value: (t) => t.daysPerYear },
          { key: "carry", head: "Carry over", right: true, cell: (t) => t.carryForward, value: (t) => t.carryForward },
          { key: "who", head: "Who", cell: (t) => (t.gender === "any" ? "Everyone" : t.gender === "F" ? "Women" : "Men") },
          { key: "on", head: "", cell: (t) => <Chip tone={t.active ? "mint" : "gray"}>{t.active ? (t.paid ? "Paid" : "Unpaid") : "Off"}</Chip> },
          { key: "edit", head: "", right: true, cell: (t) => <FormButton size="icon-sm" variant="ghost" title={`Edit ${t.name}`} fields={TYPE_FIELDS} initial={t} onSubmit={send(t.id)}><Pencil /><span className="sr-only">Edit</span></FormButton> },
        ]} />
      </Panel>
      <Panel title="Holidays" action={<FormButton size="sm" variant="secondary" title="Add a holiday" columns={1} fields={[{ name: "name", label: "Name", required: true }, { name: "date", label: "Date", type: "date", required: true }, { name: "moon", label: "Date depends on the moon", type: "switch" }]} onSubmit={(v) => addDay.mutateAsync(v as Parameters<typeof addDay.mutateAsync>[0])}><Plus />Add</FormButton>}>
        <ul className="thin-scroll flex max-h-[30rem] flex-col divide-y overflow-y-auto text-sm">
          {holidays.data?.map((h) => <li key={h.id} className={cn("flex items-center justify-between gap-2 py-2", h.date < today() && "text-muted-foreground")}><span><span className="block font-medium">{h.name}</span><span className="text-xs text-muted-foreground">{fmtDay(h.date)}{h.moon && ", moon sighting"}</span></span><Confirm size="icon-sm" title="Remove this holiday?" body={`${h.name}, ${fmtDay(h.date)}`} yes="Remove" onYes={() => removeDay.mutate({ id: h.id })}><Trash2 /><span className="sr-only">Remove</span></Confirm></li>)}
        </ul>
      </Panel>
    </div>
  );
}

export default function TimeOffPage() {
  const me = useMe();
  const [open, setOpen] = useNew();
  const requests = api.leave.requests.useQuery({});
  const types = api.leave.types.useQuery();
  const list = requests.data ?? [];
  const team = me.role.scope !== "self";
  const waiting = list.filter((r) => r.status === "pending" && r.employeeId !== me.id).length;
  const now = today();
  return (
    <Page title="Time off" about="Leave, holidays and who is away." actions={<Button onClick={() => setOpen(true)}><CalendarPlus />Ask for time off</Button>}>
      {team && (
        <Stats>
          <Stat icon={Clock} name="Waiting for a decision" value={waiting} tone="yellow" />
          <Stat icon={Users} name="Off today" value={list.filter((r) => r.status === "approved" && r.from <= now && r.to >= now).length} tone="sky" />
          <Stat icon={CalendarDays} name="Coming up" value={list.filter((r) => r.status === "approved" && r.from > now).length} tone="mint" />
          <Stat icon={CalendarDays} name="Days taken this year" value={num(list.filter((r) => r.status === "approved" && r.from.slice(0, 4) === now.slice(0, 4)).reduce((a, r) => a + r.days, 0))} tone="lavender" />
        </Stats>
      )}
      <Load q={types}>
        {(t) => <PageTabs tabs={[{ key: "mine", name: "My time off", body: <Mine requests={list} types={t} /> }, { key: "approvals", name: "Team requests", count: waiting, show: team, body: <Approvals requests={list} types={t} /> }, { key: "calendar", name: "Calendar", body: <TeamCalendar types={t} /> }, { key: "rules", name: "Policies and holidays", show: me.can("leave.manage"), body: <Rules types={t} /> }]} />}
      </Load>
      <LeaveForm open={open} onClose={() => setOpen(false)} />
    </Page>
  );
}
