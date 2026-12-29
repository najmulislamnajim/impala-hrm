import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Chip, Facts, Prose } from "@/components/kit/page";
import { Apply } from "@/features/careers/apply";
import { CareersFrame } from "@/features/careers/frame";
import { fmtDay } from "@/lib/dates";
import { plural, taka } from "@/lib/format";
import { createCaller } from "@/server/root";

const load = cache((slug: string) => createCaller({ viewer: null, ip: "page" }).careers.job({ slug }).catch(() => null));
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).slug))?.title ?? "Job" };
}
export default async function JobPage({ params }: Props) {
  const j = await load((await params).slug);
  if (!j) notFound();
  return (
    <CareersFrame company={j.company}>
      <Link href="/careers" className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:underline"><ArrowLeft className="size-4" />All jobs</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{j.title}</h1>
      <p className="mt-1 text-muted-foreground">{j.company}, {j.department}</p>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
        <article className="rounded-2xl border bg-card p-6 shadow-card"><Facts items={[["Where", j.address || j.site], ["Seats", String(j.seats)], ["Experience", j.minExp ? `${plural(j.minExp, "year")} or more` : "Not needed"], ["Salary a month", j.salaryMax ? `${taka(j.salaryMin)} to ${taka(j.salaryMax)}` : "To be agreed"], ["Apply by", j.closesOn ? fmtDay(j.closesOn) : "Open until filled"]]} /><Prose text={j.description} className="mt-6" /><div className="mt-5 flex flex-wrap gap-1.5">{j.skills.map((s) => <Chip key={s} tone="lavender">{s}</Chip>)}</div></article>
        <Apply slug={j.slug} />
      </div>
    </CareersFrame>
  );
}
