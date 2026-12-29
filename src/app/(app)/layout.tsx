import { redirect } from "next/navigation";
import { MeProvider } from "@/components/kit/org";
import { Shell } from "@/components/shell/shell";
import { getViewer } from "@/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  return <MeProvider viewer={viewer}><Shell>{children}</Shell></MeProvider>;
}
