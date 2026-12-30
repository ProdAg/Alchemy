const offline = 'The local server is not responding. Run npm start again.'

export async function importApi(body, id) {
  try {
    const res = await fetch(`/api/import${id ? `?id=${id}` : ''}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    const data = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
    if (!res.ok) throw Object.assign(new Error(data.error), { field: data.field })
    return data
  } catch (e) {
    throw e.message === 'Failed to fetch' ? new Error(offline) : e
  }
}

export async function repoApi(body) {
  try {
    const res = await fetch('/api/repo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({ error: res.status === 403 ? 'Restart the app with npm start.' : 'The server sent an unreadable reply.' }))
    if (!res.ok) throw Object.assign(new Error(data.error), { field: data.field })
    return data
  } catch (e) {
    throw e.message === 'Failed to fetch' ? new Error(offline) : e
  }
}

export const STATE = { running: 'Running', 'needs-you': 'Needs you', review: 'Creating', failed: 'Failed', stopped: 'Stopped' }
export const stateOf = (job) => (job.status === 'needs-you' ? 'Needs you' : STATE[job.status] ?? job.status)
