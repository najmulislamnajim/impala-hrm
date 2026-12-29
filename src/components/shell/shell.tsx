"use client";

import { Bell, KeyRound, LogOut, Menu, Plus, Search, Sparkles, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FormModal } from "@/components/kit/form";
import { Face, useMe, useOrg } from "@/components/kit/org";
import { Empty } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, Command } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { ago } from "@/lib/dates";
import { cn } from "@/lib/format";
import { Logo } from "./logo";
import { visibleNav } from "./nav";

/** Keeps the current page visible in a long menu. */
const show = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });
function Sidebar({ onPick }: { onPick?: () => void }) {
  const [me, org, path] = [useMe(), useOrg(), usePathname()];
  return (
    <div className="flex h-full flex-col">
      <Link href="/" onClick={onPick} className="px-5 pt-5 pb-4"><Logo /></Link>
      <nav aria-label="Main" className="thin-scroll flex-1 overflow-y-auto px-3 pb-6">
        {visibleNav(me.permissions, org.modulesOff).map((g) => (
          <div key={g.group} className="mb-3">
            {g.group && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground">{g.group}</p>}
            {g.items.map(({ href, name, icon: Icon }) => {
              const on = href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
              return (
                <Link key={href} href={href} onClick={onPick} ref={on ? show : undefined} aria-current={on ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-xl px-3 py-[7px] text-[0.84rem] font-medium text-foreground/75 transition-colors hover:bg-secondary hover:text-foreground", on && "bg-lavender font-semibold text-lavender-ink hover:bg-lavender hover:text-lavender-ink")}>
                  <Icon className="size-[17px]" strokeWidth={on ? 2.4 : 1.9} />
                  {name}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t px-5 py-3 text-xs text-muted-foreground">{org.company?.name}</div>
    </div>
  );
}

function Finder({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const [q, setQ] = useState("");
  const [me, org, router] = [useMe(), useOrg(), useRouter()];
  const found = api.org.search.useQuery({ q }, { enabled: q.trim().length > 1 });
  const go = (href: string) => { setOpen(false); setQ(""); router.push(href); };
  const pages = visibleNav(me.permissions, org.modulesOff).flatMap((g) => g.items);
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Find people and pages">
      <Command shouldFilter={false}>
        <CommandInput value={q} onValueChange={setQ} placeholder="Search people, skills and pages" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          {q.trim().length > 1 && (found.data?.length ?? 0) > 0 && (
            <CommandGroup heading="People">
              {found.data!.map((p) => <CommandItem key={p.id} value={p.id} onSelect={() => go(`/people/${p.id}`)}><Face name={p.name} size="sm" /><span className="font-medium">{p.name}</span><span className="text-xs text-muted-foreground">{p.title}</span></CommandItem>)}
            </CommandGroup>
          )}
          <CommandGroup heading="Pages">
            {pages.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8).map(({ href, name, icon: Icon }) => <CommandItem key={href} value={href} onSelect={() => go(href)}><Icon />{name}</CommandItem>)}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

function Bells() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const list = api.org.notifications.useQuery(undefined, { refetchInterval: 60_000 });
  const read = api.org.readNotifications.useMutation();
  const fresh = list.data?.filter((n) => !n.readAt).length ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={fresh ? `${fresh} new notifications` : "Notifications"} className="relative">
          <Bell />
          {fresh > 0 && <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">{fresh > 9 ? "9+" : fresh}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] gap-0 p-0">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          {fresh > 0 && <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => read.mutate({})}>Mark all as read</Button>}
        </div>
        <div className="thin-scroll max-h-96 overflow-y-auto">
          {!list.data?.length ? <Empty small icon={Bell} title="You are up to date" /> : list.data.map((n) => (
            <button key={n.id} type="button" className="flex w-full gap-3 border-b px-4 py-3 text-left last:border-0 hover:bg-secondary" onClick={() => { if (!n.readAt) read.mutate({ id: n.id }); setOpen(false); router.push(n.href); }}>
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-border" : "bg-primary")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm", !n.readAt && "font-semibold")}>{n.title}</span>
                {n.body && <span className="line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>}
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{ago(n.createdAt)}</span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [me, router] = [useMe(), useRouter()];
  const [menu, setMenu] = useState(false);
  const [find, setFind] = useState(false);
  const [password, setPassword] = useState(false);
  const logout = api.auth.logout.useMutation({ onSuccess: () => { window.location.href = "/login"; } });
  const change = api.auth.changePassword.useMutation();
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind(true); } };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const quick = [
    { name: "Ask for time off", href: "/time-off?new=1" }, { name: "Add an expense", href: "/expenses?new=1" }, { name: "New task", href: "/tasks?new=1" }, { name: "Plan a 1:1", href: "/one-on-ones?new=1" },
    ...(me.can("people.manage") ? [{ name: "Add an employee", href: "/people?new=1" }] : []), ...(me.can("hiring.manage") ? [{ name: "Post a job", href: "/hiring?tab=jobs&new=1" }] : []),
  ];
  return (
    <div className="bg-app min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-white">Skip to the page</a>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 border-r bg-card/80 backdrop-blur lg:block"><Sidebar /></aside>
      <Sheet open={menu} onOpenChange={setMenu}><SheetContent side="left" className="w-64 p-0"><SheetTitle className="sr-only">Menu</SheetTitle><Sidebar onPick={() => setMenu(false)} /></SheetContent></Sheet>
      <div className="lg:pl-60 print:pl-0">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border/60 bg-background/75 px-4 backdrop-blur-md sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open the menu" onClick={() => setMenu(true)}><Menu /></Button>
          <button type="button" onClick={() => setFind(true)} className="flex h-10 w-full max-w-sm min-w-0 items-center gap-2 rounded-xl border bg-card px-3 text-sm text-muted-foreground transition hover:border-ring">
            <Search className="size-4" />
            <span className="truncate">Search people and pages</span>
            <kbd className="ml-auto hidden rounded-md border bg-muted px-1.5 text-[11px] sm:block">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Button variant="secondary" size="default" asChild className="hidden sm:inline-flex"><Link href="/assistant"><Sparkles />Ask AI</Link></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="icon" aria-label="Create something new"><Plus /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">{quick.map((x) => <DropdownMenuItem key={x.href} onSelect={() => router.push(x.href)}>{x.name}</DropdownMenuItem>)}</DropdownMenuContent>
            </DropdownMenu>
            <Bells />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="Your account"><Face name={me.name} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel><span className="block text-sm font-semibold text-foreground">{me.name}</span><span className="block text-xs font-normal">{me.title}, {me.role.name}</span></DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push(`/people/${me.id}`)}><UserRound />Your profile</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPassword(true)}><KeyRound />Change password</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => logout.mutate()}><LogOut />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="main" className="px-4 py-6 sm:px-6 lg:px-8 print:p-0">{children}</main>
      </div>
      <Finder open={find} setOpen={setFind} />
      <FormModal open={password} onClose={() => setPassword(false)} title="Change your password" about="You stay signed in here and are signed out everywhere else." submit="Change password" columns={1} fields={[{ name: "current", label: "Current password", type: "password", required: true }, { name: "next", label: "New password", type: "password", required: true, hint: "At least 10 characters" }]} onSubmit={(v) => change.mutateAsync({ current: v.current, next: v.next })} />
    </div>
  );
}
