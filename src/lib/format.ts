export { cn } from "cn";

export const taka = (n: number) => `৳${Math.round(n).toLocaleString("en-IN")}`;
/** Lakh and crore, the way Bangladesh reads large amounts. */
export const takaShort = (n: number) => {
  const v = Math.abs(n);
  const s = n < 0 ? "-" : "";
  const cut = (x: number) => String(Number(x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2)));
  if (v >= 10_000_000) return `${s}৳${cut(v / 10_000_000)} Cr`;
  if (v >= 100_000) return `${s}৳${cut(v / 100_000)} L`;
  return `${s}৳${Math.round(v).toLocaleString("en-IN")}`;
};
export const num = (n: number, digits = 1) => Number(n.toFixed(digits)).toLocaleString("en-US");
export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
export const label = (s: string) => {
  const t = s.replaceAll("_", " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const groupBy = <T, K extends string>(rows: T[], key: (row: T) => K) => {
  const out = new Map<K, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
};
export const sum = <T>(rows: T[], f: (row: T) => number) => rows.reduce((a, r) => a + f(r), 0);
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
