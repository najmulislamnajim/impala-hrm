import type { Metadata } from "next";
import { Hind_Siliguri, Plus_Jakarta_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });
const bangla = Hind_Siliguri({ variable: "--font-bangla", subsets: ["bengali"], weight: ["400", "600"] });

export const metadata: Metadata = { title: { default: "Impala HRMS", template: "%s | Impala HRMS" }, description: "People, pay and care in one place." };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${jakarta.variable} ${bangla.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
