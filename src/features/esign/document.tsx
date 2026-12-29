"use client";

import { BellRing, Printer, ShieldCheck, ShieldX, X } from "lucide-react";
import Link from "next/link";
import { use } from "react";
import { useMe } from "@/components/kit/org";
import { Chip, Confirm, Load, Page, Panel, Prose, Status } from "@/components/kit/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDateTime, fmtDay } from "@/lib/dates";
import { SignBox } from "./signature";

export default function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const q = api.esign.get.useQuery({ id });
  const sign = api.esign.sign.useMutation();
  const remind = api.esign.remind.useMutation();
  const cancel = api.esign.cancel.useMutation();
  return (
    <Load q={q}>
      {(r) => (
        <Page title={r.title} about={r.message} actions={
          <>
            <Status value={r.status} />
            {r.manage && r.status === "sent" && <Button variant="outline" disabled={remind.isPending} onClick={() => remind.mutate({ id })}><BellRing />Remind</Button>}
            {r.manage && r.status === "sent" && <Confirm title="Cancel this document?" body="Nobody can sign it after this." yes="Cancel document" size="default" onYes={() => cancel.mutate({ id })}><X />Cancel</Confirm>}
            <Button variant="outline" onClick={() => window.print()}><Printer />Print or save PDF</Button>
          </>
        }>
          <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem] print:block">
            <article className="paper rounded-2xl border bg-card p-8 shadow-card sm:p-12 print:border-0 print:p-0 print:shadow-none">
              <Prose text={r.body} className="text-[0.95rem]" />
              <div className="mt-10 grid gap-6 border-t pt-6 sm:grid-cols-2">
                {r.recipients.map((x) => (
                  <div key={x.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a drawn signature is a small inline picture */}
                    {x.signature ? <img src={x.signature} alt={`Signature of ${x.signedName}`} className="h-16 w-full object-contain object-left" /> : <div className="h-16 border-b border-dashed" />}
                    <p className="mt-1 text-sm font-semibold">{x.signedName || x.name}</p>
                    <p className="text-xs text-muted-foreground">{x.signedAt ? `Signed ${fmtDateTime(x.signedAt)}` : x.status === "declined" ? "Declined" : "Not signed yet"}</p>
                  </div>
                ))}
              </div>
            </article>
            <div className="no-print flex flex-col gap-5">
              {r.canSign && <Panel title="Your signature"><SignBox name={me.name} busy={sign.isPending} onSign={(v) => sign.mutateAsync({ id, ...v })} /></Panel>}
              <Panel title="Signers">
                <ol className="flex flex-col gap-3">{r.recipients.map((x, i) => <li key={x.id} className="flex items-center gap-3 text-sm"><Chip tone="lavender">{i + 1}</Chip><span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.name}</span>{!x.employeeId && <span className="text-xs text-muted-foreground">{x.email}</span>}</span><Status value={x.status} /></li>)}</ol>
                {r.dueOn && <p className="mt-3 text-xs text-muted-foreground">Due {fmtDay(r.dueOn)}</p>}
              </Panel>
              <Panel title="Record">
                <p className={`mb-3 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium ${r.intact ? "bg-mint text-mint-ink" : "bg-pink text-pink-ink"}`}>{r.intact ? <ShieldCheck className="size-4" /> : <ShieldX className="size-4" />}{!r.hash ? "Not sent yet" : r.intact ? "The text has not changed since it was sent" : "The text was changed after it was sent"}</p>
                <ol className="flex flex-col gap-3 border-l pl-4 text-sm">{r.events.map((e) => <li key={e.id}><p className="font-medium">{e.action}<span className="font-normal text-muted-foreground"> by {e.actor}</span></p>{e.detail && <p className="text-xs break-words text-muted-foreground">{e.detail}</p>}<p className="text-xs text-muted-foreground">{fmtDateTime(e.at)}</p></li>)}</ol>
                {r.hash && <p className="mt-3 text-[11px] break-all text-muted-foreground">Fingerprint {r.hash}</p>}
              </Panel>
              <Button variant="ghost" asChild><Link href="/esign">Back to all documents</Link></Button>
            </div>
          </div>
        </Page>
      )}
    </Load>
  );
}
