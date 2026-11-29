import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Magnibox — Messagerie professionnelle", description: "La messagerie professionnelle de Magnisa." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="fr"><body>{children}</body></html>; }