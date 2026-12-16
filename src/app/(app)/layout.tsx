import { WebVitals } from "@/components/web-vitals";
import { AppShell } from "@/components/app-shell";
export default function Layout({children}:{children:React.ReactNode}){return <><WebVitals /><AppShell>{children}</AppShell></>}
