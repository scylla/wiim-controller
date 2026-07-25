import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { IOState } from '../types'

const INPUT_LABELS: Record<string, string> = {
  wifi: 'WiFi / Streaming',
  bluetooth: 'Bluetooth',
  line_in: 'Line In',
  optical: 'Optical In',
}

// The device reports the concrete active source (e.g. "qobuz", "spotify",
// "airplay"); map it to the input chip it belongs to so the right one lights up.
function chipForSource(source?: string | null): string | null {
  if (!source) return null
  const s = source.toLowerCase()
  if (s.includes('bluetooth') || s === 'bt') return 'bluetooth'
  if (s.includes('optical') || s.includes('spdif')) return 'optical'
  if (s.includes('line') || s === 'rca' || s.includes('aux')) return 'line_in'
  // Everything else the WiiM plays is streamed over the network → WiFi input.
  return 'wifi'
}

export default function IO({ ip }: { ip: string }) {
  const [io, setIo] = useState<IOState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setIo(await api.getIo(ip))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [ip])

  useEffect(() => { void refresh() }, [refresh])

  const change = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      // the device takes a moment to switch before reporting new state
      await new Promise((r) => setTimeout(r, 800))
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!io) return <div className="page">{error ? <div className="error">{error}</div> : <p className="hint">Loading…</p>}</div>

  const activeChip = chipForSource(io.current_input)

  return (
    <div className="page">
      {error && <div className="error">{error}</div>}
      <section className="card">
        <h2>Input source</h2>
        <div className="chip-row">
          {io.input_sources.map((s) => (
            <button key={s} className={`chip ${activeChip === s ? 'active' : ''}`} disabled={busy}
              onClick={() => change(() => api.setInput(ip, s))}>
              {INPUT_LABELS[s] ?? s}
            </button>
          ))}
        </div>
        <p className="hint">
          Current: {activeChip ? INPUT_LABELS[activeChip] ?? activeChip : 'unknown'}
          {io.current_input && io.current_input !== activeChip && ` (${io.current_input})`}
        </p>
      </section>

      <section className="card">
        <h2>Audio output</h2>
        <div className="chip-row">
          {io.output_modes.map((m) => (
            <button key={m} className={`chip ${io.current_output === m ? 'active' : ''}`} disabled={busy}
              onClick={() => change(() => api.setOutput(ip, m))}>
              {m}
            </button>
          ))}
        </div>
        <p className="hint">
          Current: {io.current_output ?? 'unknown'} — Bluetooth output can’t be switched via the API (WiiM limitation).
        </p>
      </section>
    </div>
  )
}
