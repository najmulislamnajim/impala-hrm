"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormModal } from "./form";

/** Approve in one click, or decline with a reason. */
export function Decide({ onDecide, needReason = true, busy }: { onDecide: (v: { approve: boolean; note: string }) => Promise<unknown>; needReason?: boolean; busy?: boolean }) {
  const [no, setNo] = useState(false);
  return (
    <span className="inline-flex gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => { onDecide({ approve: true, note: "" }).catch(() => undefined); }}><Check />Approve</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNo(true)}><X />Decline</Button>
      {no && <FormModal open onClose={() => setNo(false)} title="Decline this request" about="The person sees your reason." submit="Decline" columns={1} fields={[{ name: "note", label: "Reason", type: "textarea", required: needReason }]} onSubmit={(v) => onDecide({ approve: false, note: v.note })} />}
    </span>
  );
}
