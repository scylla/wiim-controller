// RBJ audio-EQ-cookbook biquad magnitude responses, used to draw the
// combined PEQ frequency-response curve exactly as the DSP applies it.
import type { PEQBand } from './types'

const FS = 48000

interface Coeffs { b0: number; b1: number; b2: number; a0: number; a1: number; a2: number }

function coeffs(band: PEQBand): Coeffs | null {
  const { mode, frequency, q, gain } = band
  if (mode === -1 || gain === 0) return null
  const A = Math.pow(10, gain / 40)
  const w0 = (2 * Math.PI * frequency) / FS
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  const alpha = sin / (2 * q)

  if (mode === 1) {
    // Peaking
    return {
      b0: 1 + alpha * A, b1: -2 * cos, b2: 1 - alpha * A,
      a0: 1 + alpha / A, a1: -2 * cos, a2: 1 - alpha / A,
    }
  }
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha
  if (mode === 0) {
    // Low shelf
    return {
      b0: A * (A + 1 - (A - 1) * cos + twoSqrtAAlpha),
      b1: 2 * A * (A - 1 - (A + 1) * cos),
      b2: A * (A + 1 - (A - 1) * cos - twoSqrtAAlpha),
      a0: A + 1 + (A - 1) * cos + twoSqrtAAlpha,
      a1: -2 * (A - 1 + (A + 1) * cos),
      a2: A + 1 + (A - 1) * cos - twoSqrtAAlpha,
    }
  }
  // High shelf
  return {
    b0: A * (A + 1 + (A - 1) * cos + twoSqrtAAlpha),
    b1: -2 * A * (A - 1 + (A + 1) * cos),
    b2: A * (A + 1 + (A - 1) * cos - twoSqrtAAlpha),
    a0: A + 1 - (A - 1) * cos + twoSqrtAAlpha,
    a1: 2 * (A - 1 - (A + 1) * cos),
    a2: A + 1 - (A - 1) * cos - twoSqrtAAlpha,
  }
}

function magnitudeDb(c: Coeffs, freq: number): number {
  const w = (2 * Math.PI * freq) / FS
  const cw = Math.cos(w)
  const c2w = Math.cos(2 * w)
  // |H(e^jw)|^2 = (b0^2+b1^2+b2^2 + 2(b0b1+b1b2)cos w + 2 b0b2 cos 2w) /
  //               (a0^2+a1^2+a2^2 + 2(a0a1+a1a2)cos w + 2 a0a2 cos 2w)
  const num2 =
    c.b0 * c.b0 + c.b1 * c.b1 + c.b2 * c.b2 +
    2 * (c.b0 * c.b1 + c.b1 * c.b2) * cw + 2 * c.b0 * c.b2 * c2w
  const den2 =
    c.a0 * c.a0 + c.a1 * c.a1 + c.a2 * c.a2 +
    2 * (c.a0 * c.a1 + c.a1 * c.a2) * cw + 2 * c.a0 * c.a2 * c2w
  return 10 * Math.log10(Math.max(num2, 1e-20) / Math.max(den2, 1e-20))
}

/** Combined response of all bands in dB at each of `freqs`. */
export function responseDb(bands: PEQBand[], freqs: number[]): number[] {
  const cs = bands.map(coeffs).filter((c): c is Coeffs => c !== null)
  return freqs.map((f) => cs.reduce((sum, c) => sum + magnitudeDb(c, f), 0))
}

/** Log-spaced frequencies for the plot. */
export function logFreqs(n = 200, from = 20, to = 20000): number[] {
  const out: number[] = []
  const ratio = Math.log(to / from)
  for (let i = 0; i < n; i++) out.push(from * Math.exp((ratio * i) / (n - 1)))
  return out
}

/** Parse REW / AutoEQ "Filter N: ON PK Fc 63.5 Hz Gain -4.2 dB Q 4.00" text. */
export function parseRewFilters(text: string, maxBands = 10): PEQBand[] {
  const letters = 'abcdefghijklmnopqrstuvwx'
  const bands: PEQBand[] = []
  const re = /ON\s+(PK|LS|LSC|HS|HSC)\s+Fc\s+([\d.]+)\s*Hz\s+Gain\s+(-?[\d.]+)\s*dB(?:\s+Q\s+([\d.]+))?/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null && bands.length < maxBands) {
    const type = m[1].toUpperCase()
    bands.push({
      letter: letters[bands.length],
      mode: type.startsWith('LS') ? 0 : type.startsWith('HS') ? 2 : 1,
      frequency: parseFloat(m[2]),
      q: m[4] ? parseFloat(m[4]) : 0.707,
      gain: parseFloat(m[3]),
    })
  }
  return bands
}
