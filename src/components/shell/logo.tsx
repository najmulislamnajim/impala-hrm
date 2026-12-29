import { useId } from "react";
import { cn } from "@/lib/format";

/** A leaping line inside a soft square. src/app/icon.svg is the same mark with a thicker line. */
export const Mark = ({ className, label = "Impala HRMS" }: { className?: string; label?: string }) => {
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className={cn("size-9 shrink-0", className)} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9d8c" />
          <stop offset="0.5" stopColor="#b45cf0" />
          <stop offset="1" stopColor="#5f4be0" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill={`url(#${id})`} />
      <path d="M9 28c3-9 8-13 14-13 3 0 5-1 6-4M23 15c1 5 3 9 8 12M15 20c-1 4-1 6-3 9" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};
/** The mark with the product name, or the mark alone in a folded menu. */
export const Logo = ({ className, small }: { className?: string; small?: boolean }) => (
  <span className={cn("flex items-center gap-2.5", className)}>
    <Mark label={small ? undefined : ""} />
    {!small && <span className="text-lg font-extrabold tracking-tight whitespace-nowrap">Impala HRMS</span>}
  </span>
);
