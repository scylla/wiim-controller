import type { Device, EQState, IOState, PEQBand, PEQPresetInfo, PEQSettings } from './types'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      if (body.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch { /* keep statusText */ }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

// WiiM devices nap their Wi-Fi for ~10s stretches; retry reads through naps.
export async function withWake<T>(fn: () => Promise<T>, tries = 3, delayMs = 4000): Promise<T> {
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      if (i < tries - 1) await new Promise((r) => setTimeout(r, delayMs))
    }
  }
  throw last
}

const post = <T,>(path: string, body?: unknown) =>
  req<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

export const api = {
  // devices
  listDevices: () => req<Device[]>('/api/devices'),
  discover: () => post<Device[]>('/api/devices/discover'),
  addManual: (ip: string) => post<Device>('/api/devices/manual', { ip }),

  // preset EQ (built-in equalizer presets)
  getEq: (ip: string) => req<EQState>(`/api/devices/${ip}/eq`),
  setEqPreset: (ip: string, preset: string) => post(`/api/devices/${ip}/eq/preset`, { preset }),
  setEqEnabled: (ip: string, enabled: boolean) => post(`/api/devices/${ip}/eq/enabled`, { enabled }),

  // parametric EQ (per-source, Left/Right)
  getPeq: (ip: string, source?: string) =>
    req<PEQSettings>(`/api/devices/${ip}/peq${source ? `?source_name=${encodeURIComponent(source)}` : ''}`),
  setPeqBandsLR: (ip: string, bandsL: PEQBand[], bandsR: PEQBand[], source?: string) =>
    post(`/api/devices/${ip}/peq/bands-lr`, { bands_l: bandsL, bands_r: bandsR, source_name: source ?? null }),
  peqPresets: (ip: string) => req<Record<string, PEQPresetInfo[]>>(`/api/devices/${ip}/peq/presets`),
  savePeqPreset: (ip: string, name: string, source?: string) =>
    post(`/api/devices/${ip}/peq/presets/save`, { name, source_name: source ?? null }),
  loadPeqPreset: (ip: string, name: string, source?: string) =>
    post<PEQSettings>(`/api/devices/${ip}/peq/presets/load`, { name, source_name: source ?? null }),
  deletePeqPreset: (ip: string, name: string) =>
    req(`/api/devices/${ip}/peq/presets/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  // inputs & outputs
  getIo: (ip: string) => req<IOState>(`/api/devices/${ip}/io`),
  setInput: (ip: string, source: string) => post(`/api/devices/${ip}/io/input`, { source }),
  setOutput: (ip: string, mode: string) => post(`/api/devices/${ip}/io/output`, { mode }),
}
