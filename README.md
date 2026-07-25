# WiiM Controller

A self-hosted local web app for controlling [WiiM](https://www.wiimhome.com/)
network audio streamers on your LAN. Built and tested against a **WiiM Pro**
(should also work on Pro Plus / Ultra / Amp with minor differences).

It focuses on three things the official app makes fiddly or doesn't script:

- **Input / output switching**
- **Parametric EQ with independent Left / Right channels** (plus REW import)
- **Analog-style VU meters**

> Unofficial project. Not affiliated with or endorsed by WiiM / LinkPlay. It
> talks to your device over the documented (and some reverse-engineered) HTTP
> API on your local network. Everything stays on your LAN — no cloud, no
> accounts, **no credentials or secrets required**.

---

## Features

### Inputs & Outputs
- Switch **input source**: WiFi / Streaming, Bluetooth, Line In, Optical.
- Switch **hardware output**: Line Out, Optical Out, Coax Out.
- The active input is highlighted even while streaming (Spotify/AirPlay/etc. map
  to the WiFi/Streaming input).
- Note: Bluetooth *output* can't be selected via the WiiM API (device limitation).

### EQ
- **Load a built-in preset EQ** (Flat, Rock, Jazz, …) and toggle EQ on/off.
- **Parametric EQ (PEQ)** with an interactive frequency-response editor:
  - Independent **Left** and **Right** channel editing.
  - Drag band handles for frequency/gain; set type (peak / low-shelf / high-shelf)
    and Q. The curve is computed with real RBJ biquad math, so it matches what
    the device applies.
  - **Load, save, and delete** named PEQ presets on the device.
  - **Import REW / AutoEQ filter text** for each channel.

### VU Meters
- Analog needle-style stereo VU meters (vintage amp look) with peak-hold and an
  overload indicator.
- The WiiM HTTP API exposes **no** live level data, so the meters read **this
  machine's audio input** via the Web Audio API. Pick the input device in the
  tab. To meter the WiiM's actual output, feed its analog/optical out into a
  stereo input on this machine and select it.

---

## Requirements

- **Python 3.11+** (backend)
- **Node.js 18+** and npm (frontend build)
- A **WiiM device on the same LAN/VLAN** (SSDP discovery needs the device
  reachable; you can also add it by IP)
- A modern browser (Chrome/Edge/Safari). The VU meters need microphone
  permission for the chosen audio input.

Backend Python dependencies (also pinned in `backend/pyproject.toml`):
`fastapi`, `uvicorn[standard]`, `pywiim` (>=2.3,<3), `httpx`, `python-dotenv`.

---

## Install & run

```bash
git clone https://github.com/<your-username>/wiim-controller.git
cd wiim-controller

# 1) Backend (Python 3.11+)
cd backend
python3 -m venv .venv
./.venv/bin/pip install fastapi 'uvicorn[standard]' pywiim httpx python-dotenv
#   (or: ./.venv/bin/pip install .   — uses pyproject.toml)

# 2) Frontend (built once; the backend serves the static build)
cd ../frontend
npm install
npm run build

# 3) Run the backend — it serves the built UI
cd ../backend
./.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8321
```

Open **http://localhost:8321** (or `http://<this-machine-ip>:8321` from another
device on the network). Click **Discover**, or add the WiiM's IP manually.

### Frontend development

For live-reloading UI work, run the Vite dev server (it proxies `/api` and `/ws`
to the backend on port 8321):

```bash
cd frontend
npm run dev
```

---

## Configuration

**No credentials or secrets are needed.** All configuration is optional and set
via environment variables (or a `backend/.env` file — copy `backend/.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `WIIM_DEVICE_IPS` | *(empty)* | Comma-separated device IPs to skip SSDP discovery |
| `WIIMCTL_HOST` | `0.0.0.0` | Server bind address |
| `WIIMCTL_PORT` | `8321` | Server port |

`backend/.env` and the local device cache (`backend/devices.json`) are
git-ignored and never committed.

---

## How it works

- The backend (FastAPI) is the only thing that talks to the WiiM, using
  [pywiim](https://github.com/mjcumming/pywiim) over the device's HTTP API. The
  frontend (React + Vite) only talks to the backend.
- **Preset EQ and input/output switching** use documented WiiM API commands.
- **Parametric EQ** uses WiiM's reverse-engineered LV2 endpoints (via pywiim).
  These work on current firmware but are unofficial — a firmware update could
  change them; if that happens the PEQ section shows an error and preset EQ still
  works.
- WiiM devices **nap their Wi-Fi** for ~10-second stretches; reads retry through
  the naps, and the input/output panel degrades gracefully (chips stay usable)
  instead of erroring.

---

## Project layout

```
backend/            FastAPI app (Python)
  app/
    main.py         app, discovery routes, static hosting
    devices.py      SSDP discovery + per-device client registry
    routes_io.py    input/output switching
    routes_eq.py    preset EQ
    routes_peq.py   parametric EQ (LV2) + presets
frontend/           Vite + React + TypeScript
  src/
    pages/          IO, EQ, Levels (VU meters)
    components/     PEQ editor, per-channel PEQ, VU meter
    biquad.ts       biquad response math + REW/AutoEQ parser
```

---

## Compatibility

Developed and verified against a **WiiM Pro** (firmware Linkplay 4.8). Other WiiM
models expose the same core API; available inputs/outputs differ per model, and
the PEQ endpoints depend on firmware.

## License

MIT — see [LICENSE](LICENSE).
