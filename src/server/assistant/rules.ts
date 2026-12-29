import { addDays, today, weekday } from "@/lib/dates";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Dates written in everyday English or Banglish, in the order they appear. */
export function findDates(text: string, now = today()): string[] {
  const out: { at: number; day: string }[] = [];
  const add = (re: RegExp, f: (m: RegExpMatchArray) => string | null) => { for (const m of text.matchAll(re)) { const d = f(m); if (d) out.push({ at: m.index, day: d }); } };
  const s = text.toLowerCase();
  add(/\b\d{4}-\d{2}-\d{2}\b/g, (m) => (Number.isNaN(Date.parse(m[0])) ? null : m[0]));
  const md = (d: string, mon: string) => {
    const n = MONTHS.indexOf(mon.slice(0, 3).toLowerCase()) + 1;
    if (!n || Number(d) > 31 || !Number(d)) return null;
    const make = (y: number) => `${y}-${String(n).padStart(2, "0")}-${d.padStart(2, "0")}`;
    const y = Number(now.slice(0, 4));
    const day = make(y) < now ? make(y + 1) : make(y);
    return new Date(day).toISOString().startsWith(day) ? day : null;
  };
  add(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, (m) => md(m[1], m[2]));
  add(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?!\d)/gi, (m) => md(m[2], m[1]));
  for (const m of s.matchAll(/\b(day after tomorrow|porshu|tomorrow|agami ?kal|kalke|kal|today|ajke|aj)\b/g)) out.push({ at: m.index, day: addDays(now, /day after|porshu/.test(m[0]) ? 2 : /^aj|today/.test(m[0]) ? 0 : 1) });
  for (const m of s.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g)) out.push({ at: m.index, day: addDays(now, ((DAYS.indexOf(m[1]) - weekday(now) + 6) % 7) + 1) });
  return out.sort((a, b) => a.at - b.at).map((x) => x.day);
}
export type Intent = { tool: string; input: Record<string, unknown> } | { ask: string } | null;
const after = (text: string, re: RegExp) => text.match(re)?.[1]?.trim().replace(/[?.!]+$/, "") ?? "";

/** Understands common requests without the AI service. */
export function understand(text: string): Intent {
  const s = text.toLowerCase();
  const dates = findDates(text);
  const amount = Number(s.replace(/,/g, "").match(/(?:৳|tk\.?|bdt)\s*(\d+)|(\d{2,})\s*(?:tk|taka|bdt|৳)/)?.slice(1).find(Boolean) ?? 0);
  const leave = /\b(leave|time off|day off|chuti|holiday|vacation)\b/.test(s);

  const verdict = s.match(/\b(approve|decline|reject)\b/);
  if (verdict && leave) {
    const person = after(text, /(?:approve|decline|reject)\s+(.+?)(?:'s|’s)?\s+(?:leave|time off|request|chuti)/i) || after(text, /(?:for|of|from)\s+([A-Za-z .]+)$/i);
    return person ? { tool: "decide_leave", input: { person, approve: verdict[1] === "approve" } } : { ask: "Whose request should I decide on?" };
  }
  if (/\b(waiting|pending|approvals?|to approve)\b/.test(s)) return { tool: "waiting_approvals", input: {} };
  if (/\b(who|ke|kara)\b.*\b(away|off|leave|chuti)/.test(s)) return { tool: "who_is_away", input: { from: dates[0] ?? today(), to: dates[1] ?? (/\bweek\b/.test(s) ? addDays(dates[0] ?? today(), 6) : (dates[0] ?? today())) } };
  if (leave && /\b(take|need|want|request|apply|book|lagbe|chai|nibo|korte)\b/.test(s) && !/\b(how many|balance|koto|policy|rule|can i)\b/.test(s)) {
    if (!dates.length) return { ask: "Which dates do you need? For example: casual leave from 12 January to 14 January." };
    const type = s.match(/\b(casual|sick|earned|annual|maternity|paternity|unpaid)\b/)?.[1] ?? "casual";
    return { tool: "request_leave", input: { type: type === "annual" ? "earned" : type, from: dates[0], to: dates[1] ?? dates[0], reason: after(text, /\b(?:because|for)\s+((?!\d).+)$/i) } };
  }
  if (leave && /\b(how many|balance|left|koto|baki|my)\b/.test(s) && !/\b(policy|rule)\b/.test(s)) return { tool: "my_leave", input: {} };
  if (/\b(public holidays?|next holiday|holidays?)\b/.test(s)) return { tool: "holidays", input: {} };
  if (/\b(expense|claim|khoroch|reimburse)\b/.test(s) && amount) {
    const kind = [["Travel", /travel|taxi|uber|bus|cng|fuel|jatayat/], ["Meals", /meal|food|lunch|dinner|khabar/], ["Hotel", /hotel/], ["Medical", /medical|medicine|doctor/], ["Office supplies", /supplies|stationery|paper/], ["Client visit", /client/], ["Training", /training|course/]].find(([, re]) => (re as RegExp).test(s))?.[0] ?? "Other";
    return { tool: "submit_expense", input: { category: kind, amount, date: dates[0] && dates[0] <= today() ? dates[0] : today(), note: text.slice(0, 200) } };
  }
  if (/\b(remind me|create a task|add a task|new task|task banao|make a task)\b/.test(s)) {
    const title = after(text, /(?:remind me to|task(?: to| for me to|:)?|task banao:?)\s+(.+)$/i).replace(/\s+(?:by|on|before)\s+(?:the\s+)?(?:\d.*|tomorrow|today|sunday|monday|tuesday|wednesday|thursday|friday|saturday|jan.*|feb.*|mar.*|apr.*|may.*|jun.*|jul.*|aug.*|sep.*|oct.*|nov.*|dec.*)$/i, "");
    return title ? { tool: "create_task", input: { title: title[0].toUpperCase() + title.slice(1), ...(dates[0] ? { dueOn: dates[0] } : {}) } } : { ask: "What should the task say?" };
  }
  if (/\b(1:1|one.on.one|meeting)\b/.test(s) && /\b(book|schedule|set up|arrange)\b/.test(s)) {
    const person = after(text, /with\s+([A-Za-z. ]+?)(?=\s+(?:on|at|tomorrow|today|next|this|for|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|\s+\d|$)/i);
    const t = s.match(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/) ?? s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (!person || !dates.length) return { ask: "Who is it with, and on which day? For example: book a 1:1 with Tania tomorrow at 3 pm." };
    const h = t ? (Number(t[1]) % (t[3] ? 12 : 24)) + (t[3] === "pm" ? 12 : 0) : 11;
    return { tool: "book_one_on_one", input: { person, date: dates[0], time: `${String(h).padStart(2, "0")}:${t?.[2] ?? "00"}` } };
  }
  if (/\b(payslip|salary|net pay|beton)\b/.test(s) && /\b(my|amar|last|latest|this)\b/.test(s)) return { tool: "my_payslip", input: {} };
  if (/\b(team|who is in|who is late|present|absent)\b/.test(s) && /\b(today|now|aj|ajke)\b/.test(s)) return { tool: "team_today", input: {} };
  if (/\b(my|amar)\b.*\battendance\b|\battendance\b.*\b(my|amar)\b/.test(s)) return { tool: "my_attendance", input: { month: today().slice(0, 7) } };
  if (/\b(my|amar)\b.*\btasks?\b|\btasks?\b.*\b(have|open|today)\b/.test(s)) return { tool: "my_tasks", input: {} };
  if (/\b(headcount|turnover|how many (people|employees))\b/.test(s)) return { tool: "headcount", input: {} };
  const who = after(text, /(?:who is|find|contact(?: for| of)?|email(?: of| for)|phone(?: of| for)?)\s+([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+)*)/);
  if (who) return { tool: "find_person", input: { name: who } };
  return null;
}
