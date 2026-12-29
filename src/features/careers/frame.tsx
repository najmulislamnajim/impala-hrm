import Link from "next/link";
import { Logo } from "@/components/shell/logo";

export const CareersFrame = ({ company, children }: { company: string; children: React.ReactNode }) => (
  <div className="min-h-dvh bg-app">
    <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5"><Link href="/careers" aria-label="All jobs"><Logo /></Link><span className="text-sm font-medium">{company} careers</span></header>
    <main className="mx-auto max-w-5xl px-5 pb-16">{children}</main>
  </div>
);
