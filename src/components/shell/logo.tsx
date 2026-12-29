import { cn } from "@/lib/format";

/** A leaping line inside a soft square. */
export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 40 40" className={cn("size-9", className)} role="img" aria-label="Impala">
    <defs>
      <linearGradient id="impala-mark" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ff9d8c" />
        <stop offset="0.5" stopColor="#b45cf0" />
        <stop offset="1" stopColor="#5f4be0" />
      </linearGradient>
    </defs>
    <rect width="40" height="40" rx="12" fill="url(#impala-mark)" />
    <path d="M9 28c3-9 8-13 14-13 3 0 5-1 6-4M23 15c1 5 3 9 8 12M15 20c-1 4-1 6-3 9" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const Logo = ({ className }: { className?: string }) => (
  <span className={cn("flex items-center gap-2.5", className)}>
    <Mark />
    <span className="text-lg font-extrabold tracking-tight">Impala</span>
  </span>
);
