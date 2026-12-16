export async function api(url, method = 'GET', body) {
  const res = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    if (res.status === 401 && url !== '/api/auth/login') {
      window.dispatchEvent(new Event('nexuscrm:unauthorized'))
    }
    const error = new Error(data.error || `Request failed (${res.status})`)
    error.status = res.status
    throw error
  }
  return data
}
export const money = (v) => '$' + Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })
