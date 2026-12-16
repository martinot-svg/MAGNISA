import { PerformanceVitalsPanel } from "@/components/performance-vitals-panel";

export const metadata = {
  title: "Observabilité des performances",
};

export default function PerformancePage() {
  return (
    <main className="section">
      <header className="pageHead">
        <div>
          <p className="eyebrow">MAGNISA / OBSERVABILITÉ</p>
          <h1>Performance réelle</h1>
          <p>Mesures terrain LCP, INP et CLS, agrégées par famille de pages et type d'appareil.</p>
        </div>
      </header>
      <PerformanceVitalsPanel />
    </main>
  );
}
