import { Suspense, type ReactNode } from "react";

export function ProgressiveModuleFallback({ title, description }: { title: string; description: string }) {
  return (
    <section className="module-loading" aria-busy="true" aria-labelledby="progressive-module-title">
      <p role="status" className="module-loading-status">Chargement du module…</p>
      <header className="pageHead">
        <div>
          <p className="eyebrow">MAGNISA</p>
          <h1 id="progressive-module-title">{title}</h1>
          <p>{description}</p>
        </div>
      </header>
      <div className="module-loading-metrics" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <section className="card module-loading-card" key={index}>
            <span className="mg-skeleton" style={{ width: "48%", height: 12 }} />
            <span className="mg-skeleton" style={{ width: "62%", height: 28 }} />
          </section>
        ))}
      </div>
      <section className="section card" aria-hidden="true">
        <div className="module-loading-table">
          {Array.from({ length: 5 }, (_, index) => (
            <div className="module-loading-table-row" key={index}>
              <span className="mg-skeleton" style={{ width: "22%", height: 12 }} />
              <span className="mg-skeleton" style={{ width: "34%", height: 12 }} />
              <span className="mg-skeleton" style={{ width: "16%", height: 12 }} />
              <span className="mg-skeleton" style={{ width: "12%", height: 12 }} />
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}

export function ProgressiveModuleBoundary({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Suspense fallback={<ProgressiveModuleFallback title={title} description={description} />}>
      {children}
    </Suspense>
  );
}
