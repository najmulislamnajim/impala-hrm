import { ArrowRight, Check, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { tone } from "@/components/kit/tone";
import { CareersFrame } from "@/features/careers/frame";
import { fmtDay } from "@/lib/dates";
import { cn, plural } from "@/lib/format";
import { createCaller } from "@/server/root";

export const metadata: Metadata = { title: "Careers", description: "Open jobs and what it is like to work with us." };
export default async function CareersPage() {
  await connection();
  const p = await createCaller({ viewer: null, ip: "page" }).careers.page();
  return (
    <CareersFrame company={p.company}>
      <section className={cn("rounded-3xl px-6 py-14 text-center", tone(p.color))}><h1 className="mx-auto max-w-2xl text-4xl font-bold tracking-tight text-balance">{p.headline}</h1><p className="mx-auto mt-4 max-w-xl">{p.intro}</p><ul className="mt-6 flex flex-wrap justify-center gap-2">{p.perks.map((x) => <li key={x} className="flex items-center gap-1.5 rounded-full bg-card px-4 py-1.5 text-sm font-medium text-foreground"><Check className="size-4 text-success" />{x}</li>)}</ul></section>
      <h2 className="mt-10 mb-4 text-xl font-bold">{p.jobs.length ? plural(p.jobs.length, "open job") : "No open jobs right now"}</h2>
      {!p.jobs.length && <p className="text-muted-foreground">Please come back soon.</p>}
      <ul className="flex flex-col gap-3">{p.jobs.map((j) => <li key={j.slug}><Link href={`/careers/${j.slug}`} className="flex items-center gap-4 rounded-2xl border bg-card p-5 shadow-card transition hover:border-ring"><span className="min-w-0 flex-1"><span className="block font-semibold">{j.title}</span><span className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground"><span>{j.company}, {j.department}</span><span className="flex items-center gap-1"><MapPin className="size-3.5" />{j.site}</span><span>{j.minExp ? `${j.minExp}+ years` : "No experience needed"}</span>{j.closesOn && <span>Apply by {fmtDay(j.closesOn)}</span>}</span></span><ArrowRight className="size-5 shrink-0" /></Link></li>)}</ul>
    </CareersFrame>
  );
}
