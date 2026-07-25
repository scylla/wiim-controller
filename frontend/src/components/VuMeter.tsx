import { useEffect, useRef, useState } from 'react'

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}
const AC = () => new (window.AudioContext || window.webkitAudioContext!)()

// 0 VU is calibrated to this dBFS level so typical listening sits mid-scale
// and peaks swing into the red — like a real amp meter.
const CAL_OFFSET_DB = 16
const NEEDLE_TAU = 0.18 // seconds; VU-style mechanical damping
const PEAK_DECAY = 14 // VU per second the peak tick falls

// Meter geometry (SVG user units)
const W = 300
const H = 190
const CX = 150
const CY = 176
const R_ARC = 150
const R_TICK_IN = 136
const R_LABEL = 120
const R_NEEDLE = 150
const A_MIN = -52
const A_MAX = 52

// Classic VU scale: nonlinear, compressed at the quiet end, red past 0.
const ANCHORS: [number, number][] = [
  [-20, 0.0], [-10, 0.37], [-7, 0.5], [-5, 0.59],
  [-3, 0.68], [-1, 0.77], [0, 0.83], [3, 1.0],
]
const TICKS = [-20, -10, -7, -5, -3, 0, 3]

function posForDb(db: number): number {
  if (db <= ANCHORS[0][0]) return 0
  if (db >= ANCHORS[ANCHORS.length - 1][0]) return 1
  for (let i = 1; i < ANCHORS.length; i++) {
    const [d1, p1] = ANCHORS[i - 1]
    const [d2, p2] = ANCHORS[i]
    if (db <= d2) return p1 + ((db - d1) / (d2 - d1)) * (p2 - p1)
  }
  return 1
}
const angleForDb = (db: number) => A_MIN + posForDb(db) * (A_MAX - A_MIN)

function polar(r: number, angleDeg: number) {
  const a = (angleDeg * Math.PI) / 180
  return { x: CX + r * Math.sin(a), y: CY - r * Math.cos(a) }
}
function arcPath(r: number, a0: number, a1: number) {
  const s = polar(r, a0)
  const e = polar(r, a1)
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`
}

interface Graph { ctx: AudioContext; stream: MediaStream; raf: number }

function rmsDb(data: Float32Array): number {
  let sum = 0
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i]
  const rms = Math.sqrt(sum / data.length)
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity
}

interface MeterRefs {
  needle: React.RefObject<SVGGElement | null>
  peak: React.RefObject<SVGGElement | null>
  led: React.RefObject<SVGCircleElement | null>
  read: React.RefObject<HTMLSpanElement | null>
}

function MeterFace({ ch, refs }: { ch: string; refs: MeterRefs }) {
  return (
    <div className="lux-meter">
      <svg viewBox={`0 0 ${W} ${H}`} className="lux-svg">
        <defs>
          <radialGradient id={`face-${ch}`} cx="50%" cy="88%" r="90%">
            <stop offset="0%" stopColor="#fbf1d4" />
            <stop offset="62%" stopColor="#f2e4bc" />
            <stop offset="100%" stopColor="#dfcc9c" />
          </radialGradient>
          <linearGradient id={`glass-${ch}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
            <stop offset="30%" stopColor="#ffffff" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`bezel-${ch}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3a3a3e" />
            <stop offset="100%" stopColor="#151517" />
          </linearGradient>
        </defs>

        <rect x="2" y="2" width={W - 4} height={H - 4} rx="10" fill={`url(#bezel-${ch})`} />
        <rect x="8" y="8" width={W - 16} height={H - 16} rx="7" fill={`url(#face-${ch})`} />

        {/* scale arcs */}
        <path d={arcPath(R_ARC, A_MIN, angleForDb(0))} fill="none" stroke="#2b2620" strokeWidth="2.5" />
        <path d={arcPath(R_ARC, angleForDb(0), A_MAX)} fill="none" stroke="#b4331f" strokeWidth="3" />

        {/* ticks + labels */}
        {TICKS.map((db) => {
          const a = angleForDb(db)
          const o = polar(R_ARC, a)
          const i = polar(R_TICK_IN, a)
          const l = polar(R_LABEL, a)
          const red = db >= 0
          return (
            <g key={db}>
              <line x1={o.x} y1={o.y} x2={i.x} y2={i.y}
                stroke={red ? '#b4331f' : '#2b2620'} strokeWidth={db % 5 === 0 || db === -7 || db === -3 ? 2 : 1.2} />
              <text x={l.x} y={l.y + 4} textAnchor="middle" className="lux-tick"
                fill={red ? '#b4331f' : '#2b2620'}>{db > 0 ? `+${db}` : db}</text>
            </g>
          )
        })}

        {/* minor ticks between anchors for a denser vintage face */}
        {[-15, -8, -6, -4, -2].map((db) => {
          const a = angleForDb(db)
          const o = polar(R_ARC, a)
          const i = polar(R_TICK_IN + 6, a)
          return <line key={db} x1={o.x} y1={o.y} x2={i.x} y2={i.y} stroke="#2b2620" strokeWidth="0.9" opacity="0.7" />
        })}

        <text x={CX} y={CY - 30} textAnchor="middle" className="lux-vu">VU</text>
        <text x={CX} y={CY - 14} textAnchor="middle" className="lux-ch">{ch}</text>

        {/* peak-hold tick */}
        <g ref={refs.peak} style={{ transformOrigin: `${CX}px ${CY}px` }}>
          <line x1={CX} y1={CY - R_ARC + 1} x2={CX} y2={CY - R_ARC + 11}
            stroke="#b4331f" strokeWidth="2.5" />
        </g>

        {/* needle */}
        <g ref={refs.needle} style={{ transformOrigin: `${CX}px ${CY}px` }}>
          <line x1={CX} y1={CY + 14} x2={CX} y2={CY - R_NEEDLE + 6}
            stroke="#141414" strokeWidth="1.8" strokeLinecap="round" />
        </g>
        <circle cx={CX} cy={CY} r="7" fill="#1c1c1c" stroke="#000" strokeWidth="1" />
        <circle cx={CX} cy={CY} r="2.5" fill="#e8ddc0" />

        {/* overload LED */}
        <circle ref={refs.led} cx={W - 26} cy={26} r="5" fill="#4a1512" />

        {/* glass highlight */}
        <rect x="8" y="8" width={W - 16} height={(H - 16) * 0.5} rx="7" fill={`url(#glass-${ch})`} />
      </svg>
      <div className="lux-read">{ch} <span ref={refs.read}>—</span></div>
    </div>
  )
}

/** Analog-style stereo VU meters (Luxman-inspired) driven by a selectable input. */
export default function VuMeter() {
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string>('')
  const [mono, setMono] = useState(false)
  const [info, setInfo] = useState<string>('')

  const graph = useRef<Graph | null>(null)
  const sigRef = useRef<HTMLSpanElement>(null)
  const L: MeterRefs = { needle: useRef(null), peak: useRef(null), led: useRef(null), read: useRef(null) }
  const R: MeterRefs = { needle: useRef(null), peak: useRef(null), led: useRef(null), read: useRef(null) }

  const stop = () => {
    const g = graph.current
    if (g) {
      cancelAnimationFrame(g.raf)
      g.stream.getTracks().forEach((t) => t.stop())
      void g.ctx.close()
      graph.current = null
    }
    setRunning(false)
    setInfo('')
  }

  const start = async () => {
    setError(null)
    try {
      // Create + resume the context inside the click gesture first — Safari
      // won't resume a context created after an awaited getUserMedia.
      const ctx = AC()
      await ctx.resume()

      // Don't force channelCount: some mono mics return a silent track when
      // asked for 2 channels. Take what the device gives and split if stereo.
      const base = { echoCancellation: false, autoGainControl: false, noiseSuppression: false }
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId }, ...base } : base,
        })
      } catch {
        // Fall back to the most permissive request if the tuned one is rejected.
        stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      }

      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all.filter((d) => d.kind === 'audioinput'))

      const track = stream.getAudioTracks()[0]
      const chans = track.getSettings().channelCount ?? 1
      const isMono = chans < 2
      setMono(isMono)
      setInfo(`${track.label || 'input'} · ${chans}ch · context ${ctx.state}`)

      const src = ctx.createMediaStreamSource(stream)
      const makeAnalyser = () => {
        const a = ctx.createAnalyser()
        a.fftSize = 1024
        a.smoothingTimeConstant = 0
        return a
      }
      const aL = makeAnalyser()
      const aR = makeAnalyser()
      if (isMono) {
        src.connect(aL); src.connect(aR)
      } else {
        const splitter = ctx.createChannelSplitter(2)
        src.connect(splitter)
        splitter.connect(aL, 0)
        splitter.connect(aR, 1)
      }
      // Pull the graph without audible output.
      const mute = ctx.createGain(); mute.gain.value = 0
      aL.connect(mute); aR.connect(mute); mute.connect(ctx.destination)

      const bufL = new Float32Array(aL.fftSize)
      const bufR = new Float32Array(aR.fftSize)
      const st = {
        L: { disp: A_MIN, peakVu: -20, led: 0 },
        R: { disp: A_MIN, peakVu: -20, led: 0 },
      }
      let prev = performance.now()

      const updateChannel = (
        analyser: AnalyserNode, buf: Float32Array<ArrayBuffer>,
        s: { disp: number; peakVu: number; led: number },
        refs: MeterRefs, dt: number,
      ) => {
        analyser.getFloatTimeDomainData(buf)
        const db = rmsDb(buf)
        const vu = Math.max(-20, Math.min(3, (db > -Infinity ? db : -60) + CAL_OFFSET_DB))
        const targetAngle = angleForDb(vu)
        // exponential approach → mechanical needle damping
        const k = 1 - Math.exp(-dt / NEEDLE_TAU)
        s.disp += (targetAngle - s.disp) * k
        s.peakVu = Math.max(vu, s.peakVu - PEAK_DECAY * dt, -20)
        s.led = vu >= 0 ? 1 : Math.max(0, s.led - dt / 0.2)

        refs.needle.current?.setAttribute('transform', `rotate(${s.disp.toFixed(2)} ${CX} ${CY})`)
        refs.peak.current?.setAttribute('transform', `rotate(${angleForDb(s.peakVu).toFixed(2)} ${CX} ${CY})`)
        refs.led.current?.setAttribute('fill', s.led > 0.5 ? '#ff4433' : '#4a1512')
        if (refs.read.current) refs.read.current.textContent = db > -60 ? `${db.toFixed(0)} dB` : '−∞'
        return db
      }

      const tick = () => {
        const now = performance.now()
        const dt = Math.min(0.1, (now - prev) / 1000)
        prev = now
        const dbL = updateChannel(aL, bufL, st.L, L, dt)
        const dbR = updateChannel(aR, bufR, st.R, R, dt)
        const peak = Math.max(dbL, dbR)
        if (sigRef.current) sigRef.current.textContent = peak > -100 ? `${peak.toFixed(0)} dBFS` : 'silent'
        graph.current!.raf = requestAnimationFrame(tick)
      }
      graph.current = { ctx, stream, raf: requestAnimationFrame(tick) }
      setRunning(true)
    } catch (e) {
      const err = e as Error
      setError(
        err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow it in the browser to see levels.'
          : `Could not start audio input: ${err.message}`,
      )
      setRunning(false)
    }
  }

  const changeDevice = async (id: string) => {
    setDeviceId(id)
    if (running) { stop(); setTimeout(() => void start(), 50) }
  }

  useEffect(() => stop, [])

  return (
    <div>
      {error && <div className="error">{error}</div>}

      <div className="row">
        {!running
          ? <button className="primary" onClick={() => void start()}>Start metering</button>
          : <button onClick={stop}>Stop</button>}
        {devices.length > 0 && (
          <select value={deviceId} onChange={(e) => void changeDevice(e.target.value)}>
            <option value="">Default input</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Input ${d.deviceId.slice(0, 6)}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="lux-rack">
        <MeterFace ch="L" refs={L} />
        <MeterFace ch="R" refs={R} />
      </div>

      {running && (
        <p className="hint">
          {info} · live peak <span ref={sigRef} className="lux-read">—</span>
          {' '}— if this stays “silent” while sound plays, the OS is muting mic access
          (macOS: System Settings → Privacy &amp; Security → Microphone).
        </p>
      )}

      {running && mono && (
        <p className="hint">
          Input is mono, so both meters show the same signal. Select a stereo input
          (e.g. a USB audio interface) for true Left/Right.
        </p>
      )}
      <p className="hint">
        The WiiM HTTP API exposes no live level data, so these meters read this laptop's
        audio input. For the WiiM's actual output, feed its analog/optical out into a
        stereo input on this machine and select it above.
      </p>
    </div>
  )
}
