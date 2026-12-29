"use client";

import { Ban, BadgeCheck, CalendarPlus, ExternalLink, FileText, Handshake, Mail, MapPin, Phone, Sparkles, UserCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Choice, PeoplePick, Stars } from "@/components/kit/fields";
import { FormButton, Modal } from "@/components/kit/form";
import { Face, Faces, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Facts, Load, Status } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { addDays, ago, fmtDateTime, fmtDay, today } from "@/lib/dates";
import { plural, taka } from "@/lib/format";
import { MODES, scoreTone, type Stage } from "./shared";

export function CandidateView({ id, stages, onClose }: { id: string; stages: Stage[]; onClose: () => void }) {
  const [me, org] = [useMe(), useOrg()];
  const q = api.hiring.candidate.useQuery({ id }, { retry: false });
  const [note, setNote] = useState("");
  const manage = me.can("hiring.manage");
  const move = api.hiring.move.useMutation();
  const update = api.hiring.update.useMutation();
  const addNote = api.hiring.note.useMutation({ onSuccess: () => setNote("") });
  const screen = api.hiring.screen.useMutation();
  const schedule = api.hiring.schedule.useMutation();
  const feedback = api.hiring.feedback.useMutation();
  const cancel = api.hiring.cancelInterview.useMutation();
  const offer = api.hiring.offer.useMutation();
  const answer = api.hiring.answerOffer.useMutation();
  const reject = api.hiring.reject.useMutation();
  const hire = api.hiring.hire.useMutation();
  return (
    <Modal open wide onClose={onClose} title={q.data?.name ?? "Candidate"} about={q.data && `${q.data.job.title}, applied ${ago(q.data.createdAt)} from ${q.data.source}`}>
      <Load q={q}>
        {(c) => {
          const accepted = c.offers.find((o) => o.status === "accepted");
          const waiting = c.offers.find((o) => o.status === "sent");
          const active = c.status === "active";
          return (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {active ? manage ? <Choice label="Stage" className="w-44" value={c.stageKey} options={stages.map((s) => ({ value: s.key, label: s.name }))} onChange={(stageKey) => move.mutate({ id, stageKey })} /> : <Chip tone="lavender">{stages.find((s) => s.key === c.stageKey)?.name}</Chip> : <Status value={c.status} />}
                <Chip tone={scoreTone(c.score)}>{c.score === null ? "Not screened" : `Match ${c.score}%`}</Chip>
                {c.status === "hired" && c.employeeId && <Button size="sm" variant="secondary" asChild><Link href={`/people/${c.employeeId}`}>Open profile<ExternalLink /></Link></Button>}
                {manage && <div className="ml-auto w-52"><PeoplePick label="Owner" placeholder="No owner" value={c.ownerId ? [c.ownerId] : []} onChange={(v) => update.mutate({ id, ownerId: v[0] ?? null })} /></div>}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">{c.email && <a className="flex items-center gap-1.5 hover:underline" href={`mailto:${c.email}`}><Mail className="size-4" />{c.email}</a>}{c.phone && <a className="flex items-center gap-1.5 hover:underline" href={`tel:${c.phone}`}><Phone className="size-4" />{c.phone}</a>}{c.location && <span className="flex items-center gap-1.5"><MapPin className="size-4" />{c.location}</span>}</div>
              <Facts columns={3} items={[["Experience", plural(c.experience, "year")], ["Expected salary", c.expectedSalary ? taka(c.expectedSalary) : ""], ["CV", c.cv && <a key="cv" className="inline-flex items-center gap-1 text-primary hover:underline" href={`/api/files/${c.cv.id}`} target="_blank" rel="noreferrer"><FileText className="size-4" />{c.cv.name}</a>]]} />
              <div className="flex flex-wrap gap-1">{c.skills.map((s) => <Chip key={s} tone={c.job.skills.some((x) => x.toLowerCase() === s.toLowerCase()) ? "mint" : "gray"}>{s}</Chip>)}</div>
              <div className="rounded-xl bg-lavender/60 p-4 text-sm"><p className="flex items-center justify-between font-semibold text-lavender-ink"><span className="flex items-center gap-2"><Sparkles className="size-4" />Screening</span>{manage && <Button size="xs" variant="ghost" disabled={screen.isPending} onClick={() => screen.mutate({ ids: [id] })}>{screen.isPending ? "Reading" : "Screen again"}</Button>}</p><ul className="mt-2 list-disc pl-5">{c.scoreNotes.map((n) => <li key={n}>{n}</li>)}</ul><p className="mt-2 text-xs text-muted-foreground">The score is a hint. A person makes every decision.</p></div>
              {manage && active && (
                <div className="flex flex-wrap gap-2">
                  <FormButton size="sm" variant="outline" title="Book an interview" about="The candidate gets an email with the time." submit="Book" fields={[{ name: "date", label: "Day", type: "date", required: true, min: today() }, { name: "time", label: "Time", type: "time", required: true }, { name: "interviewerIds", label: "Interviewers", type: "people", required: true, wide: true }, { name: "durationMin", label: "Length", type: "select", required: true, options: [30, 45, 60, 90].map((n) => ({ value: String(n), label: `${n} minutes` })) }, { name: "mode", label: "How", type: "select", required: true, options: MODES }, { name: "joinUrl", label: "Meeting link", type: "url", wide: true, hint: "Leave empty to make one when a calendar is connected", show: (v) => v.mode === "meet" || v.mode === "teams" }]} initial={{ time: "11:00", durationMin: "45", mode: "in_person", interviewerIds: c.job.managerId ? [c.job.managerId] : [] }} onSubmit={(v) => schedule.mutateAsync({ candidateId: id, date: v.date, time: v.time, durationMin: Number(v.durationMin), interviewerIds: v.interviewerIds, mode: v.mode, joinUrl: v.joinUrl })}><CalendarPlus />Interview</FormButton>
                  {!waiting && !accepted && <FormButton size="sm" title="Send an offer" about={c.job.salaryMax ? `The range for this job is ${taka(c.job.salaryMin)} to ${taka(c.job.salaryMax)}.` : undefined} submit="Send offer" fields={[{ name: "salary", label: "Gross salary a month", type: "money", required: true }, { name: "startOn", label: "Start date", type: "date", required: true, min: addDays(today(), 1) }, { name: "note", label: "Message", type: "textarea" }]} initial={{ salary: c.expectedSalary || c.job.salaryMin || "" }} onSubmit={(v) => offer.mutateAsync({ candidateId: id, salary: v.salary, startOn: v.startOn, note: v.note })}><Handshake />Offer</FormButton>}
                  {accepted && <Confirm size="sm" variant="default" title={`Hire ${c.name}?`} body={`This makes an employee record that starts on ${fmtDay(accepted.startOn)} with ${taka(accepted.salary)} a month.`} yes="Hire" onYes={() => hire.mutate({ id })}><UserCheck />Hire</Confirm>}
                  <FormButton size="sm" variant="ghost" title="Say no to this candidate" columns={1} submit="Reject" fields={[{ name: "reason", label: "Reason, only for your team", type: "textarea", required: true }, { name: "email", label: "Email a polite reply", type: "switch" }]} initial={{ email: true }} onSubmit={(v) => reject.mutateAsync({ id, reason: v.reason, email: v.email })}><Ban />Reject</FormButton>
                </div>
              )}
              {c.offers.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Offers</h3><ul className="divide-y rounded-xl border">{c.offers.map((o) => <li key={o.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm"><span className="font-semibold">{taka(o.salary)}</span><span className="text-muted-foreground">from {fmtDay(o.startOn)}</span><Status value={o.status} name={o.status === "sent" ? "Waiting" : undefined} />{o.status === "sent" && <span className="ml-auto flex gap-1"><Button size="sm" variant="secondary" onClick={() => answer.mutate({ id: o.id, accepted: true })}><BadgeCheck />Accepted</Button><Button size="sm" variant="ghost" onClick={() => answer.mutate({ id: o.id, accepted: false })}>Declined</Button></span>}</li>)}</ul></section>}
              {c.interviews.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">Interviews</h3><ul className="divide-y rounded-xl border">{c.interviews.map((i) => <li key={i.id} className="px-3 py-2.5 text-sm"><div className="flex flex-wrap items-center gap-3"><span className="font-medium">{fmtDateTime(i.startsAt)}</span><span className="text-xs text-muted-foreground">{i.durationMin} min, {MODES.find((m) => m.value === i.mode)?.label}</span><Faces ids={i.interviewerIds} />{i.status !== "scheduled" && <Status value={i.status} />}{i.rating && <Stars value={i.rating} />}<span className="ml-auto flex gap-1">{i.joinUrl && i.status === "scheduled" && <Button size="sm" variant="secondary" asChild><a href={i.joinUrl} target="_blank" rel="noreferrer">Join</a></Button>}{i.status === "scheduled" && (manage || i.interviewerIds.includes(me.id)) && <FormButton size="sm" variant="outline" title="Interview feedback" columns={1} fields={[{ name: "rating", label: "Rating", type: "rating", required: true }, { name: "feedback", label: "What you saw", type: "textarea", required: true }]} onSubmit={(v) => feedback.mutateAsync({ id: i.id, rating: v.rating, feedback: v.feedback })}>Feedback</FormButton>}{manage && i.status === "scheduled" && <Button size="sm" variant="ghost" onClick={() => cancel.mutate({ id: i.id })}>Cancel</Button>}</span></div>{i.feedback && <p className="mt-1.5 text-muted-foreground">{i.feedback}</p>}</li>)}</ul></section>}
              {c.cvText && <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-medium">Text from the CV</summary><p className="mt-2 max-h-72 overflow-y-auto text-xs whitespace-pre-line text-muted-foreground">{c.cvText}</p></details>}
              <section>
                <h3 className="mb-2 text-sm font-semibold">Activity</h3>
                <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); addNote.mutate({ id, body: note }); }}><Textarea aria-label="Note" rows={1} className="min-h-9 bg-card" placeholder="Write a note for your team" value={note} onChange={(e) => setNote(e.target.value)} /><Button type="submit" variant="outline" disabled={!note.trim() || addNote.isPending}>Add</Button></form>
                <ul className="flex flex-col gap-3">{c.events.map((e) => <li key={e.id} className="flex gap-2.5 text-sm"><Face size="sm" name={org.nameOf(e.byId) || c.name} /><div className="min-w-0"><p><span className="font-medium">{e.type}</span> <span className="text-xs text-muted-foreground">{org.nameOf(e.byId)} {ago(e.at)}</span></p>{e.body && <p className="text-muted-foreground">{e.body}</p>}</div></li>)}</ul>
              </section>
            </>
          );
        }}
      </Load>
    </Modal>
  );
}
