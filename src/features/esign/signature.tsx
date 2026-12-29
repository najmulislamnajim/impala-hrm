"use client";

import { Eraser } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FormButton } from "@/components/kit/form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Result = { signedName: string; signature: string; decline: boolean; reason: string };
/** Draw with a mouse, finger or pen, or let the typed name become the signature. */
export function SignBox({ name, busy, onSign }: { name: string; busy: boolean; onSign: (r: Result) => Promise<unknown> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [typed, setTyped] = useState(name);
  const [drawn, setDrawn] = useState(false);
  const [agree, setAgree] = useState(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { const c = canvas.current!; c.width = c.offsetWidth * 2; c.height = c.offsetHeight * 2; }, []);
  const at = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) * 2, y: (e.clientY - r.top) * 2 }; };
  const clear = () => { const c = canvas.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setDrawn(false); };
  const useName = () => {
    clear();
    const c = canvas.current!;
    const g = c.getContext("2d")!;
    g.font = `italic 72px "Segoe Script", "Brush Script MT", cursive`;
    g.fillStyle = "#1b1464";
    g.textBaseline = "middle";
    g.fillText(typed, 40, c.height / 2, c.width - 80);
    setDrawn(true);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5"><Label htmlFor="sign-name">Your full name</Label><Input id="sign-name" value={typed} onChange={(e) => setTyped(e.target.value)} className="h-9 bg-card" /></div>
      <div>
        <div className="mb-1.5 flex items-center justify-between"><Label>Signature</Label><span className="flex gap-1"><Button type="button" size="xs" variant="ghost" disabled={typed.trim().length < 2} onClick={useName}>Use my typed name</Button><Button type="button" size="xs" variant="ghost" onClick={clear}><Eraser />Clear</Button></span></div>
        <canvas
          ref={canvas}
          aria-label="Draw your signature here"
          className="h-36 w-full touch-none rounded-xl border-2 border-dashed bg-white"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); }}
          onPointerMove={(e) => { if (!last.current) return; const g = canvas.current!.getContext("2d")!; const p = at(e); g.lineWidth = 4; g.lineCap = "round"; g.strokeStyle = "#1b1464"; g.beginPath(); g.moveTo(last.current.x, last.current.y); g.lineTo(p.x, p.y); g.stroke(); last.current = p; setDrawn(true); }}
          onPointerUp={() => { last.current = null; }}
        />
      </div>
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />I read this document and agree to sign it electronically.</label>
      <div className="flex gap-2">
        <Button className="flex-1" disabled={!drawn || !agree || typed.trim().length < 2 || busy} onClick={() => { onSign({ signedName: typed.trim(), signature: canvas.current!.toDataURL("image/png"), decline: false, reason: "" }).catch(() => undefined); }}>Sign document</Button>
        <FormButton variant="outline" title="Decline to sign" about="The sender sees your reason." submit="Decline" columns={1} fields={[{ name: "reason", label: "Reason", type: "textarea", required: true }]} onSubmit={(v) => onSign({ signedName: "", signature: "", decline: true, reason: v.reason })}>Decline</FormButton>
      </div>
    </div>
  );
}
