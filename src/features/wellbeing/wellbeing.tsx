"use client";

import { Bot, CalendarCheck, CalendarHeart, HeartHandshake, Lock, Pause, Pencil, Play, Plus, Send, ShieldCheck, Smile, Trash2, Video, Waves, Wind } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Lines, RankBars } from "@/components/kit/charts";

import { FormButton, Modal, type Field, type Values } from "@/components/kit/form";
import { Face, useMe } from "@/components/kit/org";
import { Chip, Confirm, Empty, Load, Meter, Page, PageTabs, Panel, Prose, Stat, Stats } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, type Out } from "@/lib/api";
import { dayOf, fmtDateTime, fmtShort, fmtTime, fmtWeekday, timeOf, today } from "@/lib/dates";
import { cn, num, plural } from "@/lib/format";
import { MoodCard, MOODS } from "./mood";
import { playSound, SOUNDS, type SoundKey } from "./sound";

type Resource = Out["wellbeing"]["resources"][number];
type Practitioner = Out["wellbeing"]["practitioners"]["people"][number];
const MODES = [{ value: "video", label: "Video" }, { value: "phone", label: "Phone" }, { value: "in_person", label: "In person" }];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const Private = ({ children }: { children: React.ReactNode }) => <p className="flex items-start gap-2 rounded-xl bg-mint px-4 py-3 text-sm text-mint-ink"><Lock className="mt-0.5 size-4 shrink-0" />{children}</p>;

function Book({ p, onClose }: { p: Practitioner; onClose: () => void }) {
  const [at, setAt] = useState<Date | null>(null);
  const [mode, setMode] = useState("video");
  const book = api.wellbeing.book.useMutation({ onSuccess: onClose });
  const days = [...new Set(p.open.map((x) => dayOf(x)))];
  return (
    <Modal open onClose={onClose} title={`Book ${p.name}`} about={`${p.field}. Sessions are free for you.`}>
      {!days.length ? <Empty title="No open times in the next two weeks" /> : <div className="flex flex-col gap-3">{days.map((d) => <div key={d} className="flex items-center gap-3"><span className="w-24 text-sm font-medium">{fmtWeekday(d)}, {fmtShort(d)}</span><span className="flex flex-wrap gap-1.5">{p.open.filter((x) => dayOf(x) === d).map((x) => <Button key={x.getTime()} size="sm" variant={at?.getTime() === x.getTime() ? "default" : "outline"} aria-pressed={at?.getTime() === x.getTime()} onClick={() => setAt(x)}>{fmtTime(x)}</Button>)}</span></div>)}</div>}
      <div className="flex gap-1.5" role="group" aria-label="How to meet">{MODES.map((m) => <Button key={m.value} size="sm" variant={mode === m.value ? "secondary" : "ghost"} aria-pressed={mode === m.value} onClick={() => setMode(m.value)}>{m.label}</Button>)}</div>
      <Private>HR and your manager never see who you book or why.</Private>
      <Button size="lg" disabled={!at || book.isPending} onClick={() => at && book.mutate({ practitionerId: p.id, startsAt: at, mode: mode as "video" })}>{at ? `Book ${fmtDateTime(at)}` : "Choose a time"}</Button>
    </Modal>
  );
}

const PRACT: Field[] = [{ name: "name", label: "Name", required: true }, { name: "kind", label: "Type", type: "select", required: true, options: [{ value: "therapist", label: "Therapist" }, { value: "coach", label: "Coach" }] }, { name: "field", label: "Works on", required: true, wide: true }, { name: "bio", label: "About", type: "textarea", rows: 2 }, { name: "languages", label: "Languages", type: "tags", suggestions: ["Bangla", "English"] }, { name: "times", label: "Open times each week", type: "tags", placeholder: "Sunday 18:00", hint: "A day and a 24-hour time, such as Sunday 18:00" }, { name: "active", label: "Taking bookings", type: "switch", wide: true }];
const toSlots = (xs: string[]) => xs.map((x) => { const m = /^(\w+)\s+(\d{1,2}):(\d{2})$/.exec(x.trim()); const d = DAYS.findIndex((n) => m && n.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3))); if (!m || d < 0) throw new Error(`"${x}" is not a day and time. Write it like Sunday 18:00.`); return `${d}-${m[2].padStart(2, "0")}:${m[3]}`; });
const fromSlot = (s: string) => `${DAYS[Number(s[0])]} ${s.slice(2)}`;

function Talk() {
  const manage = useMe().can("wellbeing.insights");
  const q = api.wellbeing.practitioners.useQuery();
  const cancel = api.wellbeing.cancelBooking.useMutation();
  const save = api.wellbeing.savePractitioner.useMutation();
  const [book, setBook] = useState<Practitioner | null>(null);
  const send = (id?: string) => async (v: Values) => save.mutateAsync({ id, name: v.name, kind: v.kind, field: v.field, bio: v.bio, languages: v.languages, slots: toSlots(v.times), active: v.active });
  return (
    <Load q={q}>
      {({ people, bookings }) => {
        const next = bookings.filter((b) => b.status === "booked" && b.startsAt > new Date());
        const list = (kind: string, title: string) => <section><h2 className="mb-3 font-semibold">{title}</h2><div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{people.filter((p) => p.kind === kind).map((p) => <article key={p.id} className="flex flex-col rounded-2xl border bg-card p-5 shadow-card"><div className="flex items-center gap-3"><Face name={p.name} /><div className="min-w-0 flex-1"><p className="font-semibold">{p.name}</p><p className="text-xs text-muted-foreground">{p.field}</p></div>{manage && <FormButton size="icon-sm" variant="ghost" title="Edit practitioner" fields={PRACT} initial={{ ...p, times: p.slots.map(fromSlot) }} onSubmit={send(p.id)}><Pencil /><span className="sr-only">Edit</span></FormButton>}</div><p className="mt-3 text-sm">{p.bio}</p><div className="mt-3 flex flex-wrap gap-1">{p.languages.map((l) => <Chip key={l}>{l}</Chip>)}</div><div className="mt-auto flex items-center justify-between pt-4"><span className="text-xs text-muted-foreground">{p.open[0] ? `Next: ${fmtDateTime(p.open[0])}` : "Fully booked"}</span><Button size="sm" disabled={!p.open.length} onClick={() => setBook(p)}>Book</Button></div></article>)}</div></section>;
        return (
          <>
            <Private>What you book and say stays between you and them. The company only sees totals, and only when 5 or more people are in a group.</Private>
            {next.length > 0 && <Panel title="Your sessions"><ul className="divide-y">{next.map((b) => { const p = people.find((x) => x.id === b.practitionerId); return <li key={b.id} className="flex flex-wrap items-center gap-3 py-3"><CalendarCheck className="size-5 text-primary" /><span className="flex-1 text-sm"><span className="font-semibold">{fmtDateTime(b.startsAt)}</span><span className="block text-muted-foreground">{p?.name}, {MODES.find((m) => m.value === b.mode)?.label.toLowerCase()}</span></span><Confirm size="sm" title="Cancel this session?" body={`${fmtDateTime(b.startsAt)} with ${p?.name}`} yes="Cancel session" onYes={() => cancel.mutate({ id: b.id })}>Cancel</Confirm></li>; })}</ul></Panel>}
            {manage && <div className="flex justify-end"><FormButton size="sm" variant="outline" title="Add a practitioner" fields={PRACT} initial={{ kind: "therapist", active: true }} onSubmit={send()}><Plus />Add a practitioner</FormButton></div>}
            {list("therapist", "Therapists")}{list("coach", "Coaches")}
            {book && <Book p={book} onClose={() => setBook(null)} />}
          </>
        );
      }}
    </Load>
  );
}

function Meditate({ r, onClose }: { r: Resource; onClose: () => void }) {
  const lines = r.body.split("\n").filter(Boolean);
  const [left, setLeft] = useState(r.minutes * 60);
  const [on, setOn] = useState(false);
  useEffect(() => { if (!on || left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t); }, [on, left]);
  const gone = r.minutes * 60 - left;
  const step = Math.min(lines.length - 1, Math.floor(gone / Math.max(8, (r.minutes * 60) / Math.max(1, lines.length))));
  return (
    <Modal open onClose={onClose} title={r.title}>
      <div className="flex flex-col items-center gap-6 rounded-3xl bg-aurora px-6 py-10 text-center">
        <div className={cn("grid size-36 place-items-center rounded-full bg-card/80 text-3xl font-bold tabular-nums shadow-card", on && left > 0 && "animate-[breathe_8s_ease-in-out_infinite]")} role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>
        <p className="min-h-12 max-w-xs text-lg font-medium text-balance" aria-live="polite">{left <= 0 ? "Well done. Take one more slow breath." : (lines[step] ?? "Breathe slowly.")}</p>
        <Button size="lg" onClick={() => { if (left <= 0) setLeft(r.minutes * 60); setOn(!on || left <= 0); }}>{on && left > 0 ? <Pause /> : <Play />}{left <= 0 ? "Start again" : on ? "Pause" : gone ? "Go on" : "Start"}</Button>
      </div>
    </Modal>
  );
}

function Calm() {
  const manage = useMe().can("wellbeing.insights");
  const q = api.wellbeing.resources.useQuery();
  const opened = api.wellbeing.open.useMutation({ meta: { quiet: true } });
  const rsvp = api.wellbeing.rsvp.useMutation();
  const save = api.wellbeing.saveResource.useMutation();
  const [view, setView] = useState<Resource | null>(null);
  const [playing, setPlaying] = useState("");
  const player = useRef<ReturnType<typeof playSound> | null>(null);
  useEffect(() => () => player.current?.stop(), []);
  const toggle = (r: Resource) => { player.current?.stop(); player.current = null; if (playing === r.id) return setPlaying(""); player.current = playSound((r.sound ?? "rain") as SoundKey); setPlaying(r.id); opened.mutate({ id: r.id }); };
  const show = (r: Resource) => { opened.mutate({ id: r.id }); setView(r); };
  const fields: Field[] = [{ name: "title", label: "Title", required: true, wide: true }, { name: "kind", label: "Type", type: "select", required: true, options: [{ value: "meditation", label: "Meditation" }, { value: "soundscape", label: "Soundscape" }, { value: "article", label: "Article" }, { value: "event", label: "Event" }] }, { name: "minutes", label: "Minutes", type: "number", required: true }, { name: "sound", label: "Sound", type: "select", required: true, options: SOUNDS, show: (v) => v.kind === "soundscape" }, { name: "date", label: "Date", type: "date", required: true, show: (v) => v.kind === "event" }, { name: "time", label: "Time", type: "time", required: true, show: (v) => v.kind === "event" }, { name: "joinUrl", label: "Link to join", type: "url", show: (v) => v.kind === "event" }, { name: "body", label: "Text", type: "textarea", rows: 6, hint: "For a meditation, write one step on each line" }];
  const send = (id?: string) => (v: Values) => save.mutateAsync({ id, title: v.title, kind: v.kind, minutes: v.minutes, body: v.body, sound: v.kind === "soundscape" ? v.sound : null, date: v.kind === "event" ? v.date : null, time: v.time || "16:00", joinUrl: v.kind === "event" ? v.joinUrl : "" });
  const edit = (r: Resource) => manage && <FormButton size="icon-xs" variant="ghost" title="Edit" fields={fields} initial={{ ...r, date: r.startsAt ? dayOf(r.startsAt) : "", time: r.startsAt ? timeOf(r.startsAt) : "" }} onSubmit={send(r.id)}><Pencil /><span className="sr-only">Edit {r.title}</span></FormButton>;
  return (
    <Load q={q}>
      {(rows) => {
        const of = (k: string) => rows.filter((r) => r.kind === k);
        const events = of("event").filter((e) => e.startsAt && dayOf(e.startsAt) >= today());
        return (
          <>
            {manage && <div className="flex justify-end"><FormButton size="sm" variant="outline" title="Add to the library" fields={fields} initial={{ kind: "article", minutes: 5, sound: "rain", time: "16:00" }} onSubmit={send()}><Plus />Add</FormButton></div>}
            <section><h2 className="mb-3 font-semibold">Meditations</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{of("meditation").map((r) => <div key={r.id} className="flex flex-col rounded-2xl bg-lavender p-5 text-lavender-ink"><div className="flex justify-between"><Wind className="size-6" />{edit(r)}</div><p className="mt-4 font-semibold">{r.title}</p><p className="text-xs">{r.minutes} min</p><Button size="sm" className="mt-4 self-start" onClick={() => show(r)}><Play />Start</Button></div>)}</div></section>
            <section><h2 className="mb-3 font-semibold">Soundscapes</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{of("soundscape").map((r) => <div key={r.id} className={cn("rounded-2xl bg-sky p-5 text-sky-ink transition", playing === r.id && "ring-2 ring-ring")}><div className="flex justify-between"><Waves className={cn("size-6", playing === r.id && "animate-pulse")} />{edit(r)}</div><p className="mt-4 font-semibold">{r.title}</p><Button size="sm" className="mt-4" aria-pressed={playing === r.id} onClick={() => toggle(r)}>{playing === r.id ? <Pause /> : <Play />}{playing === r.id ? "Stop" : "Play"}</Button></div>)}</div></section>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Panel title="Events">{!events.length ? <Empty small icon={CalendarHeart} title="No events planned" /> : <ul className="divide-y">{events.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{e.title}</p><p className="text-xs text-muted-foreground">{fmtDateTime(e.startsAt)}, {e.minutes} min, {plural(e.going, "person", "people")} going</p></div>{e.joinUrl && <Button size="sm" variant="ghost" asChild><a href={e.joinUrl} target="_blank" rel="noreferrer"><Video />Join</a></Button>}<Button size="sm" variant={e.mine ? "secondary" : "default"} onClick={() => rsvp.mutate({ id: e.id, going: !e.mine })}>{e.mine ? "You are going" : "Join in"}</Button>{edit(e)}</li>)}</ul>}</Panel>
              <Panel title="Short reads"><ul className="divide-y">{of("article").map((r) => <li key={r.id} className="flex items-center gap-2 py-2.5"><button type="button" onClick={() => show(r)} className="flex-1 text-left text-sm font-medium hover:underline">{r.title}<span className="block text-xs font-normal text-muted-foreground">{r.minutes} min</span></button>{edit(r)}</li>)}</ul></Panel>
            </div>
            {view?.kind === "meditation" && <Meditate r={view} onClose={() => setView(null)} />}
            {view?.kind === "article" && <Modal open wide onClose={() => setView(null)} title={view.title}><Prose text={view.body} /></Modal>}
          </>
        );
      }}
    </Load>
  );
}

function Companion() {
  const me = useMe();
  const q = api.wellbeing.chat.useQuery();
  const say = api.wellbeing.say.useMutation({ meta: { quiet: true } });
  const clear = api.wellbeing.clearChat.useMutation();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [q.data, say.isPending]);
  const send = (body: string) => { if (!body.trim() || say.isPending) return; setText(""); say.mutate({ body }, { onError: () => setText(body) }); };
  return (
    <Panel title={<span className="flex items-center gap-2"><Bot className="size-5 text-primary" />Companion</span>} hint="Private to you. It is not a doctor." action={(q.data?.length ?? 0) > 0 && <Confirm size="sm" title="Delete this chat?" body="Every message is removed for good." onYes={() => clear.mutate()}><Trash2 />Delete chat</Confirm>}>
      <div className="thin-scroll flex h-[26rem] flex-col gap-3 overflow-y-auto" aria-live="polite">
        {q.data?.length === 0 && !say.isPending && <div className="m-auto flex flex-col items-center gap-4 text-center"><p className="max-w-sm text-sm text-muted-foreground">Hello {me.name.split(" ")[0]}. You can tell me how your day is going.</p><div className="flex flex-wrap justify-center gap-2">{["I feel stressed at work", "I can't sleep well", "I need a short break"].map((x) => <Button key={x} size="sm" variant="outline" onClick={() => send(x)}>{x}</Button>)}</div></div>}
        {q.data?.map((m) => <p key={m.id} className={cn("max-w-[80%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line", m.role === "user" ? "self-end bg-primary text-primary-foreground" : "self-start bg-muted")}>{m.body}</p>)}
        {say.isPending && <><p className="max-w-[80%] self-end rounded-2xl bg-primary px-4 py-2.5 text-sm text-primary-foreground">{say.variables?.body}</p><p className="self-start rounded-2xl bg-muted px-4 py-2.5 text-sm text-muted-foreground">Thinking</p></>}
        <div ref={end} />
      </div>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}><Textarea aria-label="Message" rows={1} className="min-h-10 bg-card" placeholder="Write a message" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }} /><Button type="submit" size="icon-lg" aria-label="Send" disabled={!text.trim() || say.isPending}><Send /></Button></form>
    </Panel>
  );
}

function MyMood() {
  const q = api.wellbeing.myMoods.useQuery();
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.6fr]">
      {q.data && <MoodCard today={q.data.find((r) => r.date === today()) ?? null} />}
      <Panel title="Your last 60 days" hint="Only you can see this"><Load q={q}>{(rows) => rows.length < 2 ? <Empty icon={Smile} title="Check in for a few days to see your pattern" /> : <Lines x="day" domain={[1, 5]} fmt={(n) => MOODS[Math.round(n) - 1] ?? ""} data={rows.map((r) => ({ day: fmtShort(r.date), mood: r.mood, work: r.productivity }))} series={[{ key: "mood", name: "Mood" }, { key: "work", name: "Work" }]} />}</Load></Panel>
    </div>
  );
}

function Insights() {
  const q = api.wellbeing.insights.useQuery();
  return (
    <Load q={q}>
      {(d) => (
        <>
          <Private>Groups smaller than 5 people are hidden, and no names are ever shown.</Private>
          <Stats><Stat icon={Smile} name="Average mood" value={d.mood === null ? "Hidden" : `${num(d.mood)} of 5`} sub="Last 30 days" tone="mint" /><Stat icon={ShieldCheck} name="People checking in" value={`${d.participation}%`} tone="lavender" /><Stat icon={HeartHandshake} name="Private sessions" value={d.sessions ?? "Under 5"} sub="Last 12 weeks" tone="sky" /><Stat icon={Smile} name="Low mood days" value={d.low === null ? "Hidden" : `${d.low}%`} tone="yellow" /></Stats>
          <Panel title="Mood and work, week by week"><Lines x="week" domain={[1, 5]} data={d.weeks.map((w) => ({ week: fmtShort(w.week), mood: w.mood, work: w.productivity }))} series={[{ key: "mood", name: "Mood" }, { key: "work", name: "Work" }]} /></Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Mood by department" hint="Last 30 days"><ul className="flex flex-col gap-3 text-sm">{d.departments.map((x) => <li key={x.id} className="grid grid-cols-[8rem_1fr_4rem] items-center gap-3"><span className="truncate font-medium">{x.name}</span>{x.hidden ? <span className="col-span-2 text-xs text-muted-foreground">Hidden, fewer than 5 people</span> : <><Meter value={((x.mood ?? 0) / 5) * 100} /><span className="text-right tabular-nums">{num(x.mood ?? 0)}</span></>}</li>)}</ul></Panel>
            <Panel title="What people use" hint="Times opened, last 12 weeks"><RankBars items={d.kinds.map((k) => ({ name: { meditation: "Meditations", soundscape: "Soundscapes", article: "Articles", event: "Events" }[k.kind] ?? k.kind, value: k.opened }))} /></Panel>
          </div>
        </>
      )}
    </Load>
  );
}

export default function WellbeingPage() {
  const me = useMe();
  return (
    <Page title="Wellbeing" about="Private support, whenever you need it.">
      <PageTabs tabs={[{ key: "talk", name: "Talk to someone", body: <Talk /> }, { key: "mood", name: "Your mood", body: <MyMood /> }, { key: "calm", name: "Calm and events", body: <Calm /> }, { key: "companion", name: "Companion", body: <Companion /> }, { key: "insights", name: "Insights", show: me.can("wellbeing.insights"), body: <Insights /> }]} />
    </Page>
  );
}
