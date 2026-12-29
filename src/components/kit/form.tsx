"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/format";
import { Choice, Combo, DatePick, FilePick, PeoplePick, Stars, Tags, TimePick, type Option, type Uploaded } from "./fields";
import { TONE_OPTIONS } from "./tone";

// Values are read back by name, and the server checks every one of them again.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Values = Record<string, any>;
export type Field = {
  name: string;
  label: string;
  type?: "text" | "email" | "password" | "url" | "number" | "money" | "textarea" | "select" | "combo" | "multi" | "person" | "people" | "date" | "time" | "switch" | "tags" | "file" | "color" | "rating";
  options?: Option[];
  /** Gives the empty choice a name and makes the field optional. */
  none?: string;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  wide?: boolean;
  rows?: number;
  min?: string;
  scope?: string;
  accept?: string;
  suggestions?: string[];
  show?: (v: Values) => boolean;
};

const START: Partial<Record<NonNullable<Field["type"]>, unknown>> = { multi: [], people: [], tags: [], switch: false, file: null, color: "lavender", rating: 0 };
export const blank = (fields: Field[], initial: Values = {}): Values => Object.fromEntries(fields.map((f) => [f.name, initial[f.name] ?? START[f.type ?? "text"] ?? ""]));
const isEmpty = (v: unknown) => v === "" || v === null || v === undefined || (Array.isArray(v) && !v.length) || v === 0;

function Control({ f, v, set, id, invalid }: { f: Field; v: unknown; set: (v: unknown) => void; id: string; invalid: boolean }) {
  const text = String(v ?? "");
  const p = { id, invalid, placeholder: f.placeholder };
  switch (f.type) {
    case "textarea": return <Textarea id={id} aria-invalid={invalid} rows={f.rows ?? 4} value={text} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} className="bg-card" />;
    case "select": return <Choice {...p} value={text} none={f.none} options={f.options ?? []} onChange={set} />;
    case "color": return <Choice {...p} value={text} options={TONE_OPTIONS} onChange={set} />;
    case "combo": return <Combo {...p} value={text ? [text] : []} options={f.options ?? []} onChange={(x) => set(x[0] ?? "")} />;
    case "multi": return <Combo {...p} multiple value={v as string[]} options={f.options ?? []} onChange={set} />;
    case "person": return <PeoplePick {...p} value={text ? [text] : []} onChange={(x) => set(x[0] ?? "")} />;
    case "people": return <PeoplePick {...p} multiple value={v as string[]} onChange={set} />;
    case "date": return <DatePick {...p} value={text} min={f.min} clear={!f.required} onChange={set} />;
    case "time": return <TimePick {...p} value={text} none={f.required ? undefined : (f.none ?? "No time")} onChange={set} />;
    case "switch": return <Switch id={id} checked={Boolean(v)} onCheckedChange={set} />;
    case "tags": return <Tags {...p} value={v as string[]} suggestions={f.suggestions} onChange={set} />;
    case "file": return <FilePick {...p} value={v as Uploaded | null} scope={f.scope} accept={f.accept} onChange={set} />;
    case "rating": return <Stars value={Number(v)} onChange={set} label={f.label} />;
    default: return <Input id={id} aria-invalid={invalid} type={f.type === "money" ? "number" : (f.type ?? "text")} step={f.type === "number" ? "any" : undefined} value={text} placeholder={f.placeholder} autoComplete={f.type === "password" ? "new-password" : "off"} onChange={(e) => set(e.target.value)} className="h-9 bg-card" />;
  }
}

const lacks = (f: Field, v: Values) => Boolean(f.required) && isEmpty(v[f.name]) && !((f.type === "number" || f.type === "money") && v[f.name] === 0);
/** Inputs hold text, so number fields are turned back into numbers here. An empty number is undefined. */
export const typed = (fields: Field[], v: Values): Values => Object.fromEntries(Object.entries(v).map(([k, x]) => { const f = fields.find((y) => y.name === k); return [k, f?.type === "number" || f?.type === "money" ? (x === "" ? undefined : Number(x)) : x]; }));

/** Only the inputs. Use it inside a larger editor that has its own save button. */
export function Fields({ fields, values, onChange, tried, columns = 2 }: { fields: Field[]; values: Values; onChange: (patch: Values) => void; tried?: boolean; columns?: 1 | 2 }) {
  return (
    <div className={cn("grid gap-4", columns === 2 && "sm:grid-cols-2")}>
      {fields.map((f) => {
        const id = `f-${f.name}`;
        const bad = Boolean(tried) && lacks(f, values);
        return (
          <div key={f.name} className={cn("flex min-w-0 flex-col gap-1.5", (f.wide || f.type === "textarea" || f.type === "tags") && "sm:col-span-2", f.type === "switch" && "flex-row items-center justify-between rounded-xl border bg-card px-3 py-2")}>
            <Label htmlFor={id} className="text-[0.8rem] font-semibold">{f.label}{f.required && <span className="text-destructive" aria-hidden>*</span>}</Label>
            <Control f={f} v={values[f.name]} id={id} invalid={bad} set={(x) => onChange({ [f.name]: x })} />
            {bad ? <p className="text-xs text-destructive">Please fill this in.</p> : f.hint && f.type !== "switch" ? <p className="text-xs text-muted-foreground">{f.hint}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

/** Lays out fields and hands back typed values. */
export function Form({ fields, initial, submit = "Save", onSubmit, onChange, pending, extra, columns = 2 }: { fields: Field[]; initial?: Values; submit?: string; onSubmit: (v: Values) => void; onChange?: (v: Values) => void; pending?: boolean; extra?: (v: Values, set: (patch: Values) => void) => React.ReactNode; columns?: 1 | 2 }) {
  const [v, setV] = useState<Values>(() => ({ ...initial, ...blank(fields, initial) }));
  const [tried, setTried] = useState(false);
  const shown = fields.filter((f) => !f.show || f.show(v));
  const set = (patch: Values) => { const next = { ...v, ...patch }; setV(next); onChange?.(next); };
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setTried(true);
        if (shown.some((f) => lacks(f, v))) return;
        onSubmit(typed(fields, v));
      }}
    >
      <Fields fields={shown} values={v} onChange={set} tried={tried} columns={columns} />
      {extra?.(v, set)}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />}{submit}</Button>
      </div>
    </form>
  );
}

type FormProps = Omit<React.ComponentProps<typeof Form>, "onSubmit"> & { onSubmit: (v: Values) => Promise<unknown> };
export function Modal({ open, onClose, title, about, wide, children }: { open: boolean; onClose: () => void; title: string; about?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn("thin-scroll max-h-[90vh] gap-5 overflow-y-auto rounded-2xl p-6", wide ? "sm:max-w-3xl" : "sm:max-w-xl")} aria-describedby={about ? undefined : ""}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{title}</DialogTitle>
          {about && <DialogDescription>{about}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
/** A form in a dialog. It closes when the change is saved and stays open when the server says no. */
export function FormModal({ open, onClose, title, about, wide, ...form }: FormProps & { open: boolean; onClose: () => void; title: string; about?: string; wide?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} about={about} wide={wide}>
      <Form {...form} pending={busy} onSubmit={async (v) => { setBusy(true); try { await form.onSubmit(v); onClose(); } catch { /* The error is already on screen. */ } setBusy(false); }} />
    </Modal>
  );
}
/** A button that opens a form. */
export function FormButton({ children, title, about, wide, variant, size, disabled, ...form }: FormProps & { children: React.ReactNode; title: string; about?: string; wide?: boolean } & Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "disabled">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} disabled={disabled} onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{children}</Button>
      {open && <FormModal open onClose={() => setOpen(false)} title={title} about={about} wide={wide} {...form} />}
    </>
  );
}
