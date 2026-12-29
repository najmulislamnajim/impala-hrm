"use client";

import { CheckCircle2 } from "lucide-react";
import { Empty, Load, Panel, Prose } from "@/components/kit/page";
import { Logo } from "@/components/shell/logo";
import { api } from "@/lib/api";
import { SignBox } from "./signature";

/** The page a person outside the company opens from their private link. */
export function ExternalSign({ token }: { token: string }) {
  const q = api.esign.external.useQuery({ token }, { retry: false });
  const sign = api.esign.externalSign.useMutation();
  return (
    <main className="bg-app min-h-screen px-4 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <Logo />
        <Load q={q}>
          {(r) => (
            <>
              <div><h1 className="text-2xl font-bold">{r.title}</h1><p className="mt-1 text-sm text-muted-foreground">{r.message}</p></div>
              <article className="paper rounded-2xl border bg-card p-8 shadow-card"><Prose text={r.body} /></article>
              {r.open ? <Panel title="Your signature"><SignBox name={r.name} busy={sign.isPending} onSign={(v) => sign.mutateAsync({ token, ...v })} /></Panel> : <Panel><Empty icon={CheckCircle2} title={r.status === "signed" ? "You signed this document" : r.status === "declined" ? "You declined this document" : "This document is closed"} body="You can close this page." /></Panel>}
            </>
          )}
        </Load>
      </div>
    </main>
  );
}
