import { useEffect, useState } from 'react'
import { Bar, Line, Doughnut } from 'react-chartjs-2'
import { api } from './api.js'
const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['1y', '1 year'], ['all', 'All time']]
const P = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6', '#84cc16', '#ec4899']
export default function Analytics({ tick }) {
  const [range, setRange] = useState('1y'); const [d, setD] = useState(null)
  useEffect(() => {
    const load = () => api(`/api/analytics?range=${range}`).then(setD)
    load(); const t = setInterval(load, 10000); return () => clearInterval(t)   // 10s auto-refresh like the original
  }, [range, tick])
  if (!d) return <div className="card">Loading…</div>
  const c = d.charts; const ds = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color })
  return (<>
    <div className="bar chips">{RANGES.map(([k, l]) => <button key={k} className={'btn sm' + (k === range ? '' : ' ghost')} onClick={() => setRange(k)}>{l}</button>)}
      <a className="btn ghost sm" href={`/api/analytics/export?range=${range}`}>Export CSV</a><small style={{ alignSelf: 'center' }}>Updated {d.last_updated}</small></div>
    <div className="grid two">
      <div className="card"><h3>Contacts over time</h3><Line data={{ labels: c.contacts_over_time.map((x) => x.label), datasets: [ds('New contacts', c.contacts_over_time.map((x) => x.new_contacts), P[0])] }} /></div>
      <div className="card"><h3>Revenue over time</h3><Line data={{ labels: c.revenue_over_time.map((x) => x.label), datasets: [ds('Revenue', c.revenue_over_time.map((x) => x.revenue), P[1]), ds('Cumulative', c.revenue_over_time.map((x) => x.cumulative_revenue), P[0])] }} /></div>
      <div className="card"><h3>Pipeline value by stage</h3><Bar data={{ labels: c.pipeline_by_stage.map((x) => x.stage), datasets: [ds('Value', c.pipeline_by_stage.map((x) => x.total_value), P[0])] }} /></div>
      <div className="card"><h3>Lead sources</h3><Doughnut data={{ labels: c.lead_sources_distribution.map((x) => x.source), datasets: [{ data: c.lead_sources_distribution.map((x) => x.count), backgroundColor: P }] }} /></div>
      <div className="card"><h3>Contacts by industry</h3><Doughnut data={{ labels: c.contacts_by_industry.map((x) => x.industry), datasets: [{ data: c.contacts_by_industry.map((x) => x.count), backgroundColor: P }] }} /></div>
      <div className="card"><h3>Won vs lost deals</h3><Bar data={{ labels: ['Won', 'Lost', 'Open'], datasets: [{ label: 'Deals', data: [c.won_vs_lost.won_count, c.won_vs_lost.lost_count, c.won_vs_lost.open_count], backgroundColor: [P[1], P[3], P[2]] }] }} /></div>
    </div></>)
}
