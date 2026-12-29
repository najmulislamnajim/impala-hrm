"use client";

import { Printer } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/components/kit/form";
import { useOrg } from "@/components/kit/org";
import { Load, Status } from "@/components/kit/page";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDay, fmtMonth } from "@/lib/dates";
import { cn, taka } from "@/lib/format";

const BN: Record<string, string> = { basic: "মূল বেতন", house: "বাড়ি ভাড়া", medical: "চিকিৎসা ভাতা", transport: "যাতায়াত ভাতা", overtime: "ওভারটাইম", attendance: "হাজিরা বোনাস", expenses: "খরচ ফেরত", hours: "কাজের ঘণ্টা", absence: "অনুপস্থিতি ও বিনা বেতনে ছুটি", pf: "ভবিষ্য তহবিল", tax: "আয়কর", loan: "ঋণ বা অগ্রিম", benefit: "সুবিধা", festival: "উৎসব বোনাস", profit_share: "মুনাফার অংশ" };
const T = {
  en: { title: "Payslip", id: "Employee ID", job: "Job", dept: "Department", joined: "Joined", paid: "Paid on", by: "Paid by", tin: "TIN", earn: "Earnings", cut: "Deductions", gross: "Total earnings", less: "Total deductions", net: "Net pay", company: "Paid by the company on top", auto: "Made by the HR system. No signature is needed.", none: "No deductions" },
  bn: { title: "বেতন রসিদ", id: "কর্মী নম্বর", job: "পদবি", dept: "বিভাগ", joined: "যোগদান", paid: "পরিশোধের তারিখ", by: "মাধ্যম", tin: "টিআইএন", earn: "আয়", cut: "কর্তন", gross: "মোট আয়", less: "মোট কর্তন", net: "নিট বেতন", company: "কোম্পানির বাড়তি অংশ", auto: "এইচআর সিস্টেমে তৈরি। স্বাক্ষরের প্রয়োজন নেই।", none: "কোনো কর্তন নেই" },
};
const KIND = { salary: ["Salary", "বেতন"], festival: ["Festival bonus", "উৎসব বোনাস"], profit_share: ["Profit share", "মুনাফার অংশ"] };
export const METHOD: Record<string, string> = { bank: "Bank", bkash: "bKash", nagad: "Nagad", cash: "Cash" };

export function Slip({ id, onClose }: { id: string; onClose: () => void }) {
  const org = useOrg();
  const [lang, setLang] = useState<"en" | "bn" | "both">("both");
  const q = api.payroll.payslip.useQuery({ id }, { retry: false });
  const bn = lang === "bn";
  const t = (k: keyof typeof T.en) => (lang === "both" ? `${T.en[k]} / ${T.bn[k]}` : T[lang][k]);
  const money = (n: number) => (bn ? `৳${Math.round(n).toLocaleString("bn-BD")}` : taka(n));
  const month = (m: string) => (bn ? new Intl.DateTimeFormat("bn-BD", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01`)) : fmtMonth(m));
  const line = (l: { key: string; label: string }) => { const extra = /\(([^)]*)\)/.exec(l.label)?.[0] ?? ""; const b = BN[l.key]; return bn ? (b ? `${b} ${extra}`.trim() : l.label) : lang === "both" && b ? `${l.label} / ${b}` : l.label; };
  return (
    <Modal open wide onClose={onClose} title="Payslip">
      <Load q={q}>
        {(s) => {
          const list = (rows: typeof s.earnings) => rows.map((l, i) => <div key={i} className="flex justify-between gap-3 border-b py-1.5 last:border-0"><dt>{line(l)}</dt><dd className="shrink-0 tabular-nums">{money(l.amount)}</dd></div>);
          const total = (k: "gross" | "less", n: number) => <p className="mt-2 flex justify-between border-t-2 pt-2 font-semibold"><span>{t(k)}</span><span className="tabular-nums">{money(n)}</span></p>;
          const facts: [string, string][] = [[t("id"), s.employee.code], [t("job"), bn && s.employee.titleBn ? s.employee.titleBn : s.employee.title], [t("dept"), org.deptOf(s.employee.departmentId)], [t("joined"), fmtDay(s.employee.joinedOn)], [t("paid"), fmtDay(s.payOn)], [t("by"), [METHOD[s.employee.payMethod], s.employee.payAccount].filter(Boolean).join(" ")]];
          if (s.employee.tin) facts.push([t("tin"), s.employee.tin]);
          return (
            <>
              <div className="no-print flex justify-between"><div className="flex gap-1" role="group" aria-label="Language">{([["both", "Both"], ["en", "English"], ["bn", "বাংলা"]] as const).map(([k, n]) => <Button key={k} size="sm" variant={lang === k ? "default" : "outline"} onClick={() => setLang(k)}>{n}</Button>)}</div><Button size="sm" variant="outline" onClick={() => window.print()}><Printer />Print or PDF</Button></div>
              <article className="paper rounded-2xl border p-6 text-sm">
                <header className="flex items-start justify-between gap-4 border-b pb-4"><div><Logo /><p className="mt-2 font-semibold">{s.company.name}</p><p className="text-xs text-muted-foreground">{s.company.address}</p></div><div className="text-right"><p className="text-lg font-bold">{t("title")}</p><p>{month(s.month)}</p><p className="text-xs text-muted-foreground">{KIND[s.kind][bn ? 1 : 0]}</p>{s.status !== "paid" && <Status value={s.status} />}</div></header>
                <p className="mt-4 text-base font-bold">{s.employee.name}{s.employee.nameBn && <span className="ml-2 font-normal">{s.employee.nameBn}</span>}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
                <div className="mt-5 grid gap-6 sm:grid-cols-2"><section><h3 className="mb-1 font-semibold">{t("earn")}</h3><dl>{list(s.earnings)}</dl>{total("gross", s.gross)}</section><section><h3 className="mb-1 font-semibold">{t("cut")}</h3><dl>{s.deductions.length ? list(s.deductions) : <p className="py-1.5 text-muted-foreground">{t("none")}</p>}</dl>{total("less", s.gross - s.net)}</section></div>
                <p className={cn("mt-5 flex items-center justify-between rounded-xl bg-lavender px-4 py-3 text-lavender-ink")}><span className="font-semibold">{t("net")}</span><span className="text-2xl font-bold tabular-nums">{money(s.net)}</span></p>
                {s.employer.length > 0 && <section className="mt-4 text-xs text-muted-foreground"><h3 className="font-semibold">{t("company")}</h3><dl>{list(s.employer)}</dl></section>}
                <p className="mt-4 text-xs text-muted-foreground">{t("auto")}</p>
              </article>
            </>
          );
        }}
      </Load>
    </Modal>
  );
}
