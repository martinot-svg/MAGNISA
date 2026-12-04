import type {Metadata, Viewport} from "next";
import {Inter} from "next/font/google";
import Script from "next/script";
import "./magnisa.tokens.css";
import "./globals.css";
import "./magnisa-ds.css";
import "./magnisa-ds-tables.css";
import "./magnisa-neumorphism.css";
import "./magnisa-theme.css";
import { FormValidityGuard } from "@/components/form-validity-guard";
import { MotionReveal } from "@/components/motion-reveal";

const inter=Inter({subsets:["latin","latin-ext"],display:"swap",variable:"--font-inter"});

export const metadata:Metadata={title:{default:"MAGNISA — Gérez mieux. Décidez mieux.",template:"%s | MAGNISA"},description:"Plateforme SaaS de gestion commerciale, financière, comptable et de pilotage d'entreprise."};
export const viewport:Viewport={width:"device-width",initialScale:1,viewportFit:"cover",themeColor:"#0c1630"};

const themeBootstrap = `(function(){try{var key="magnisa-theme";var mode=localStorage.getItem(key);var root=document.documentElement;if(mode==="light"||mode==="dark"){root.dataset.theme=mode;root.style.colorScheme=mode;}else{root.removeAttribute("data-theme");root.style.colorScheme=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}}catch(_){}})();`;

export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="fr" className={inter.variable} suppressHydrationWarning><body><Script id="magnisa-theme-bootstrap" strategy="beforeInteractive">{themeBootstrap}</Script><FormValidityGuard /><MotionReveal />{children}</body></html>;
}
