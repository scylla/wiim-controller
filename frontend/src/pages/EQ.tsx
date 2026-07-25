import { useCallback, useEffect, useState } from 'react'
import { api, withWake } from '../api'
import ChannelPEQ from '../components/ChannelPEQ'
import type { EQState } from '../types'

export default function EQ({ ip }: { ip: string }) {
  const [eq, setEq] = useState<EQState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setEq(await withWake(() => api.getEq(ip)))
      setError(null)
    } catch (e) {
      setError(`Preset EQ read failed (device may be napping): ${(e as Error).message}`)
    }
  }, [ip])

  useEffect(() => { void refresh() }, [refresh])

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="page">
      {error && <div className="error">{error}</div>}

      <section className="card">
        <h2>Load a preset EQ</h2>
        {!eq ? (
          <p className="hint">Loading (waking the device can take ~10s)…</p>
        ) : (
          <>
            <label className="toggle">
              <input type="checkbox" checked={eq.enabled}
                onChange={(e) => run('eq-toggle', () => api.setEqEnabled(ip, e.target.checked))} />
              EQ enabled
            </label>
            <div className="chip-row">
              {eq.presets.map((p) => (
                <button key={p}
                  className={`chip ${eq.current === p ? 'active' : ''}`}
                  disabled={busy !== null}
                  onClick={() => run('eq-preset', () => api.setEqPreset(ip, p))}>
                  {p}
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="card">
        <h2>Parametric EQ (Left / Right)</h2>
        <p className="hint">
          Pick a saved PEQ to edit, adjust the left and right channels independently,
          then apply to the device or save back to the preset. You can also paste a REW
          filter export for each channel.
        </p>
        <ChannelPEQ ip={ip} />
      </section>
    </div>
  )
}
