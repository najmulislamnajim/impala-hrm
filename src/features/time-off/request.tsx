"use client";

import { AlertTriangle, CalendarCheck } from "lucide-react";
import { useState } from "react";
import { Choice, DatePick, PeoplePick } from "@/components/kit/fields";
import { Modal } from "@/components/kit/form";
import { useMe, useOrg } from "@/components/kit/org";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmtShort } from "@/lib/dates";
import { num, plural } from "@/lib/format";

/** The request form. It shows the days, the balance and any clash before the person sends it. */
export function LeaveForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [me, org] = [useMe(), useOrg()];
  const [f, setF] = useState({ employeeId: "", typeId: "", from: "", to: "", halfDay: false, reason: "" });
  const types = api.leave.types.useQuery();
  const send = api.leave.request.useMutation({ onSuccess: () => { onClose(); setF({ employeeId: "", typeId: "", from: "", to: "", halfDay: false, reason: "" }); } });
  const input = { typeId: f.typeId, from: f.from, to: f.halfDay ? f.from : f.to, halfDay: f.halfDay, reason: f.reason, ...(f.employeeId ? { employeeId: f.employeeId } : {}) };
  const ready = Boolean(input.typeId && input.from && input.to);
  const check = api.leave.check.useQuery(input, { enabled: ready, retry: false });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <Modal open={open} onClose={onClose} title="Ask for time off">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(input); }}>
        {me.can("leave.approve") && <div className="flex flex-col gap-1.5"><Label htmlFor="who">For</Label><PeoplePick id="who" placeholder="Yourself" value={f.employeeId ? [f.employeeId] : []} onChange={(v) => set({ employeeId: v[0] ?? "" })} /></div>}
        <div className="flex flex-col gap-1.5"><Label htmlFor="type">Type of leave</Label><Choice id="type" value={f.typeId} onChange={(typeId) => set({ typeId })} options={(types.data ?? []).filter((t) => t.active).map((t) => ({ value: t.id, label: t.name }))} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5"><Label htmlFor="from">{f.halfDay ? "Day" : "First day"}</Label><DatePick id="from" value={f.from} onChange={(from) => set({ from, to: f.to && f.to >= from ? f.to : from })} /></div>
          {!f.halfDay && <div className="flex flex-col gap-1.5"><Label htmlFor="to">Last day</Label><DatePick id="to" value={f.to} min={f.from} onChange={(to) => set({ to })} /></div>}
        </div>
        <div className="flex items-center justify-between rounded-xl border px-3 py-2"><Label htmlFor="half">Half day only</Label><Switch id="half" checked={f.halfDay} onCheckedChange={(halfDay) => set({ halfDay })} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="why">Reason</Label><Textarea id="why" rows={3} value={f.reason} placeholder="Your manager sees this" onChange={(e) => set({ reason: e.target.value })} /></div>
        {ready && check.data && (
          <div className="rounded-xl bg-secondary p-3 text-sm">
            <p className="flex items-center gap-2 font-semibold"><CalendarCheck className="size-4 text-primary" />{plural(check.data.days, "working day")}<span className="font-normal text-muted-foreground">{check.data.left === null ? "" : `${num(check.data.left)} left now`}</span></p>
            {check.data.problems.map((p) => <p key={p} className="mt-1.5 flex gap-2 text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{p}</p>)}
            {check.data.clashes.map((c) => <p key={c.employeeId + c.from} className="mt-1.5 text-muted-foreground">{org.nameOf(c.employeeId)} is also away, {fmtShort(c.from)} to {fmtShort(c.to)}</p>)}
          </div>
        )}
        {ready && check.error && <p role="alert" className="text-sm text-destructive">{check.error.message}</p>}
        <div className="flex justify-end"><Button type="submit" disabled={!ready || send.isPending || Boolean(check.data?.problems.length)}>Send request</Button></div>
      </form>
    </Modal>
  );
}
