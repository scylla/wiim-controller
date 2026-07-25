import { useEffect, useState } from 'react'
import { api } from './api'
import EQ from './pages/EQ'
import IO from './pages/IO'
import Levels from './pages/Levels'
import type { Device } from './types'

const TABS = ['Inputs & Outputs', 'EQ', 'VU Meters'] as const
type Tab = (typeof TABS)[number]

export default function App() {
  const [devices, setDevices] = useState<Device[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('Inputs & Outputs')
  const [manualIp, setManualIp] = useState('')
  const [discovering, setDiscovering] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const discover = async () => {
    setDiscovering(true)
    setError(null)
    try {
      const found = await api.discover()
      setDevices(found)
      setSelected((cur) => cur ?? (found.length > 0 ? found[0].ip : null))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setDiscovering(false)
    }
  }

  useEffect(() => {
    api.listDevices().then((d) => {
      setDevices(d)
      if (d.length > 0) setSelected(d[0].ip)
      else void discover()
    }).catch((e) => setError((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addManual = async () => {
    setError(null)
    try {
      const dev = await api.addManual(manualIp.trim())
      setDevices(await api.listDevices())
      setSelected(dev.ip)
      setManualIp('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="app">
      <header>
        <h1>WiiM Controller</h1>
        <div className="row">
          <select value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}>
            {devices.length === 0 && <option value="">No devices</option>}
            {devices.map((d) => (
              <option key={d.ip} value={d.ip}>
                {d.name ?? d.ip}{d.model ? ` (${d.model})` : ''} — {d.ip}
              </option>
            ))}
          </select>
          <button onClick={() => void discover()} disabled={discovering}>
            {discovering ? 'Scanning…' : 'Discover'}
          </button>
          <input placeholder="Add by IP" value={manualIp} onChange={(e) => setManualIp(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && manualIp.trim()) void addManual() }} />
        </div>
        <nav>
          {TABS.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
          ))}
        </nav>
      </header>

      {error && <div className="error">{error}</div>}

      {!selected ? (
        <div className="page">
          <section className="card">
            <h2>No device selected</h2>
            <p className="hint">
              Hit Discover (device must be on the same network), or add your WiiM’s IP manually.
            </p>
          </section>
        </div>
      ) : (
        <>
          {tab === 'Inputs & Outputs' && <IO ip={selected} />}
          {tab === 'EQ' && <EQ ip={selected} />}
          {tab === 'VU Meters' && <Levels />}
        </>
      )}
    </div>
  )
}
