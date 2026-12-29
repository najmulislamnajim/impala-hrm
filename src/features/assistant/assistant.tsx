"use client";

import { BookOpen, Check, HandHelping, Pencil, Plus, Send, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toOptions } from "@/components/kit/fields";
import { Form, FormButton, type Field } from "@/components/kit/form";
import { Person, useMe, useOrg } from "@/components/kit/org";
import { Chip, Confirm, Load, Page, PageTabs, Panel, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/format";

const STARTERS = ["How many leave days do I have left?", "What is the maternity leave rule?", "Show my last payslip", "Book a 1:1 with my manager"];
const words = (s: string) => { const t = s.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(); return t[0].toUpperCase() + t.slice(1); };

function Chat() {
  const me = useMe();
  const utils = api.useUtils();
  const about = api.assistant.about.useQuery();
  const threads = api.assistant.threads.useQuery();
  const [open, setOpen] = useState("");
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState("");
  const q = api.assistant.messages.useQuery({ id: open }, { enabled: Boolean(open) });
  const ask = api.assistant.ask.useMutation({ meta: { quiet: true } });
  const confirm = api.assistant.confirm.useMutation({ meta: { quiet: true } });
  const dismiss = api.assistant.dismiss.useMutation({ meta: { quiet: true } });
  const remove = api.assistant.deleteThread.useMutation({ meta: { quiet: true } });
  const escalate = api.assistant.escalate.useMutation();
  const end = useRef<HTMLDivElement>(null);
  const rows = open ? (q.data?.messages ?? []) : [];
  const last = rows.findLast((m) => m.role === "user");
  useEffect(() => { const box = end.current?.closest(".overflow-y-auto"); box?.scrollTo({ top: box.scrollHeight }); }, [q.data, waiting]);
  const send = async (body: string) => {
    if (!body.trim() || waiting) return;
    setText("");
    setWaiting(body);
    try {
      const r = await ask.mutateAsync({ threadId: open || undefined, body });
      await utils.assistant.messages.fetch({ id: r.threadId }, { staleTime: 0 });
      setOpen(r.threadId);
    } catch { setText(body); }
    setWaiting("");
  };
  const name = about.data?.name ?? "Assistant";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[16rem_1fr]">
      <Panel title="Your chats" hint="Only you can see them" action={<Button size="icon-sm" variant="ghost" aria-label="New chat" onClick={() => setOpen("")}><Plus /></Button>}>
        <ul className="thin-scroll flex max-h-[28rem] flex-col gap-0.5 overflow-y-auto">
          {threads.data?.map((t) => <li key={t.id} className={cn("group flex items-center rounded-lg", open === t.id ? "bg-lavender text-lavender-ink" : "hover:bg-muted")}><button type="button" onClick={() => setOpen(t.id)} className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm">{t.title}</button><Confirm size="icon-xs" title="Delete this chat?" body="Every message is removed for good." onYes={() => { if (open === t.id) setOpen(""); remove.mutate({ id: t.id }); }}><Trash2 /><span className="sr-only">Delete {t.title}</span></Confirm></li>)}
          {threads.data?.length === 0 && <li className="text-sm text-muted-foreground">No chats yet.</li>}
        </ul>
      </Panel>
      <section className="flex h-[38rem] flex-col overflow-hidden rounded-3xl border bg-card shadow-card">
        <div className="thin-scroll flex flex-1 flex-col gap-4 overflow-y-auto p-5" aria-live="polite">
          {!rows.length && !waiting && (
            <div className="m-auto flex max-w-lg flex-col items-center text-center"><span className="grid size-16 place-items-center rounded-3xl bg-aurora"><Sparkles className="size-7 text-primary" /></span><h2 className="mt-5 text-2xl font-bold">Hello {me.name.split(" ")[0]}, I am {name}</h2><p className="mt-2 text-sm text-muted-foreground">Ask about your leave, pay, rota or a company rule. I can also fill in requests for you.</p><div className="mt-6 grid w-full gap-2 sm:grid-cols-2">{STARTERS.map((s) => <button key={s} type="button" onClick={() => void send(s)} className="rounded-2xl border px-4 py-3 text-left text-sm font-medium transition hover:border-ring hover:bg-muted">{s}</button>)}</div>{about.data && !about.data.smart && <p className="mt-5 text-xs text-muted-foreground">Running on built-in rules. Add an Anthropic API key for free conversation.</p>}</div>
          )}
          {rows.map((m) => (
            <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-2", m.role === "user" ? "self-end" : "self-start")}>
              <p className={cn("rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line", m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted")}>{m.body}</p>
              {(m.cards ?? []).map((c, i) => {
                const a = c.type === "proposal" ? q.data?.actions.find((x) => x.id === c.actionId) : undefined;
                return a && (
                  <div key={i} className="rounded-2xl border border-primary/30 bg-lavender p-4 text-sm text-lavender-ink">
                    <div className="flex items-center justify-between gap-3"><p className="font-semibold">{a.title}</p>{a.status !== "proposed" && <Status value={a.status === "dismissed" ? "cancelled" : a.status} name={a.status === "dismissed" ? "Not done" : undefined} />}</div>
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">{Object.entries(a.input).filter(([, v]) => v !== "" && v !== null).map(([k, v]) => <div key={k} className="contents"><dt className="opacity-75">{words(k)}</dt><dd className="font-medium">{typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}</dd></div>)}</dl>
                    {a.status === "proposed" ? <div className="mt-3 flex gap-2"><Button size="sm" disabled={confirm.isPending} onClick={() => confirm.mutate({ id: a.id })}><Check />Confirm</Button><Button size="sm" variant="ghost" onClick={() => dismiss.mutate({ id: a.id })}><X />Don&apos;t do it</Button></div> : a.result && <p className="mt-2">{a.result}</p>}
                  </div>
                );
              })}
            </div>
          ))}
          {waiting && <><p className="max-w-[85%] self-end rounded-2xl bg-primary px-4 py-2.5 text-sm text-primary-foreground">{waiting}</p><p className="self-start rounded-2xl bg-muted px-4 py-2.5 text-sm text-muted-foreground"><span className="animate-pulse">{name} is thinking</span></p></>}
          <div ref={end} />
        </div>
        <form className="flex items-end gap-2 border-t p-4" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <Textarea aria-label="Message" rows={1} className="min-h-10 bg-card" placeholder={`Ask ${name}`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }} />
          {last && <Confirm variant="outline" title="Send this question to a person?" body={`${about.data?.escalateTo ?? "HR"} gets it as a task: "${last.body}"`} yes="Send" onYes={() => escalate.mutate({ question: last.body.slice(0, 1000) })}><HandHelping />Ask a person</Confirm>}
          <Button type="submit" size="icon-lg" aria-label="Send" disabled={!text.trim() || Boolean(waiting)}><Send /></Button>
        </form>
      </section>
    </div>
  );
}

const KNOW: Field[] = [{ name: "title", label: "Title", required: true }, { name: "kind", label: "Type", type: "select", required: true, options: [{ value: "faq", label: "Question and answer" }, { value: "handbook", label: "Handbook" }, { value: "policy", label: "Policy" }] }, { name: "body", label: "Text", type: "textarea", rows: 10, required: true }, { name: "active", label: "The assistant can use it", type: "switch", wide: true }];
function Knowledge() {
  const q = api.assistant.knowledge.useQuery();
  const save = api.assistant.saveKnowledge.useMutation();
  const remove = api.assistant.deleteKnowledge.useMutation();
  return (
    <Panel title="What the assistant knows" hint="Published policies are included by themselves" flush action={<FormButton size="sm" title="Add knowledge" wide fields={KNOW} initial={{ kind: "faq", active: true }} onSubmit={(v) => save.mutateAsync({ title: v.title, kind: v.kind, body: v.body, active: v.active })}><Plus />Add</FormButton>}>
      <Load q={q}>{(rows) => <DataTable rows={rows} search={(k) => `${k.title} ${k.body}`} empty="Nothing added yet" columns={[{ key: "t", head: "Title", cell: (k) => <span className="flex items-center gap-2 font-medium"><BookOpen className="size-4 text-primary" />{k.title}</span>, value: (k) => k.title }, { key: "k", head: "Type", cell: (k) => <Chip>{KNOW[1].options?.find((o) => o.value === k.kind)?.label}</Chip>, value: (k) => k.kind }, { key: "u", head: "Changed", cell: (k) => fmtDateTime(k.updatedAt), value: (k) => k.updatedAt.toISOString() }, { key: "a", head: "In use", cell: (k) => <Status value={k.active ? "active" : "off"} name={k.active ? "Yes" : "No"} />, value: (k) => (k.active ? "Yes" : "No") }, { key: "x", head: "", right: true, cell: (k) => <span className="flex justify-end"><FormButton size="icon-sm" variant="ghost" title="Edit knowledge" wide fields={KNOW} initial={k} onSubmit={(v) => save.mutateAsync({ id: k.id, title: v.title, kind: v.kind, body: v.body, active: v.active })}><Pencil /><span className="sr-only">Edit</span></FormButton><Confirm size="icon-sm" title="Delete this text?" body={k.title} onYes={() => remove.mutate({ id: k.id })}><Trash2 /><span className="sr-only">Delete</span></Confirm></span> }]} />}</Load>
    </Panel>
  );
}

function Setup() {
  const org = useOrg();
  const q = api.assistant.settings.useQuery();
  const about = api.assistant.about.useQuery();
  const save = api.assistant.saveSettings.useMutation();
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel title="How it behaves"><Load q={q}>{(s) => <Form pending={save.isPending} initial={s} fields={[{ name: "name", label: "Name", required: true }, { name: "tone", label: "Tone", type: "select", required: true, options: [{ value: "friendly", label: "Friendly" }, { value: "formal", label: "Formal" }, { value: "brief", label: "Short and direct" }] }, { name: "escalateTo", label: "Who gets hard questions", type: "select", required: true, wide: true, options: toOptions(org.departments.map((d) => d.name)), hint: "The head of this department gets a task" }, { name: "instructions", label: "House rules", type: "textarea", rows: 5, placeholder: "Always answer in Bangla when the question is in Bangla." }, { name: "confirmChanges", label: "Ask before it changes anything", type: "switch", wide: true, hint: "Keep this on so people check each request first" }]} onSubmit={(v) => save.mutate({ name: v.name, tone: v.tone, instructions: v.instructions, escalateTo: v.escalateTo, confirmChanges: v.confirmChanges })} />}</Load></Panel>
      <Panel title="What it can do for you" hint="It has the same rights as the person who asks"><ul className="flex flex-col gap-3 text-sm">{about.data?.abilities.map((a) => <li key={a.name} className="flex gap-3"><Chip tone={a.kind === "change" ? "lavender" : "sky"}>{a.kind === "change" ? "Does" : "Reads"}</Chip><span><span className="font-medium">{words(a.name)}</span><span className="block text-xs text-muted-foreground">{a.about}</span></span></li>)}</ul></Panel>
    </div>
  );
}

function Log() {
  const org = useOrg();
  const q = api.assistant.log.useQuery();
  return <Panel title="Action log" hint="Chat text is private and is not shown" flush><Load q={q}>{(rows) => <DataTable rows={rows} file="assistant-actions" search={(r) => `${r.title} ${org.nameOf(r.employeeId)}`} filters={[{ key: "s", name: "Any status", options: ["read", "proposed", "done", "dismissed", "failed"].map((v) => ({ value: v, label: words(v) })), match: (r, v) => r.status === v }]} columns={[{ key: "at", head: "Time", cell: (r) => fmtDateTime(r.at), value: (r) => r.at.toISOString() }, { key: "p", head: "Asked by", cell: (r) => <Person id={r.employeeId} size="sm" sub={null} />, value: (r) => org.nameOf(r.employeeId) }, { key: "t", head: "Action", cell: (r) => <span className="font-medium">{r.title}</span>, value: (r) => r.title }, { key: "s", head: "Status", cell: (r) => <Status value={r.status} />, value: (r) => r.status }, { key: "r", head: "Result", cell: (r) => <span className="block max-w-sm truncate" title={r.result}>{r.result}</span>, value: (r) => r.result }]} />}</Load></Panel>;
}

export default function AssistantPage() {
  const me = useMe();
  const manage = me.can("ai.manage");
  return (
    <Page title="AI assistant" about="It can only see and do what you can.">
      <PageTabs tabs={[{ key: "chat", name: "Chat", body: <Chat /> }, { key: "knowledge", name: "Knowledge", show: manage, body: <Knowledge /> }, { key: "setup", name: "Setup", show: manage, body: <Setup /> }, { key: "log", name: "Action log", show: manage || me.can("admin.audit"), body: <Log /> }]} />
    </Page>
  );
}
