"use client";

import { CalendarPlus, Check, Copy, ExternalLink, Pencil, Plus, Rss, Video, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormButton, FormModal, Modal, type Field, type Values } from "@/components/kit/form";
import { MonthGrid, MonthNav } from "@/components/kit/month-grid";
import { Faces, Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { tone } from "@/components/kit/tone";
import { useNew, useParam } from "@/components/kit/use-new";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { ago, dayOf, fmtDateTime, fmtShort, fmtTime, monthOf, timeOf, today } from "@/lib/dates";
import { cn, plural } from "@/lib/format";

type Meeting = Out["meetings"]["list"]["meetings"][number];
const PLACES = [{ value: "in_person", label: "In person" }, { value: "meet", label: "Google Meet" }, { value: "teams", label: "Microsoft Teams" }];
const REPEAT = [{ value: "0", label: "Does not repeat" }, { value: "7", label: "Every week" }, { value: "14", label: "Every 2 weeks" }, { value: "30", label: "Every month" }];
const meetingValues = (v: Values) => ({ title: v.title, participantIds: v.participantIds, date: v.date, time: v.time, durationMin: Number(v.durationMin), repeatDays: Number(v.repeatDays), provider: v.provider, joinUrl: v.joinUrl, questions: v.questions });

function Notes({ m, onClose, fields }: { m: Meeting; onClose: () => void; fields: Field[] }) {
  const [me, org] = [useMe(), useOrg()];
  const [notes, setNotes] = useState(m.notes);
  const [agenda, setAgenda] = useState(m.agenda);
  const saveNotes = api.meetings.saveNotes.useMutation();
  const save = api.meetings.save.useMutation();
  const add = api.meetings.addAction.useMutation();
  const toggle = api.meetings.toggleAction.useMutation();
  const copy = api.meetings.duplicate.useMutation();
  const cancel = api.meetings.cancel.useMutation({ onSuccess: onClose });
  const people = [m.hostId, ...m.participantIds];
  const host = m.hostId === me.id;
  const send = (complete: boolean) => saveNotes.mutate({ id: m.id, notes, agenda, complete }, { onSuccess: () => complete && onClose() });
  return (
    <Modal open wide onClose={onClose} title={m.title} about={`${fmtDateTime(m.startsAt)}, ${m.durationMin} minutes`}>
      <div className="flex flex-wrap items-center gap-3"><Faces ids={people} /><span className="text-sm text-muted-foreground">{people.map(org.nameOf).join(", ")}</span><Status value={m.status} />{m.joinUrl && <Button size="sm" variant="secondary" asChild><a href={m.joinUrl} target="_blank" rel="noreferrer"><Video />Join<ExternalLink /></a></Button>}</div>
      {agenda.length > 0 && <div className="flex flex-col gap-3">{agenda.map((a, i) => <div key={i} className="flex flex-col gap-1.5"><Label htmlFor={`a${i}`}>{a.q}</Label><Textarea id={`a${i}`} rows={2} className="bg-card" value={a.a} onChange={(e) => setAgenda(agenda.map((x, n) => (n === i ? { ...x, a: e.target.value } : x)))} /></div>)}</div>}
      <div className="flex flex-col gap-1.5"><Label htmlFor="notes">Shared notes</Label><Textarea id="notes" rows={4} className="bg-card" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Everyone in this meeting can read these" /></div>
      <div>
        <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Actions</h3><FormButton size="sm" variant="outline" title="Add an action" about="It also goes on their task list." columns={1} fields={[{ name: "text", label: "What to do", required: true }, { name: "ownerId", label: "Who", type: "select", required: true, options: people.map((p) => ({ value: p, label: org.nameOf(p) })) }, { name: "dueOn", label: "Due", type: "date" }]} onSubmit={(v) => add.mutateAsync({ meetingId: m.id, text: v.text, ownerId: v.ownerId, dueOn: v.dueOn || null })}><Plus />Action</FormButton></div>
        {!m.actions.length ? <p className="text-sm text-muted-foreground">No actions yet.</p> : <ul className="divide-y rounded-xl border">{m.actions.map((a) => <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm"><Checkbox aria-label={a.text} checked={a.done} onCheckedChange={(v) => toggle.mutate({ id: a.id, done: v === true })} /><span className={cn("flex-1", a.done && "text-muted-foreground line-through")}>{a.text}</span><span className="text-xs text-muted-foreground">{org.nameOf(a.ownerId)}{a.dueOn && `, ${fmtShort(a.dueOn)}`}</span></li>)}</ul>}
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
        <span className="flex gap-1">{host && <><Button size="sm" variant="ghost" onClick={() => copy.mutate({ id: m.id })}><Copy />Copy to next week</Button>{m.status === "scheduled" && <><FormButton size="sm" variant="ghost" title="Change meeting" fields={fields} initial={{ ...m, date: dayOf(m.startsAt), time: timeOf(m.startsAt), durationMin: String(m.durationMin), repeatDays: String(m.repeatDays), questions: m.agenda.map((a) => a.q) }} onSubmit={(v) => save.mutateAsync({ id: m.id, ...meetingValues(v) })}><Pencil />Change</FormButton><Confirm title="Cancel this meeting?" body={m.title} yes="Cancel meeting" onYes={() => cancel.mutate({ id: m.id })}><X />Cancel</Confirm></>}</>}</span>
        <span className="flex gap-2"><Button variant="outline" disabled={saveNotes.isPending} onClick={() => send(false)}>Save notes</Button>{m.status === "scheduled" && <Button disabled={saveNotes.isPending} onClick={() => send(true)}><Check />Finish meeting</Button>}</span>
      </div>
    </Modal>
  );
}

export default function MeetingsPage() {
  const [me, org] = [useMe(), useOrg()];
  const [adding, setAdding] = useNew();
  const [open, setOpen] = useParam("meeting");
  const [month, setMonth] = useState(monthOf(today()));
  const [withId, setWith] = useState("");
  const q = api.meetings.list.useQuery();
  const link = api.meetings.calendarLink.useQuery();
  const save = api.meetings.save.useMutation({ onSuccess: (r) => { if ("needsLink" in r && r.needsLink) toast.info("No calendar account is connected, so add the meeting link yourself."); } });
  const saveTemplate = api.meetings.saveTemplate.useMutation();
  const templates = q.data?.templates ?? [];
  const lead = me.can("performance.team", "performance.manage");
  const fields: Field[] = [
    { name: "title", label: "Title", required: true, wide: true }, { name: "participantIds", label: "With", type: "people", required: true, wide: true }, { name: "date", label: "Day", type: "date", required: true }, { name: "time", label: "Time", type: "time", required: true },
    { name: "durationMin", label: "Length", type: "select", required: true, options: [15, 30, 45, 60, 90].map((n) => ({ value: String(n), label: `${n} minutes` })) }, { name: "repeatDays", label: "Repeat", type: "select", required: true, options: REPEAT },
    { name: "provider", label: "Where", type: "select", required: true, options: PLACES }, { name: "joinUrl", label: "Meeting link", type: "url", hint: "Leave empty to make one when a calendar is connected", show: (v) => v.provider !== "in_person" },
    { name: "questions", label: "Talking points", type: "tags" },
  ];
  const plan = (id = "") => { setWith(id); setAdding(true); };
  const template: Field[] = [{ name: "name", label: "Name", required: true, wide: true }, { name: "questions", label: "Questions, one on each line", type: "textarea", rows: 8, required: true }];
  const sendTemplate = (id?: string) => (v: Values) => saveTemplate.mutateAsync({ id, name: v.name, kind: "one_on_one", questions: String(v.questions).split("\n").map((s) => s.trim()).filter(Boolean) });
  return (
    <Page title="1:1s" about="Regular talks with shared notes and actions." actions={<><Button variant="outline" disabled={!link.data} onClick={() => { navigator.clipboard.writeText(`${window.location.origin}${link.data}`).then(() => toast.success("Calendar link copied. Add it to Google Calendar or Outlook."), () => toast.error("Could not copy the link.")); }}><Rss />Calendar link</Button><Button onClick={() => plan()}><CalendarPlus />Plan a 1:1</Button></>}>
      <Load q={q}>
        {({ meetings, team }) => {
          const next = meetings.filter((m) => m.status === "scheduled").sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
          const m = meetings.find((x) => x.id === open);
          const todo = meetings.flatMap((x) => x.actions.filter((a) => !a.done).map((a) => ({ ...a, title: x.title })));
          return (
            <>
              <PageTabs tabs={[
                { key: "next", name: "Coming up", body: (
                  <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
                    <Panel title="Planned meetings">{!next.length ? <Empty title="Nothing planned" action={<Button size="sm" onClick={() => plan()}>Plan a 1:1</Button>} /> : <ul className="divide-y">{next.map((x) => <li key={x.id}><button type="button" onClick={() => setOpen(x.id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-4 rounded-xl px-2 py-3 text-left hover:bg-secondary"><span className="w-14 shrink-0 rounded-xl bg-lavender py-1.5 text-center text-lavender-ink"><span className="block text-lg leading-none font-bold">{Number(dayOf(x.startsAt).slice(8))}</span><span className="text-[11px]">{fmtShort(dayOf(x.startsAt)).split(" ")[1]}</span></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{x.title}</span><span className="text-xs text-muted-foreground">{fmtTime(x.startsAt)}, {x.durationMin} min, {PLACES.find((p) => p.value === x.provider)?.label}</span></span><Faces ids={[x.hostId, ...x.participantIds]} />{x.startsAt.getTime() < Date.parse(today()) && <Chip tone="yellow">Not finished</Chip>}</button></li>)}</ul>}</Panel>
                    <Panel title="Open actions">{!todo.length ? <Empty small title="No open actions" /> : <ul className="flex flex-col gap-3 text-sm">{todo.map((a) => <li key={a.id}><p className="font-medium">{a.text}</p><p className="text-xs text-muted-foreground">{org.nameOf(a.ownerId)}{a.dueOn && `, due ${fmtShort(a.dueOn)}`}. From {a.title}</p></li>)}</ul>}</Panel>
                  </div>
                ) },
                { key: "calendar", name: "Calendar", body: <Panel title="Meetings" action={<MonthNav month={month} onChange={setMonth} />}><MonthGrid month={month} cell={(d) => meetings.filter((x) => x.status !== "cancelled" && dayOf(x.startsAt) === d).map((x) => <button key={x.id} type="button" onClick={() => setOpen(x.id)} className={cn("truncate rounded-md px-1.5 py-0.5 text-left font-medium", tone(x.status === "completed" ? "mint" : "lavender"))}>{fmtTime(x.startsAt)} {x.title}</button>)} /></Panel> },
                { key: "team", name: "Your team", show: team.length > 0, body: <Panel title={plural(team.length, "direct report")} hint="See who has waited too long" flush><DataTable rows={team} rowKey={(r) => r.employeeId} columns={[{ key: "who", head: "Person", cell: (r) => <Person id={r.employeeId} link />, value: (r) => org.nameOf(r.employeeId) }, { key: "last", head: "Last 1:1", cell: (r) => (r.lastAt ? <span className={Date.parse(today()) - r.lastAt.getTime() > 30 * 86_400_000 ? "font-semibold text-destructive" : ""}>{ago(r.lastAt)}</span> : <Chip tone="pink">Never</Chip>), value: (r) => r.lastAt?.toISOString() }, { key: "next", head: "Next", cell: (r) => fmtDateTime(r.nextAt) || "Not planned", value: (r) => r.nextAt?.toISOString() }, { key: "act", head: "", right: true, cell: (r) => <Button size="sm" variant="secondary" onClick={() => plan(r.employeeId)}>Plan</Button> }]} /></Panel> },
                { key: "past", name: "Past", body: <Panel title="Past meetings" flush><DataTable rows={meetings.filter((x) => x.status !== "scheduled")} onRow={(x) => setOpen(x.id)} search={(x) => `${x.title} ${x.notes} ${[x.hostId, ...x.participantIds].map(org.nameOf).join(" ")}`} empty="No past meetings" columns={[{ key: "t", head: "Meeting", cell: (x) => <span className="font-medium">{x.title}</span>, value: (x) => x.title }, { key: "w", head: "With", cell: (x) => <Faces ids={[x.hostId, ...x.participantIds].filter((p) => p !== me.id)} /> }, { key: "d", head: "Date", cell: (x) => fmtDateTime(x.startsAt), value: (x) => x.startsAt.toISOString() }, { key: "a", head: "Actions", right: true, cell: (x) => `${x.actions.filter((a) => a.done).length} of ${x.actions.length}` }, { key: "s", head: "", cell: (x) => <Status value={x.status} /> }]} /></Panel> },
                { key: "templates", name: "Templates", show: lead, body: <Panel title="Talking point templates" action={<FormButton size="sm" title="New template" fields={template} onSubmit={sendTemplate()}><Plus />New template</FormButton>}><div className="grid gap-3 md:grid-cols-2">{templates.map((t) => <div key={t.id} className="rounded-xl border p-4"><div className="flex items-center justify-between"><p className="text-sm font-semibold">{t.name}</p><FormButton size="icon-sm" variant="ghost" title="Edit template" fields={template} initial={{ name: t.name, questions: t.questions.join("\n") }} onSubmit={sendTemplate(t.id)}><Pencil /><span className="sr-only">Edit</span></FormButton></div><ul className="mt-2 flex list-disc flex-col gap-1 pl-4 text-sm text-muted-foreground">{t.questions.map((x) => <li key={x}>{x}</li>)}</ul></div>)}</div></Panel> },
              ]} />
              {m && <Notes key={m.id} m={m} fields={fields} onClose={() => setOpen("")} />}
            </>
          );
        }}
      </Load>
      <FormModal key={withId} open={adding} onClose={() => { setAdding(false); setWith(""); }} title="Plan a 1:1" submit="Send invite" fields={fields} initial={{ title: withId ? `1:1 with ${org.nameOf(withId).split(" ")[0]}` : "1:1", participantIds: withId ? [withId] : [], time: "11:00", durationMin: "30", repeatDays: "0", provider: "in_person", questions: templates[0]?.questions ?? [] }} onSubmit={(v) => save.mutateAsync(meetingValues(v))}
        extra={(_v, set) => templates.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="text-xs text-muted-foreground">Use a template:</span>{templates.map((t) => <Button key={t.id} type="button" size="xs" variant="outline" onClick={() => set({ questions: t.questions })}>{t.name}</Button>)}</div>} />
    </Page>
  );
}
