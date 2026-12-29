import Link from "next/link";
import { Mark } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="bg-app grid min-h-screen place-items-center p-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <Mark className="size-12" />
        <h1 className="text-2xl font-bold">This page does not exist</h1>
        <p className="text-sm text-muted-foreground">The link may be old, or the record was removed.</p>
        <Button asChild><Link href="/">Go home</Link></Button>
      </div>
    </main>
  );
}
