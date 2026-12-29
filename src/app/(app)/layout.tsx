import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { MeProvider } from "@/components/kit/org";
import { MENU_COOKIE } from "@/components/shell/nav";
import { Shell } from "@/components/shell/shell";
import { getViewer } from "@/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // The server knows the choice, so the menu does not jump on load.
  const small = (await cookies()).get(MENU_COOKIE)?.value === "small";
  return <MeProvider viewer={viewer}><Shell small={small}>{children}</Shell></MeProvider>;
}
