import { useMemo, useRef, useState } from 'react'
import { logFreqs, responseDb } from '../biquad'
import type { PEQBand } from '../types'

const W = 720
const H = 260
const PAD = { l: 40, r: 12, t: 10, b: 24 }
const FMIN = 20
const FMAX = 20000
const GMAX = 12

const fx = (f: number) =>
  PAD.l + ((Math.log(f / FMIN) / Math.log(FMAX / FMIN)) * (W - PAD.l - PAD.r))
const gy = (g: number) => PAD.t + ((GMAX - g) / (2 * GMAX)) * (H - PAD.t - PAD.b)
const xf = (x: number) =>
  FMIN * Math.exp(((x - PAD.l) / (W - PAD.l - PAD.r)) * Math.log(FMAX / FMIN))
const yg = (y: number) => GMAX - ((y - PAD.t) / (H - PAD.t - PAD.b)) * 2 * GMAX

const MODE_NAMES: Record<number, string> = { [-1]: 'Off', 0: 'Low shelf', 1: 'Peak', 2: 'High shelf' }

interface Props {
  bands: PEQBand[]
  onChange: (bands: PEQBand[]) => void
}

export default function PEQEditor({ bands, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [selected, setSelected] = useState(0)
  const [dragging, setDragging] = useState(false)

  const freqs = useMemo(() => logFreqs(240), [])
  const curve = useMemo(() => responseDb(bands, freqs), [bands, freqs])

  const path = useMemo(() => {
    return curve
      .map((db, i) => `${i === 0 ? 'M' : 'L'}${fx(freqs[i]).toFixed(1)},${gy(Math.max(-GMAX, Math.min(GMAX, db))).toFixed(1)}`)
      .join(' ')
  }, [curve, freqs])

  const update = (idx: number, patch: Partial<PEQBand>) => {
    const next = bands.map((b, i) => (i === idx ? { ...b, ...patch } : b))
    onChange(next)
  }

  const svgPoint = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging) return
    const { x, y } = svgPoint(e)
    update(selected, {
      frequency: Math.round(Math.max(FMIN, Math.min(FMAX, xf(x)))),
      gain: Math.round(Math.max(-GMAX, Math.min(GMAX, yg(y))) * 10) / 10,
    })
  }

  const gridFreqs = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]
  const sel = bands[selected]

  return (
    <div className="peq-editor">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => setDragging(false)}
      >
        {gridFreqs.map((f) => (
          <g key={f}>
            <line x1={fx(f)} y1={PAD.t} x2={fx(f)} y2={H - PAD.b} className="grid" />
            <text x={fx(f)} y={H - 8} className="tick" textAnchor="middle">
              {f >= 1000 ? `${f / 1000}k` : f}
            </text>
          </g>
        ))}
        {[-12, -6, 0, 6, 12].map((g) => (
          <g key={g}>
            <line x1={PAD.l} y1={gy(g)} x2={W - PAD.r} y2={gy(g)} className={g === 0 ? 'grid zero' : 'grid'} />
            <text x={PAD.l - 6} y={gy(g) + 4} className="tick" textAnchor="end">{g}</text>
          </g>
        ))}
        <path d={path} className="curve" />
        {bands.map((b, i) => (
          <circle
            key={b.letter}
            cx={fx(b.frequency)}
            cy={gy(Math.max(-GMAX, Math.min(GMAX, b.gain)))}
            r={i === selected ? 9 : 7}
            className={`handle ${i === selected ? 'selected' : ''} ${b.mode === -1 ? 'off' : ''}`}
            onPointerDown={(e) => {
              setSelected(i)
              setDragging(true)
              ;(e.target as Element).setPointerCapture(e.pointerId)
            }}
          >
            <title>{`${b.letter.toUpperCase()}: ${b.frequency} Hz, ${b.gain} dB, Q ${b.q}`}</title>
          </circle>
        ))}
        {bands.map((b, i) => (
          <text
            key={`label-${b.letter}`}
            x={fx(b.frequency)}
            y={gy(Math.max(-GMAX, Math.min(GMAX, b.gain))) + 3.5}
            className="handle-label"
            textAnchor="middle"
            onPointerDown={() => setSelected(i)}
          >
            {i + 1}
          </text>
        ))}
      </svg>

      {sel && (
        <div className="band-controls">
          <span className="band-title">Band {selected + 1}</span>
          <label>
            Type
            <select value={sel.mode} onChange={(e) => update(selected, { mode: Number(e.target.value) })}>
              {Object.entries(MODE_NAMES).map(([v, n]) => (
                <option key={v} value={v}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Freq (Hz)
            <input type="number" min={10} max={22000} value={sel.frequency}
              onChange={(e) => update(selected, { frequency: Number(e.target.value) })} />
          </label>
          <label>
            Gain (dB)
            <input type="number" min={-12} max={12} step={0.1} value={sel.gain}
              onChange={(e) => update(selected, { gain: Number(e.target.value) })} />
          </label>
          <label>
            Q
            <input type="number" min={0.1} max={24} step={0.1} value={sel.q}
              onChange={(e) => update(selected, { q: Number(e.target.value) })} />
          </label>
        </div>
      )}
      <p className="hint">Drag a numbered handle to set frequency/gain. Select a band to edit its type and Q.</p>
    </div>
  )
}
