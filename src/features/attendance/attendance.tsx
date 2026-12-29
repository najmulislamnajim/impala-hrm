"use client";

import { AlarmClock, CalendarX, Check, Clock, MapPin, MapPinOff, Plus, UserCheck, Users } from "lucide-react";
import { useState } from "react";
import { Decide } from "@/components/kit/decide";
import { DatePick, PeoplePick } from "@/components/kit/fields";
import { FormButton } from "@/components/kit/form";
import { MonthGrid, MonthNav } from "@/components/kit/month-grid";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Empty, Load, Page, PageTabs, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { Button } from "@/components/ui/button";
import { api, type Out } from "@/lib/api";
import { fmtClock, fmtDateTime, fmtDay, fmtTime, monthOf, today } from "@/lib/dates";
import { hours, label, plural } from "@/lib/format";
import { ClockCard } from "./clock";

type Row = Out["attendance"]["board"][number];
const STATE: Record<Row["state"], [string, string]> = { working: ["At work", "mint"], finished: ["Finished", "sky"], leave: ["On leave", "lavender"], absent: ["Absent", "pink"], off: ["Day off", "gray"], not_in: ["Not in", "yellow"] };
const CELL: Record<string, string> = { present: "mint", late: "yellow", absent: "pink", leave: "lavender", holiday: "sky", off: "gray" };

function Board() {
  const [date, setDate] = useState(today());
  const org = useOrg();
  const board = api.attendance.board.useQuery({ date }, { refetchInterval: 60_000 });
  return (
    <Load q={board}>
      {(rows) => {
        const n = (f: (r: Row) => boolean) => rows.filter(f).length;
        return (
          <>
            <Stats>
              <Stat icon={UserCheck} name="Came in" value={n((r) => Boolean(r.inAt))} sub={`${n((r) => r.state === "working")} at work now`} tone="mint" />
              <Stat icon={AlarmClock} name="Late" value={n((r) => r.late > 0)} tone="yellow" />
              <Stat icon={Users} name="On leave or day off" value={n((r) => r.state === "leave" || r.state === "off")} tone="sky" />
              <Stat icon={CalendarX} name="Absent or not in" value={n((r) => r.state === "absent" || r.state === "not_in")} tone="pink" />
            </Stats>
            <Panel title={date === today() ? "Today" : fmtDay(date)} flush action={<div className="w-44"><DatePick label="Day" value={date} max={today()} onChange={setDate} /></div>}>
              <DataTable rowKey={(r) => r.employeeId} rows={rows} file={`attendance-${date}`} search={(r) => `${org.nameOf(r.employeeId)} ${org.person(r.employeeId)?.code}`} filters={[{ key: "state", name: "Any status", options: Object.entries(STATE).map(([value, [l]]) => ({ value, label: l })), match: (r, v) => r.state === v }, { key: "site", name: "Any site", options: org.siteOptions, match: (r, v) => org.person(r.employeeId)?.siteId === v }]} columns={[
                { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} link />, value: (r) => org.nameOf(r.employeeId) },
                { key: "state", head: "Status", cell: (r) => <span className="flex gap-1.5"><Chip tone={STATE[r.state][1]}>{r.leave ?? STATE[r.state][0]}</Chip>{r.late > 0 && <Chip tone="yellow">{r.late} min late</Chip>}</span>, value: (r) => STATE[r.state][0] },
                { key: "in", head: "In", cell: (r) => fmtTime(r.inAt), value: (r) => fmtTime(r.inAt) },
                { key: "out", head: "Out", cell: (r) => fmtTime(r.outAt), value: (r) => fmtTime(r.outAt) },
                { key: "worked", head: "Worked", right: true, cell: (r) => (r.workedMin ? hours(r.workedMin) : ""), value: (r) => r.workedMin },
                { key: "place", head: "Place", cell: (r) => r.method && <span className="flex items-center gap-1 text-xs text-muted-foreground">{r.onSite === false ? <MapPinOff className="size-3.5 text-destructive" /> : <MapPin className="size-3.5" />}{r.onSite === false ? "Away from site" : r.onSite ? "On site" : label(r.method)}</span>, value: (r) => (r.onSite === false ? "Away from site" : (r.method ?? "")) },
              ]} />
            </Panel>
          </>
        );
      }}
    </Load>
  );
}

function MyMonth({ team }: { team: boolean }) {
  const [month, setMonth] = useState(monthOf(today()));
  const [who, setWho] = useState<string[]>([]);
  const data = api.attendance.month.useQuery({ month, employeeId: who[0] });
  return (
    <Panel title="Attendance calendar" action={<>{team && <div className="w-56"><PeoplePick label="Person" placeholder="You" value={who} onChange={setWho} /></div>}<MonthNav month={month} onChange={setMonth} /></>}>
      <Load q={data}>
        {({ cells, totals }) => (
          <>
            <div className="mb-4 flex flex-wrap gap-2"><Chip tone="mint">{plural(totals.present, "day")} at work</Chip><Chip tone="yellow">{totals.late} late</Chip><Chip tone="pink">{totals.absent} absent</Chip><Chip tone="lavender">{totals.leave} on leave</Chip><Chip>{hours(totals.workedMin)} worked</Chip></div>
            <MonthGrid month={month} cell={(d) => { const c = cells.find((x) => x.date === d); return c && c.state !== "none" && <><span className={`truncate rounded-md px-1.5 py-0.5 font-medium ${tone(CELL[c.state])}`}>{c.note || label(c.state)}</span>{c.inAt && <span className="text-muted-foreground tabular-nums">{fmtTime(c.inAt)}{c.outAt && ` - ${fmtTime(c.outAt)}`}</span>}</>; }} />
          </>
        )}
      </Load>
    </Panel>
  );
}

function Requests() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.attendance.requests.useQuery();
  const correction = api.attendance.decideCorrection.useMutation();
  const overtime = api.attendance.decideOvertime.useMutation();
  const canDecide = me.can("attendance.approve");
  return (
    <Load q={q}>
      {({ corrections, overtime: ot, dailyLimit }) => (
        <>
          <Panel title="Attendance corrections" flush>
            <DataTable rows={corrections} search={(r) => `${org.nameOf(r.employeeId)} ${r.reason}`} empty="No corrections" size={8} columns={[
              { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} />, value: (r) => org.nameOf(r.employeeId) },
              { key: "date", head: "Day", cell: (r) => fmtDay(r.date), value: (r) => r.date },
              { key: "time", head: "Should be", cell: (r) => [r.inTime && `In ${fmtClock(r.inTime)}`, r.outTime && `Out ${fmtClock(r.outTime)}`].filter(Boolean).join(", ") },
              { key: "reason", head: "Reason", cell: (r) => <span className="line-clamp-2 max-w-72 whitespace-normal">{r.reason}</span> },
              { key: "status", head: "Status", cell: (r) => <Status value={r.status} />, value: (r) => r.status },
              { key: "act", head: "", right: true, cell: (r) => canDecide && r.status === "pending" && r.employeeId !== me.id && <Decide onDecide={(v) => correction.mutateAsync({ id: r.id, ...v })} /> },
            ]} />
          </Panel>
          <Panel title="Overtime" hint={`The daily limit is ${dailyLimit} hours`} flush>
            <DataTable rows={ot} search={(r) => `${org.nameOf(r.employeeId)} ${r.reason}`} empty="No overtime requests" size={8} file="overtime" columns={[
              { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} />, value: (r) => org.nameOf(r.employeeId) },
              { key: "date", head: "Day", cell: (r) => fmtDay(r.date), value: (r) => r.date },
              { key: "hours", head: "Hours", right: true, cell: (r) => <span className={r.hours > dailyLimit ? "font-semibold text-destructive" : ""}>{r.hours}{r.hours > dailyLimit && ", over the limit"}</span>, value: (r) => r.hours },
              { key: "reason", head: "Reason", cell: (r) => <span className="line-clamp-2 max-w-72 whitespace-normal">{r.reason}</span> },
              { key: "status", head: "Status", cell: (r) => <span className="flex gap-1.5"><Status value={r.status} />{r.autoApproved && <Chip tone="lavender">By rule</Chip>}</span>, value: (r) => r.status },
              { key: "act", head: "", right: true, cell: (r) => canDecide && r.status === "pending" && r.employeeId !== me.id && <Decide onDecide={(v) => overtime.mutateAsync({ id: r.id, ...v })} /> },
            ]} />
          </Panel>
        </>
      )}
    </Load>
  );
}

function Late() {
  const [me, org] = [useMe(), useOrg()];
  const q = api.attendance.lateList.useQuery();
  const review = api.attendance.reviewLate.useMutation();
  return (
    <Panel title="Late arrivals" hint="Last 30 days. An excused day counts as on time." flush>
      <Load q={q}>
        {(rows) => (
          <DataTable rows={rows} search={(r) => org.nameOf(r.employeeId)} filters={[{ key: "r", name: "Any review", options: [{ value: "none", label: "Not reviewed" }, { value: "excused", label: "Excused" }, { value: "confirmed", label: "Confirmed" }], match: (r, v) => (r.lateReviewed ?? "none") === v }]} empty="Nobody was late" columns={[
            { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} link />, value: (r) => org.nameOf(r.employeeId) },
            { key: "date", head: "Day", cell: (r) => fmtDay(r.date), value: (r) => r.date },
            { key: "in", head: "Came in", cell: (r) => fmtTime(r.inAt) },
            { key: "late", head: "Late by", right: true, cell: (r) => `${r.lateMin} min`, value: (r) => r.lateMin },
            { key: "act", head: "", right: true, cell: (r) => r.lateReviewed ? <Status value={r.lateReviewed} name={r.lateReviewed === "excused" ? "Excused" : "Confirmed late"} /> : r.employeeId !== me.id && <span className="inline-flex gap-1.5"><Button size="sm" variant="secondary" disabled={review.isPending} onClick={() => review.mutate({ id: r.id, result: "excused" })}><Check />Excuse</Button><Button size="sm" variant="ghost" disabled={review.isPending} onClick={() => review.mutate({ id: r.id, result: "confirmed" })}>Confirm late</Button></span> },
          ]} />
        )}
      </Load>
    </Panel>
  );
}

function Log() {
  const org = useOrg();
  const q = api.attendance.log.useQuery();
  return (
    <Panel title="Activity log" hint="The last 200 entries" flush>
      <Load q={q}>
        {(rows) => !rows.length ? <Empty title="No activity yet" /> : (
          <DataTable rows={rows} file="attendance-log" size={20} search={(r) => `${org.nameOf(r.employeeId)} ${r.type} ${r.detail}`} columns={[
            { key: "at", head: "Time", cell: (r) => fmtDateTime(r.at), value: (r) => r.at.toISOString() },
            { key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} sub={null} size="sm" />, value: (r) => org.nameOf(r.employeeId) },
            { key: "type", head: "Event", cell: (r) => r.type, value: (r) => r.type },
            { key: "detail", head: "Details", cell: (r) => r.detail, value: (r) => r.detail },
          ]} />
        )}
      </Load>
    </Panel>
  );
}

export default function AttendancePage() {
  const me = useMe();
  const team = me.role.scope !== "self";
  const correct = api.attendance.requestCorrection.useMutation();
  const overtime = api.attendance.requestOvertime.useMutation();
  const requests = api.attendance.requests.useQuery();
  const waiting = [...(requests.data?.corrections ?? []), ...(requests.data?.overtime ?? [])].filter((r) => r.status === "pending" && r.employeeId !== me.id).length;
  return (
    <Page title="Attendance" about="Clock in, see who is at work, and fix mistakes." actions={
      <>
        <FormButton variant="outline" title="Ask for overtime" submit="Send request" columns={1} fields={[{ name: "date", label: "Day", type: "date", required: true }, { name: "hours", label: "Hours", type: "number", required: true }, { name: "reason", label: "Reason", type: "textarea", required: true }]} initial={{ date: today() }} onSubmit={(v) => overtime.mutateAsync(v as Parameters<typeof overtime.mutateAsync>[0])}><Clock />Overtime</FormButton>
        <FormButton title="Correct a day" about="Your manager checks this before your record changes." submit="Send request" fields={[{ name: "date", label: "Day", type: "date", required: true, wide: true }, { name: "inTime", label: "Clock-in time", type: "time" }, { name: "outTime", label: "Clock-out time", type: "time" }, { name: "reason", label: "What happened", type: "textarea", required: true }]} onSubmit={(v) => correct.mutateAsync({ date: v.date, inTime: v.inTime || null, outTime: v.outTime || null, reason: v.reason })}><Plus />Correct a day</FormButton>
      </>
    }>
      <PageTabs tabs={[
        { key: "today", name: "Who is in", show: team, body: <Board /> },
        { key: "mine", name: "My calendar", body: <div className="grid items-start gap-5 lg:grid-cols-[18rem_1fr]"><ClockCard /><MyMonth team={team} /></div> },
        { key: "requests", name: "Requests", count: waiting, body: <Requests /> },
        { key: "late", name: "Late arrivals", show: team && me.can("attendance.approve"), body: <Late /> },
        { key: "log", name: "Activity log", body: <Log /> },
      ]} />
    </Page>
  );
}
