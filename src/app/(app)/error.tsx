"use client";

import { Empty } from "@/components/kit/page";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return <Empty title="This page could not open" body={error.message} action={<Button onClick={reset}>Try again</Button>} />;
}
