"use client";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/format";
import { Choice, SearchBox, type Option } from "./fields";
import { Empty } from "./page";

export type Column<T> = { key: string; head: string; cell: (row: T) => React.ReactNode; /** Used for sorting and for the CSV file. */ value?: (row: T) => string | number | null | undefined; right?: boolean; hide?: boolean };
export type Filter<T> = { key: string; name: string; options: Option[]; match: (row: T, value: string) => boolean };

export function download(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([type === "text/csv" ? `\ufeff${text}` : text], { type: `${type};charset=utf-8` }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csv = (rows: unknown[][]) => rows.map((r) => r.map((x) => { const s = String(x ?? ""); const safe = /^[=+\-@\t]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; }).join(",")).join("\n");

export function DataTable<T extends object>({ rows, columns, search, filters = [], onRow, empty = "Nothing here yet", emptyBody, file, size = 12, tools, rowKey }: { rows: T[]; columns: Column<T>[]; search?: (row: T) => string; filters?: Filter<T>[]; onRow?: (row: T) => void; empty?: string; emptyBody?: string; file?: string; size?: number; tools?: React.ReactNode; rowKey?: (row: T) => string }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const cols = columns.filter((c) => !c.hide);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = rows.filter((r) => (!search || words.every((w) => search(r).toLowerCase().includes(w))) && filters.every((f) => !picked[f.key] || f.match(r, picked[f.key])));
    const by = sort && columns.find((c) => c.key === sort.key)?.value;
    if (!by) return out;
    return [...out].sort((a, b) => { const [x, y] = [by(a) ?? "", by(b) ?? ""]; return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * (sort.down ? -1 : 1); });
  }, [rows, q, picked, sort, search, filters, columns]);
  const pages = Math.max(1, Math.ceil(found.length / size));
  const at = Math.min(page, pages - 1);
  const bar = search || filters.length > 0 || file || tools;
  return (
    <div className="flex flex-col">
      {bar && (
        <div className="no-print flex flex-wrap items-center gap-2 px-5 pb-3">
          {search && <SearchBox value={q} onChange={(v) => { setQ(v); setPage(0); }} />}
          {filters.map((f) => <Choice key={f.key} label={f.name} className="w-auto min-w-36" none={f.name} value={picked[f.key] ?? ""} options={f.options} onChange={(v) => { setPicked({ ...picked, [f.key]: v }); setPage(0); }} />)}
          <div className="ml-auto flex items-center gap-2">
            {tools}
            {file && <Button variant="outline" size="sm" disabled={!found.length} onClick={() => { const c = cols.filter((x) => x.value); download(`${file}.csv`, csv([c.map((x) => x.head), ...found.map((r) => c.map((x) => x.value!(r)))])); }}><Download />CSV</Button>}
          </div>
        </div>
      )}
      {!found.length ? <Empty title={rows.length ? "Nothing matches your search" : empty} body={rows.length ? "Try other words or clear a filter." : emptyBody} /> : (
        <div className="thin-scroll overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                {cols.map((c) => (
                  <TableHead key={c.key} className={cn("h-9 px-5 text-xs font-semibold text-muted-foreground", c.right && "text-right")} aria-sort={sort?.key === c.key ? (sort.down ? "descending" : "ascending") : undefined}>
                    {c.value ? <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setSort({ key: c.key, down: sort?.key === c.key ? !sort.down : false })}>{c.head}{sort?.key !== c.key ? <ChevronsUpDown className="size-3 opacity-40" /> : sort.down ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}</button> : c.head}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {found.slice(at * size, (at + 1) * size).map((r, i) => (
                <TableRow key={rowKey?.(r) ?? (r as { id?: string }).id ?? i} tabIndex={onRow ? 0 : undefined} className={cn(onRow && "cursor-pointer focus-visible:bg-secondary focus-visible:outline-none")} onClick={onRow && (() => onRow(r))} onKeyDown={onRow && ((e) => { if (e.key === "Enter" && e.target === e.currentTarget) onRow(r); })}>
                  {cols.map((c) => <TableCell key={c.key} className={cn("px-5 py-2.5", c.right && "text-right tabular-nums")}>{c.cell(r)}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {pages > 1 && (
        <div className="no-print flex items-center justify-between px-5 pt-3 pb-2 text-xs text-muted-foreground">
          <span>{at * size + 1} to {Math.min(found.length, (at + 1) * size)} of {found.length}</span>
          <span className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={!at} onClick={() => setPage(at - 1)}><ChevronLeft /></Button>
            <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight /></Button>
          </span>
        </div>
      )}
    </div>
  );
}
