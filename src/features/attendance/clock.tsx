"use client";

import { Loader2, LogIn, LogOut, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { Chip, Panel } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtTime } from "@/lib/dates";
import { hours } from "@/lib/format";

const locate = () => new Promise<{ lat: number; lng: number } | null>((done) => {
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lng: p.coords.longitude }), () => done(null), { timeout: 6000, maximumAge: 60_000 });
});

/** Clock in and out, with the place when the person shares it. */
export function ClockCard() {
  const status = api.attendance.status.useQuery();
  const clock = api.attendance.clock.useMutation();
  const [finding, setFinding] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick);
    const every = setInterval(tick, 20_000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, []);
  const day = status.data?.day;
  const working = Boolean(status.data?.working);
  const min = day?.inAt ? (working ? Math.max(0, ((now ?? day.inAt.getTime()) - day.inAt.getTime()) / 60_000) : day.workedMin) : 0;
  const busy = finding || clock.isPending;
  const finished = Boolean(day?.outAt);
  return (
    <Panel title="Your work day" action={<Chip tone={working ? "mint" : finished ? "sky" : "gray"}>{working ? "At work" : finished ? "Finished" : "Not in yet"}</Chip>}>
      <p className="text-4xl font-bold tracking-tight tabular-nums">{hours(min)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{day?.inAt ? `In at ${fmtTime(day.inAt)}${day.outAt ? `, out at ${fmtTime(day.outAt)}` : ""}${day.lateMin ? `, ${day.lateMin} min late` : ""}` : "Clock in when you start."}</p>
      <Button className="mt-4 w-full" variant={working ? "outline" : "default"} disabled={busy || finished || !status.data} onClick={async () => { setFinding(true); const at = await locate(); setFinding(false); clock.mutate({ ...(at ?? {}), mobile: /Mobi|Android/i.test(navigator.userAgent) }); }}>
        {busy ? <Loader2 className="animate-spin" /> : working ? <LogOut /> : <LogIn />}
        {working ? "Clock out" : "Clock in"}
      </Button>
      <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground"><MapPin className="size-3" />Your browser asks before it shares your location.</p>
    </Panel>
  );
}
