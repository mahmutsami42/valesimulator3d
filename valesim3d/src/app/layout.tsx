import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "VALE: GECE VARDİYASI",
  description: "Kurgusal bir Türk şehrinde birinci şahıs vale simülatörü – dikey dilim prototipi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body className="overflow-hidden bg-black text-slate-100 antialiased">{children}</body>
    </html>
  );
}
