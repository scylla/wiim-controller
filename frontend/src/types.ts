export interface Device {
  ip: string
  name: string | null
  model: string | null
  firmware?: string | null
  validated?: boolean
}

export interface PEQBand {
  letter: string
  mode: number // -1 Off, 0 Low-shelf, 1 Peak, 2 High-shelf
  frequency: number
  q: number
  gain: number
}

export interface PEQSettings {
  source_name: string
  enabled: boolean
  channel_mode: string
  name: string
  bands: PEQBand[]
  bands_l: PEQBand[]
  bands_r: PEQBand[]
}

export interface PEQPresetInfo {
  name: string
  channel_mode: string
  preset_type: string // "Custom" | "RC" (RoomFit) | "Preset"
}

export interface IOState {
  input_sources: string[]
  output_modes: string[]
  current_input?: string | null
  current_output?: string | null
}

export interface EQState {
  presets: string[]
  enabled: boolean
  current?: string | null
}
