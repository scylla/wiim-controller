import { useCallback, useEffect, useState } from 'react'
import { api, withWake } from '../api'
import { parseRewFilters } from '../biquad'
import type { PEQBand, PEQPresetInfo, PEQSettings } from '../types'
import PEQEditor from './PEQEditor'

const LETTERS = 'abcdefghij'

const defaultBands = (): PEQBand[] =>
  [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((f, i) => ({
    letter: LETTERS[i], mode: 1, frequency: f, q: 1.41, gain: 0,
  }))

const pad10 = (bands: PEQBand[]): PEQBand[] => {
  const out = bands.slice(0, 10)
  while (out.length < 10) {
    out.push({ letter: LETTERS[out.length], mode: -1, frequency: 1000, q: 1.41, gain: 0 })
  }
  return out.map((b, i) => ({ ...b, letter: LETTERS[i] }))
}

/** Preset-driven Left/Right PEQ editing with REW import per channel.

    Pick a saved PEQ preset (or edit the live source EQ), adjust each
    channel independently, apply to the device, and save back. */
export default function ChannelPEQ({ ip }: { ip: string }) {
  const [peq, setPeq] = useState<PEQSettings | null>(null)
  const [presets, setPresets] = useState<PEQPresetInfo[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [bandsL, setBandsL] = useState<PEQBand[]>(defaultBands())
  const [bandsR, setBandsR] = useState<PEQBand[]>(defaultBands())
  const [channel, setChannel] = useState<'L' | 'R'>('L')
  const [dirty, setDirty] = useState(false)
  const [rewL, setRewL] = useState('')
  const [rewR, setRewR] = useState('')
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadSettings = (settings: PEQSettings) => {
    setPeq(settings)
    if (settings.channel_mode === 'L/R') {
      setBandsL(pad10(settings.bands_l.length ? settings.bands_l : defaultBands()))
      setBandsR(pad10(settings.bands_r.length ? settings.bands_r : defaultBands()))
    } else {
      const shared = settings.bands.length ? settings.bands : defaultBands()
      setBandsL(pad10(shared))
      setBandsR(pad10(shared))
    }
    setDirty(false)
  }

  const refresh = useCallback(async () => {
    setError(null)
    try {
      loadSettings(await withWake(() => api.getPeq(ip)))
      const groups = await withWake(() => api.peqPresets(ip))
      setPresets(Object.values(groups).flat())
    } catch (e) {
      setError(`PEQ read failed (device may be napping): ${(e as Error).message}`)
    }
  }, [ip])

  useEffect(() => { void refresh() }, [refresh])

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const selectPreset = (name: string) =>
    run('load', async () => {
      loadSettings(await withWake(() => api.loadPeqPreset(ip, name)))
      setSelected(name)
    })

  const apply = () => run('apply', async () => {
    await api.setPeqBandsLR(ip, bandsL, bandsR)
    setDirty(false)
  })

  const applyAndSave = () => run('save', async () => {
    await api.setPeqBandsLR(ip, bandsL, bandsR)
    await api.savePeqPreset(ip, selected!)
    setDirty(false)
  })

  const saveAsNew = () => {
    const name = newName.trim()
    if (!name) return
    if (presets.some((p) => p.name === name) &&
        !confirm(`A preset named "${name}" already exists. Overwrite it?`)) return
    void run('save-new', async () => {
      await api.setPeqBandsLR(ip, bandsL, bandsR)
      await api.savePeqPreset(ip, name)
      setNewName('')
      await refresh()
      loadSettings(await withWake(() => api.loadPeqPreset(ip, name)))
      setSelected(name)
    })
  }

  const deletePreset = (name: string) => {
    if (!confirm(`Delete PEQ preset "${name}"? This can't be undone.`)) return
    void run('delete', async () => {
      await api.deletePeqPreset(ip, name)
      if (selected === name) setSelected(null)
      await refresh()
    })
  }

  const parseChannel = () => {
    const left = rewL.trim() ? parseRewFilters(rewL, 10) : null
    const right = rewR.trim() ? parseRewFilters(rewR, 10) : null
    if (rewL.trim() && (!left || left.length === 0)) { setError('No filters recognized in the left-channel text'); return }
    if (rewR.trim() && (!right || right.length === 0)) { setError('No filters recognized in the right-channel text'); return }
    if (left?.length) setBandsL(pad10(left))
    if (right?.length) setBandsR(pad10(right))
    setDirty(true)
  }

  if (error && !peq) {
    return (
      <div className="error">
        {error} <button onClick={() => void refresh()}>Retry</button>
      </div>
    )
  }
  if (!peq) return <p className="hint">Loading PEQ presets (waking the device can take ~10s)…</p>

  return (
    <>
      {error && <div className="error">{error}</div>}

      <h4>Pick a PEQ preset to edit (loads it on the device)</h4>
      <div className="chip-row">
        <button className={`chip ${selected === null ? 'active' : ''}`} disabled={busy !== null}
          onClick={() => { setSelected(null); void refresh() }}>
          Current source EQ
        </button>
        {presets.map((p) => (
          <span key={p.name} className="preset-chip">
            <button className={`chip ${selected === p.name ? 'active' : ''}`}
              disabled={busy !== null} onClick={() => void selectPreset(p.name)}>
              {p.name}{p.channel_mode === 'L/R' ? ' (L/R)' : ''}
            </button>
            <button className="chip-x" title={`Delete "${p.name}"`}
              disabled={busy !== null} onClick={() => deletePreset(p.name)}>×</button>
          </span>
        ))}
      </div>
      {presets.length === 0 && <p className="hint">No saved PEQ presets yet — edit the channels below and save one.</p>}

      <div className="row">
        <span className="chip-row">
          <button className={`chip ${channel === 'L' ? 'active' : ''}`} onClick={() => setChannel('L')}>Left</button>
          <button className={`chip ${channel === 'R' ? 'active' : ''}`} onClick={() => setChannel('R')}>Right</button>
        </span>
        <span className="hint">
          {selected ? `editing preset: ${selected}` : `editing live EQ — source: ${peq.source_name || 'current'}`}
          {peq.channel_mode !== 'L/R' && ' (stereo preset: both channels start identical)'}
        </span>
      </div>
      <PEQEditor
        bands={channel === 'L' ? bandsL : bandsR}
        onChange={(b) => { (channel === 'L' ? setBandsL : setBandsR)(b); setDirty(true) }}
      />
      <div className="row">
        <button className="primary" disabled={!dirty || busy !== null} onClick={apply}>
          {busy === 'apply' ? 'Applying…' : 'Apply both channels to device'}
        </button>
        {selected && (
          <>
            <button className="primary" disabled={!dirty || busy !== null} onClick={applyAndSave}>
              {busy === 'save' ? 'Saving…' : `Apply & save to "${selected}"`}
            </button>
            <button className="danger" disabled={busy !== null} onClick={() => deletePreset(selected)}>
              {busy === 'delete' ? 'Deleting…' : 'Delete preset'}
            </button>
          </>
        )}
        <button disabled={busy !== null} onClick={() => void refresh()}>Revert to device</button>
      </div>

      <h4>Save as a new PEQ preset</h4>
      <div className="row">
        <input className="grow" placeholder="New preset name" value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') saveAsNew() }} />
        <button className="primary" disabled={!newName.trim() || busy !== null} onClick={saveAsNew}>
          {busy === 'save-new' ? 'Saving…' : 'Save current as new preset'}
        </button>
      </div>
      <p className="hint">Saves the current Left/Right editor state as a new named preset (L/R mode).</p>

      <h4>Import REW / AutoEQ filters per channel</h4>
      <div className="row">
        <textarea className="grow" rows={4} value={rewL} placeholder={'Left channel REW export…'}
          onChange={(e) => setRewL(e.target.value)} />
        <textarea className="grow" rows={4} value={rewR} placeholder={'Right channel REW export…'}
          onChange={(e) => setRewR(e.target.value)} />
      </div>
      <div className="row">
        <button disabled={(!rewL.trim() && !rewR.trim()) || busy !== null} onClick={parseChannel}>
          Parse into editors
        </button>
      </div>
    </>
  )
}
