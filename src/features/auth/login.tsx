"use client";

import { CalendarCheck, HeartPulse, Loader2, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Chip } from "@/components/kit/page";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

const ERRORS: Record<string, string> = { sso: "Company sign-in did not work. Please try again.", email: "Your sign-in service did not share a verified email.", unknown: "There is no account with this email. Ask HR to add you." };
const DEMO: [string, string][] = [["HR admin", "nusrat.jahan"], ["Director", "mahbub.alam"], ["Finance", "tasnim.rahman"], ["IT admin", "arif.hossain"], ["Plant manager", "rafiqul.islam"], ["Employee", "sumi.akter"]];
const FLOAT = [{ icon: CalendarCheck, tone: "bg-mint text-mint-ink", title: "Time off approved", text: "Two days with your family" }, { icon: Wallet, tone: "bg-yellow text-yellow-ink", title: "Payslip ready", text: "Paid to your bKash account" }, { icon: HeartPulse, tone: "bg-pink text-pink-ink", title: "How are you today?", text: "A private check-in, just for you" }];

export function LoginForm({ error, demo }: { error: string; demo: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const options = api.auth.options.useQuery();
  const login = api.auth.login.useMutation({ meta: { quiet: true }, onSuccess: () => { window.location.href = "/"; } });
  const busy = login.isPending || login.isSuccess;
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="bg-aurora relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <Logo className="text-ink" />
        <div>
          <h1 className="max-w-md text-[2.75rem] leading-[1.08] font-extrabold text-ink">People, pay and care in one place</h1>
          <p className="mt-4 max-w-sm text-base text-ink/75">From the first interview to the last payslip, for office, plant and field teams.</p>
          <ul className="mt-10 flex max-w-sm flex-col gap-3">
            {FLOAT.map(({ icon: Icon, tone, title, text }, i) => (
              <li key={title} style={{ marginLeft: i * 28 }} className="flex items-center gap-3 rounded-2xl border border-white/70 bg-white/75 p-3 dark:border-white/10 dark:bg-card/80 shadow-card backdrop-blur">
                <span className={`grid size-10 place-items-center rounded-xl ${tone}`}><Icon className="size-5" /></span>
                <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-ink/70">Made for Bangladesh labour law, tax and pay days.</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Logo className="mb-10 lg:hidden" />
          <h2 className="text-2xl font-bold">Welcome back</h2>
          <p className="mt-1 text-sm text-muted-foreground">Sign in with your work email.</p>
          {error && <p role="alert" className="mt-4 rounded-xl bg-pink px-3 py-2 text-sm text-pink-ink">{ERRORS[error] ?? ERRORS.sso}</p>}
          {options.data?.passwordLogin !== false && (
            <form className="mt-6 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); login.mutate({ email, password }); }}>
              <div className="flex flex-col gap-1.5"><Label htmlFor="email">Work email</Label><Input id="email" type="email" required autoComplete="username" className="h-11 bg-card" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="password">Password</Label><Input id="password" type="password" required autoComplete="current-password" className="h-11 bg-card" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              {login.error && <p role="alert" className="text-sm text-destructive">{login.error.message}</p>}
              <Button type="submit" size="lg" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Sign in</Button>
            </form>
          )}
          {options.data?.sso && <Button asChild variant="outline" size="lg" className="mt-3 w-full"><a href="/api/sso/start">Continue with {options.data.ssoLabel}</a></Button>}
          {demo && (
            <div className="mt-8 rounded-2xl border bg-card p-4">
              <p className="text-sm font-semibold">Try a demo account</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Choose a role to fill in its email. The password is SEED_PASSWORD in your .env.local file.</p>
              <div className="mt-3 flex flex-wrap gap-1.5">{DEMO.map(([name, user]) => <button key={user} type="button" onClick={() => { setEmail(`${user}@radiant.example`); document.getElementById("password")?.focus(); }}><Chip tone="lavender" className="py-1 hover:brightness-95">{name}</Chip></button>)}</div>
            </div>
          )}
          <p className="mt-6 text-center text-xs text-muted-foreground"><Link className="underline underline-offset-2" href="/speak-up">Report a concern in private</Link><span aria-hidden> · </span><Link className="underline underline-offset-2" href="/careers">See open jobs</Link></p>
        </div>
      </section>
    </main>
  );
}
