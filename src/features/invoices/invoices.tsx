"use client";

import { AlertTriangle, Ban, CheckCircle2, FileText, Pencil, Plus, Printer, Send, X } from "lucide-react";
import { useState } from "react";
import { blank, Fields, FormButton, Modal, typed, type Field, type Values } from "@/components/kit/form";
import { useOrg } from "@/components/kit/org";
import { Confirm, Load, Page, Panel, Stat, Stats, Status } from "@/components/kit/page";
import { DataTable } from "@/components/kit/table";
import { useParam } from "@/components/kit/use-new";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Out } from "@/lib/api";
import { addDays, fmtDay, today } from "@/lib/dates";
import { num, sum, taka } from "@/lib/format";

type Invoice = Out["invoices"]["list"][number];
function Editor({ start, onClose }: { start?: Invoice; onClose: () => void }) {
  const org = useOrg();
  const fields: Field[] = [{ name: "companyId", label: "From", type: "select", required: true, options: org.companyOptions }, { name: "client", label: "Client", required: true }, { name: "clientEmail", label: "Client email", type: "email" }, { name: "clientAddress", label: "Client address" }, { name: "issueOn", label: "Date", type: "date", required: true }, { name: "dueOn", label: "Due", type: "date", required: true }];
  const [v, setV] = useState<Values>(() => blank(fields, start ?? { companyId: org.companies[0]?.id, issueOn: today(), dueOn: addDays(today(), 30) }));
  const [items, setItems] = useState(start?.items.map((i) => ({ description: i.description, qty: String(i.qty), rate: String(i.rate) })) ?? [{ description: "", qty: "1", rate: "" }]);
  const [vat, setVat] = useState(String(start?.vatRate ?? 15));
  const [notes, setNotes] = useState(start?.notes ?? "");
  const [tried, setTried] = useState(false);
  const save = api.invoices.save.useMutation({ onSuccess: onClose });
  const net = sum(items, (i) => Number(i.qty) * Number(i.rate) || 0);
  const tax = (net * (Number(vat) || 0)) / 100;
  const ready = v.companyId && v.client && v.issueOn && v.dueOn && items.length && items.every((i) => i.description.trim() && Number(i.qty) > 0 && i.rate !== "");
  const set = (n: number, p: Partial<(typeof items)[number]>) => setItems(items.map((x, i) => (i === n ? { ...x, ...p } : x)));
  const send = () => { setTried(true); if (!ready) return; const t = typed(fields, v); save.mutate({ id: start?.id, companyId: t.companyId, client: t.client, clientEmail: t.clientEmail, clientAddress: t.clientAddress, issueOn: t.issueOn, dueOn: t.dueOn, vatRate: Math.round(Number(vat) || 0), notes, items: items.map((i) => ({ description: i.description, qty: Number(i.qty), rate: Number(i.rate) })) }); };
  return (
    <Modal open wide onClose={onClose} title={start ? `Edit ${start.number}` : "New invoice"}>
      <Fields fields={fields} values={v} tried={tried} onChange={(p) => setV({ ...v, ...p })} />
      <div className="flex flex-col gap-2">
        <div className="hidden grid-cols-[1fr_5rem_8rem_7rem_2rem] gap-2 text-xs text-muted-foreground sm:grid"><span>Item</span><span>Quantity</span><span>Rate</span><span className="text-right">Amount</span></div>
        {items.map((i, n) => <div key={n} className="grid grid-cols-[1fr_1fr_2rem] items-center gap-2 sm:grid-cols-[1fr_5rem_8rem_7rem_2rem]"><Input aria-label="Item" aria-invalid={tried && !i.description.trim()} className="col-span-3 h-9 bg-card sm:col-span-1" value={i.description} onChange={(e) => set(n, { description: e.target.value })} /><Input aria-label="Quantity" type="number" min={0} step="any" className="h-9 bg-card" value={i.qty} onChange={(e) => set(n, { qty: e.target.value })} /><Input aria-label="Rate" aria-invalid={tried && i.rate === ""} type="number" min={0} step="any" className="h-9 bg-card" value={i.rate} onChange={(e) => set(n, { rate: e.target.value })} /><span className="hidden text-right text-sm tabular-nums sm:block">{taka(Number(i.qty) * Number(i.rate) || 0)}</span><Button size="icon-sm" variant="ghost" aria-label="Remove item" disabled={items.length === 1} onClick={() => setItems(items.filter((_, x) => x !== n))}><X /></Button></div>)}
        <Button size="sm" variant="outline" className="self-start" onClick={() => setItems([...items, { description: "", qty: "1", rate: "" }])}><Plus />Item</Button>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4"><label className="flex min-w-56 flex-1 flex-col gap-1.5 text-sm font-medium">Notes<Input className="h-9 bg-card font-normal" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bank details or terms" /></label><dl className="w-56 text-sm"><div className="flex justify-between py-1"><dt>Subtotal</dt><dd>{taka(net)}</dd></div><div className="flex items-center justify-between py-1"><dt className="flex items-center gap-2">VAT %<Input aria-label="VAT percent" type="number" min={0} max={100} className="w-16 bg-card" value={vat} onChange={(e) => setVat(e.target.value)} /></dt><dd>{taka(tax)}</dd></div><div className="flex justify-between border-t py-1.5 text-base font-bold"><dt>Total</dt><dd>{taka(net + tax)}</dd></div></dl></div>
      <div className="flex justify-end"><Button disabled={save.isPending} onClick={send}>Save draft</Button></div>
    </Modal>
  );
}

function View({ i, onClose, onEdit }: { i: Invoice; onClose: () => void; onEdit: () => void }) {
  const org = useOrg();
  const set = api.invoices.setStatus.useMutation();
  const from = org.companyOf(i.companyId);
  const net = sum(i.items, (x) => x.qty * x.rate);
  return (
    <Modal open wide onClose={onClose} title={i.number}>
      <div className="no-print flex flex-wrap items-center gap-2"><Status value={i.late ? "overdue" : i.status} name={i.late ? "Overdue" : undefined} /><span className="ml-auto flex flex-wrap gap-2">{i.status === "draft" && <><Button size="sm" variant="outline" onClick={onEdit}><Pencil />Edit</Button><Confirm size="sm" variant="default" title="Send this invoice?" body={i.clientEmail ? `It goes to ${i.clientEmail}. It can't be changed after that.` : "There is no client email, so it is only marked as sent. It can't be changed after that."} yes="Send" onYes={() => set.mutate({ id: i.id, status: "sent" })}><Send />Send</Confirm></>}{i.status === "sent" && <FormButton size="sm" title="Record the payment" columns={1} submit="Mark as paid" fields={[{ name: "paidOn", label: "Paid on", type: "date", required: true }]} initial={{ paidOn: today() }} onSubmit={(v) => set.mutateAsync({ id: i.id, status: "paid", paidOn: v.paidOn })}><CheckCircle2 />Paid</FormButton>}{(i.status === "draft" || i.status === "sent") && <Confirm size="sm" title="Void this invoice?" body={`${i.number} stays on record but can't be paid.`} yes="Void" onYes={() => set.mutate({ id: i.id, status: "void" })}><Ban />Void</Confirm>}<Button size="sm" variant="outline" onClick={() => window.print()}><Printer />Print or PDF</Button></span></div>
      <article className="rounded-2xl border p-6 text-sm">
        <header className="flex justify-between gap-4 border-b pb-5"><div><Logo /><p className="mt-2 font-semibold">{from?.name}</p></div><div className="text-right"><p className="text-xl font-bold">Invoice</p><p>{i.number}</p></div></header>
        <div className="mt-5 grid grid-cols-2 gap-4"><div><p className="text-xs text-muted-foreground">Bill to</p><p className="font-semibold">{i.client}</p><p className="whitespace-pre-line text-muted-foreground">{i.clientAddress}</p><p className="text-muted-foreground">{i.clientEmail}</p></div><dl className="grid grid-cols-2 gap-y-1 self-start text-right"><dt className="text-muted-foreground">Date</dt><dd>{fmtDay(i.issueOn)}</dd><dt className="text-muted-foreground">Due</dt><dd className={i.late ? "font-semibold text-destructive" : ""}>{fmtDay(i.dueOn)}</dd>{i.paidOn && <><dt className="text-muted-foreground">Paid</dt><dd>{fmtDay(i.paidOn)}</dd></>}</dl></div>
        <table className="mt-6 w-full"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2">Item</th><th className="text-right">Quantity</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead><tbody>{i.items.map((x, n) => <tr key={n} className="border-b"><td className="py-2">{x.description}</td><td className="text-right tabular-nums">{num(x.qty, 2)}</td><td className="text-right tabular-nums">{taka(x.rate)}</td><td className="text-right tabular-nums">{taka(x.qty * x.rate)}</td></tr>)}</tbody></table>
        <dl className="mt-4 ml-auto w-56"><div className="flex justify-between py-1"><dt>Subtotal</dt><dd>{taka(net)}</dd></div><div className="flex justify-between py-1"><dt>VAT {i.vatRate}%</dt><dd>{taka(i.total - net)}</dd></div><div className="flex justify-between border-t py-1.5 text-base font-bold"><dt>Total</dt><dd>{taka(i.total)}</dd></div></dl>
        {i.notes && <p className="mt-6 whitespace-pre-line text-muted-foreground">{i.notes}</p>}
      </article>
    </Modal>
  );
}

export default function InvoicesPage() {
  const org = useOrg();
  const [open, setOpen] = useParam("invoice");
  const [edit, setEdit] = useState<Invoice | "new" | null>(null);
  const q = api.invoices.list.useQuery();
  return (
    <Page title="Invoices" about="Bill clients and other companies in the group." actions={<Button onClick={() => setEdit("new")}><Plus />New invoice</Button>}>
      <Load q={q}>
        {(rows) => {
          const i = rows.find((x) => x.id === open);
          const total = (f: (x: Invoice) => boolean) => taka(sum(rows.filter(f), (x) => x.total));
          return (
            <>
              <Stats><Stat icon={Send} name="Waiting for payment" value={total((x) => x.status === "sent")} tone="lavender" /><Stat icon={AlertTriangle} name="Overdue" value={total((x) => x.late)} tone="pink" /><Stat icon={CheckCircle2} name="Paid this year" value={total((x) => x.status === "paid" && x.paidOn?.slice(0, 4) === today().slice(0, 4))} tone="mint" /><Stat icon={FileText} name="Drafts" value={rows.filter((x) => x.status === "draft").length} tone="yellow" /></Stats>
              <Panel title="All invoices" flush><DataTable rows={rows} file="invoices" onRow={(x) => setOpen(x.id)} empty="No invoices yet" search={(x) => `${x.number} ${x.client}`} filters={[{ key: "s", name: "Any status", options: [{ value: "draft", label: "Draft" }, { value: "sent", label: "Sent" }, { value: "paid", label: "Paid" }, { value: "void", label: "Void" }], match: (x, v) => x.status === v }]} columns={[{ key: "n", head: "Number", cell: (x) => <span className="font-medium">{x.number}</span>, value: (x) => x.number }, { key: "c", head: "Client", cell: (x) => x.client, value: (x) => x.client }, { key: "f", head: "From", cell: (x) => org.companyOf(x.companyId)?.name, value: (x) => org.companyOf(x.companyId)?.name }, { key: "d", head: "Due", cell: (x) => fmtDay(x.dueOn), value: (x) => x.dueOn }, { key: "t", head: "Total", right: true, cell: (x) => <span className="font-semibold">{taka(x.total)}</span>, value: (x) => x.total }, { key: "s", head: "Status", cell: (x) => <Status value={x.late ? "overdue" : x.status} name={x.late ? "Overdue" : undefined} />, value: (x) => x.status }]} /></Panel>
              {i && !edit && <View key={i.id} i={i} onClose={() => setOpen("")} onEdit={() => setEdit(i)} />}
            </>
          );
        }}
      </Load>
      {edit && <Editor start={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}
