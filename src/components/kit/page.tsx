"use client";

import type { LucideIcon } from "lucide-react";
import { AlertCircle, ArrowRight, Inbox } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, label } from "@/lib/format";
import { statusTone, tone, type Tone } from "./tone";

/** The heading every screen starts with. */
export function Page({ title, about, actions, children }: { title: string; about?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
      <title>{`${title} | Impala HRMS`}</title>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] leading-tight font-bold">{title}</h1>
          {about && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{about}</p>}
        </div>
        {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Panel({ title, hint, action, children, className, flush }: { title?: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-2xl border bg-card shadow-card", className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            <h2 className="text-[0.95rem] font-semibold">{title}</h2>
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={cn("min-w-0 flex-1", flush ? "pb-2" : "px-5 pb-5", !title && !action && !flush && "pt-5")}>{children}</div>
    </section>
  );
}

export function Stat({ icon: Icon, name, value, sub, tone: t = "lavender", good, href }: { icon: LucideIcon; name: string; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone; good?: boolean; href?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <span className={cn("grid size-9 place-items-center rounded-xl", tone(t))}>
          <Icon className="size-[18px]" />
        </span>
        {href && <ArrowRight className="size-4 text-muted-foreground opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />}
      </div>
      <p className="mt-3 text-[0.8rem] text-muted-foreground">{name}</p>
      <p className="mt-0.5 text-2xl leading-tight font-bold tracking-tight">{value}</p>
      {sub && <p className={cn("mt-1 text-xs font-medium", good === undefined ? "text-muted-foreground" : good ? "text-success" : "text-destructive")}>{sub}</p>}
    </>
  );
  const box = "group block rounded-2xl border bg-card p-4 shadow-card transition";
  return href ? <Link href={href} className={cn(box, "hover:-translate-y-0.5 hover:border-ring")}>{body}</Link> : <div className={box}>{body}</div>;
}
export const Stats = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{children}</div>;

export const Chip = ({ children, tone: t = "gray", className }: { children: React.ReactNode; tone?: string; className?: string }) => <span className={cn("inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tone(t), className)}>{children}</span>;
export const Status = ({ value, name }: { value: string; name?: string }) => <Chip tone={statusTone(value)}>{name ?? label(value)}</Chip>;

export function Empty({ icon: Icon = Inbox, title, body, action, small }: { icon?: LucideIcon; title: string; body?: string; action?: React.ReactNode; small?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", small ? "gap-1.5 py-6" : "gap-2 py-12")}>
      <span className="grid size-11 place-items-center rounded-2xl bg-lavender text-lavender-ink">
        <Icon className="size-5" />
      </span>
      <p className="mt-1 text-sm font-semibold">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Shows a skeleton, an error with a retry, or the data. */
export function Load<T>({ q, children, rows = 4 }: { q: { data: T | undefined; error: { message: string } | null; refetch: () => unknown }; children: (data: T) => React.ReactNode; rows?: number }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error)
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border bg-card py-12 text-center">
        <AlertCircle className="size-6 text-destructive" />
        <p className="text-sm font-medium">{q.error.message}</p>
        <Button variant="outline" size="sm" onClick={() => q.refetch()}>Try again</Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14 rounded-2xl" />)}
    </div>
  );
}

export type Tab = { key: string; name: string; count?: number; show?: boolean; body: React.ReactNode };
/** Tabs that live in the address bar, so a link or a refresh opens the same one. */
export function PageTabs({ tabs, param = "tab" }: { tabs: Tab[]; param?: string }) {
  const [router, path, q] = [useRouter(), usePathname(), useSearchParams()];
  const shown = tabs.filter((t) => t.show !== false);
  const value = shown.find((t) => t.key === q.get(param))?.key ?? shown[0]?.key;
  return (
    <Tabs value={value} onValueChange={(v) => { const next = new URLSearchParams({ [param]: v }); router.replace(`${path}?${next}`, { scroll: false }); }} className="gap-5">
      <div className="no-scrollbar no-print -mx-1 overflow-x-auto px-1 pb-1">
        <TabsList className="h-10! rounded-xl border bg-card p-1 shadow-card">
          {shown.map((t) => (
            <TabsTrigger key={t.key} value={t.key} className="rounded-lg px-3.5 data-active:bg-ink! data-active:text-ink-foreground!">
              {t.name}
              {t.count ? <span className="rounded-full bg-pink px-1.5 text-[11px] font-bold text-pink-ink">{t.count}</span> : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {shown.map((t) => <TabsContent key={t.key} value={t.key} className="flex min-w-0 flex-col gap-5">{t.key === value && t.body}</TabsContent>)}
    </Tabs>
  );
}

/** A button that asks first. Use it for anything that can't be undone. */
export function Confirm({ title, body, yes = "Delete", onYes, children, ...button }: { title: string; body: string; yes?: string; onYes: () => void; children: React.ReactNode } & Omit<React.ComponentProps<typeof Button>, "title">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" {...button} onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{children}</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onYes}>{yes}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const Meter = ({ value, tone: color = "var(--primary)", className }: { value: number; tone?: string; className?: string }) => (
  <div className={cn("h-2 w-full overflow-hidden rounded-full bg-lavender", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
    <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
  </div>
);
/** Label and value pairs. */
export const Facts = ({ items, columns = 2 }: { items: [string, React.ReactNode][]; columns?: 1 | 2 | 3 }) => (
  <dl className={cn("grid gap-x-6 gap-y-3 text-sm", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3")}>
    {items.map(([k, v]) => (
      <div key={k} className="min-w-0">
        <dt className="text-xs text-muted-foreground">{k}</dt>
        <dd className="mt-0.5 font-medium break-words">{v || "Not set"}</dd>
      </div>
    ))}
  </dl>
);
/** Shows plain text with "## " headings and "- " lists. It never renders HTML. */
export const Prose = ({ text, className }: { text: string; className?: string }) => (
  <div className={cn("flex flex-col gap-2 text-sm leading-relaxed", className)}>
    {text.split(/\n{2,}/).map((block, i) => (
      <Fragment key={i}>
        {block.split("\n").map((l, j) => l.startsWith("## ") ? <h3 key={j} className="mt-2 text-[0.95rem] font-semibold">{l.slice(3)}</h3> : /^[-•] /.test(l) ? <p key={j} className="flex gap-2"><span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />{l.slice(2)}</p> : <p key={j}>{l}</p>)}
      </Fragment>
    ))}
  </div>
);
