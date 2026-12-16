import { useEffect, useState } from 'react'
import { api, money } from './api.js'
import { RESOURCES } from './resources.js'

const MONEY = ['annual_revenue', 'estimated_value', 'value']
const dt = (v) => (v ? String(v).replace(' ', 'T').slice(0, 16) : '')
export default function Resource({ name, meta, tick, notify, refresh }) {
  const cfg = RESOURCES[name]
  const [rows, setRows] = useState([]); const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1); const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null); const [err, setErr] = useState('')
  const per = 15
  useEffect(() => {
    api(`/api/${name}?page=${page}&per_page=${per}&q=${encodeURIComponent(q)}`)
      .then((d) => { setRows(d.items || []); setTotal(d.total || 0) }).catch((e) => notify(e.message))
  }, [name, page, q, tick])
  const cell = (r, c) => { const v = typeof c[1] === 'function' ? c[1](r) : r[c[1]]; return MONEY.includes(c[1]) ? money(v) : v ?? '' }
  const act = async (fn, msg) => { try { await fn(); notify(msg); refresh() } catch (e) { notify(e.message) } }
  const save = async (e) => {
    e.preventDefault(); setErr('')
    const body = Object.fromEntries(cfg.fields.map(([k, , t]) => [k, t === 'checkbox' ? !!edit[k] : edit[k] === '' ? null : edit[k]]))
    try { await api(edit.id ? `/api/${name}/${edit.id}` : `/api/${name}`, edit.id ? 'PUT' : 'POST', body); setEdit(null); notify('Saved'); refresh() }
    catch (ex) { setErr(ex.message) }
  }
  const field = ([k, label, type = 'text', opts]) => (
    <div key={k} className={type === 'textarea' ? 'full' : ''}><label>{label}</label>
      {type === 'select' ? <select value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}><option value="">—</option>
        {opts(meta).map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o}>{o}</option>)}</select>
      : type === 'textarea' ? <textarea rows={3} value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
      : type === 'checkbox' ? <input type="checkbox" checked={!!edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.checked })} style={{ width: 'auto' }} />
      : <input type={type} value={type === 'datetime-local' ? dt(edit[k]) : edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />}</div>)
  return (
    <div className="card">
      <div className="bar"><input placeholder={`Search ${cfg.title.toLowerCase()}…`} value={q} onChange={(e) => { setPage(1); setQ(e.target.value) }} />
        <button className="btn" onClick={() => { setErr(''); setEdit({}) }}>Add {cfg.title.slice(0, -1).toLowerCase()}</button></div>
      <div style={{ overflowX: 'auto' }}><table><thead><tr>{cfg.cols.map((c) => <th key={c[0]}>{c[0]}</th>)}<th /></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}>
          {cfg.cols.map((c) => <td key={c[0]}>{cfg.stage && c[1] === 'stage'
            ? <select value={r.stage} onChange={(e) => act(() => api(`/api/deals/${r.id}/stage`, 'PATCH', { stage: e.target.value }), 'Stage updated')}>{meta.enums.deal_stages.map((s) => <option key={s}>{s}</option>)}</select>
            : cell(r, c)}</td>)}
          <td style={{ whiteSpace: 'nowrap' }}>
            {cfg.toggle && <button className="btn ghost sm" onClick={() => act(() => api(`/api/tasks/${r.id}/toggle`, 'PATCH'), 'Task updated')}>{r.status === 'Completed' ? 'Reopen' : 'Done'}</button>}{' '}
            <button className="btn ghost sm" onClick={() => { setErr(''); setEdit(r) }}>Edit</button>{' '}
            <button className="btn red sm" onClick={() => confirm('Delete this record?') && act(() => api(`/api/${name}/${r.id}`, 'DELETE'), 'Deleted')}>Delete</button></td></tr>)}
          {!rows.length && <tr><td colSpan={cfg.cols.length + 1}>Nothing here yet. Add the first record with the button above.</td></tr>}</tbody></table></div>
      <div className="pager"><span>{total} records</span><button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span><button className="btn ghost sm" disabled={page * per >= total} onClick={() => setPage(page + 1)}>Next</button></div>
      {edit && <div className="modal"><form onSubmit={save}>{cfg.fields.map(field)}
        {err && <div className="err full">{err}</div>}
        <div className="full"><button className="btn">Save</button>{' '}<button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div></form></div>}
    </div>
  )
}
