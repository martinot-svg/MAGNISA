export default function DashboardLoading() {
  return (
    <div className="section magnisa-dashboard" aria-busy="true" aria-label="Chargement du tableau de bord">
      <style>{`
        @keyframes mg-dashboard-skeleton-pulse { 0%,100% { opacity:.48 } 50% { opacity:.9 } }
        .mg-dashboard-skeleton-tile {grid-column:span 4!important}
        .mg-dashboard-skeleton-chart {grid-column:span 6!important}
        @media(max-width:750px){.mg-dashboard-skeleton-tile,.mg-dashboard-skeleton-chart{grid-column:span 12!important}}
        .mg-dashboard-skeleton { background:var(--mg-bg-muted,rgba(127,127,127,.16)); border-radius:10px; animation:mg-dashboard-skeleton-pulse 1.35s ease-in-out infinite; }
        @media(prefers-reduced-motion:reduce){.mg-dashboard-skeleton{animation:none;opacity:.7}}
      `}</style>
      <header className="pageHead magnisa-dashboard-header">
        <div style={{display:"grid",gap:10}}>
          <span className="mg-dashboard-skeleton" style={{width:150,height:12}} />
          <span className="mg-dashboard-skeleton" style={{width:240,maxWidth:"70vw",height:30}} />
          <span className="mg-dashboard-skeleton" style={{width:320,maxWidth:"85vw",height:14}} />
        </div>
        <span className="mg-dashboard-skeleton" style={{width:100,height:42}} />
      </header>
      <section className="magnisa-dashboard-kpis" style={{display:"grid",gridTemplateColumns:"repeat(12,minmax(0,1fr))",gap:12,marginBottom:16}}>
        {Array.from({length:9},(_,index)=>(
          <div className="card mg-dashboard-skeleton-tile" key={index} style={{gridColumn:"span 4",minWidth:0,minHeight:112,display:"grid",alignContent:"space-between",gap:14}}>
            <span className="mg-dashboard-skeleton" style={{width:"62%",height:13}} />
            <span className="mg-dashboard-skeleton" style={{width:"78%",height:27}} />
            <span className="mg-dashboard-skeleton" style={{width:"38%",height:10}} />
          </div>
        ))}
      </section>
      <section className="magnisa-dashboard-charts" style={{display:"grid",gridTemplateColumns:"repeat(12,minmax(0,1fr))",gap:12}}>
        {Array.from({length:4},(_,index)=>(
          <div className="card mg-dashboard-skeleton-chart" key={index} style={{gridColumn:"span 6",minWidth:0,minHeight:250,display:"grid",alignContent:"space-between",gap:16}}>
            <span className="mg-dashboard-skeleton" style={{width:"48%",height:18}} />
            <span className="mg-dashboard-skeleton" style={{width:"100%",height:165}} />
          </div>
        ))}
      </section>
    </div>
  );
}
