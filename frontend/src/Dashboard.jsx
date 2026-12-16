import { useEffect, useState } from 'react'
import { Bar, Line } from 'react-chartjs-2'
import { Chart, registerables } from 'chart.js'
import { api, money } from './api.js'
Chart.register(...registerables)
const LABELS = [['total_contacts', 'Contacts'], ['total_companies', 'Companies'], ['active_leads', 'Active leads'], ['total_deals', 'Deals'], ['total_pipeline_value', 'Pipeline value', 1], ['won_revenue', 'Won revenue', 1], ['pending_tasks', 'Pending tasks'], ['overdue_tasks', 'Overdue tasks']]
export default function Dashboard({ tick }) {
  const [d, setD] = useState(null)
  useEffect(() => { api('/api/dashboard').then(setD) }, [tick])
  if (!d) return <div className="card">Loading…</div>
  return (<>
    <div className="grid kpis">{LABELS.map(([k, l, m]) => <div className="card kpi" key={k}><b>{m ? money(d.kpis[k]) : d.kpis[k]}</b><span>{l}</span></div>)}</div>
    <div className="grid two">
      <div className="card"><h3>Pipeline by stage</h3><Bar data={{ labels: d.pipeline_overview.map((s) => s.stage), datasets: [{ label: 'Value', data: d.pipeline_overview.map((s) => s.total_value), backgroundColor: '#6366f1' }] }} /></div>
      <div className="card"><h3>Monthly performance</h3><Line data={{ labels: d.monthly_performance.map((m) => m.label), datasets: [{ label: 'Won revenue', data: d.monthly_performance.map((m) => m.won_revenue), borderColor: '#10b981' }, { label: 'Pipeline added', data: d.monthly_performance.map((m) => m.pipeline_added), borderColor: '#6366f1' }] }} /></div>
      <div className="card"><h3>Upcoming tasks</h3>{d.upcoming_tasks.map((t) => <div key={t.id}>{t.title} <small>({t.due_date})</small></div>)}</div>
      <div className="card"><h3>Recent deals</h3>{d.recent_deals.map((x) => <div key={x.id}>{x.title} — {money(x.value)} <small>({x.stage})</small></div>)}</div>
    </div></>)
}
