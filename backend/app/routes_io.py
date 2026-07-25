"""Input source and audio output switching routes."""

from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from pywiim import WiiMError

from .devices import manager

# App-canonical input sources shown as chips.
INPUT_SOURCES = ["wifi", "bluetooth", "line_in", "optical"]

# Device-native switchmode tokens. The WiiM Pro accepts "OK" for the wrong
# token but silently ignores it (verified: "line_in" does nothing, "line-in"
# actually switches), so map explicitly to the tokens the device honors.
INPUT_SWITCH_TOKEN = {
    "wifi": "wifi",
    "bluetooth": "bluetooth",
    "line_in": "line-in",
    "optical": "optical",
}

# Names accepted by pywiim's audio_output_name_to_mode
OUTPUT_MODES = ["Line Out", "Optical Out", "Coax Out"]

router = APIRouter(prefix="/api/devices/{ip}/io", tags=["io"])


class SourceBody(BaseModel):
    source: str


class OutputBody(BaseModel):
    mode: str  # e.g. "Line Out", "Optical Out", "Coax Out"


async def _retry(coro_factory, tries: int = 2, delay: float = 2.5):
    """Retry a device call through WiiM's ~10s Wi-Fi naps.

    Kept short (worst case ~10.5s) so two concurrent reads still finish
    inside the 12s per-request watchdog in main.py.
    """
    last: Exception | None = None
    for i in range(tries):
        try:
            return await coro_factory()
        except Exception as exc:  # noqa: BLE001 - surface after retries
            last = exc
            if i < tries - 1:
                await asyncio.sleep(delay)
    assert last is not None
    raise last


async def _read_input(client) -> str | None:
    try:
        status = await _retry(client.get_player_status_model)
        return status.source
    except Exception:
        return None


async def _read_output(client) -> tuple[str | None, dict[str, Any] | None]:
    try:
        output = await _retry(client.get_audio_output_status)
    except Exception:
        return None, None
    if output and "hardware" in output:
        try:
            return client.audio_output_mode_to_name(int(output["hardware"])), output
        except Exception:
            return str(output["hardware"]), output
    return None, output


@router.get("")
async def get_io(ip: str) -> dict[str, Any]:
    """Return the input/output option lists plus current state.

    The option lists are static, so a napping device never blanks the UI:
    current_input/current_output degrade to None but the chips still render
    and remain switchable. Reads run concurrently to stay under the watchdog.
    """
    client = manager.client(ip)
    current_input, (current_output, output) = await asyncio.gather(
        _read_input(client), _read_output(client)
    )
    return {
        "input_sources": INPUT_SOURCES,
        "output_modes": OUTPUT_MODES,
        "current_input": current_input,
        "current_output": current_output,
        "output_raw": output,
    }


@router.post("/input")
async def set_input(ip: str, body: SourceBody) -> dict[str, str]:
    token = INPUT_SWITCH_TOKEN.get(body.source, body.source)
    try:
        await _retry(lambda: manager.client(ip).set_source(token))
    except WiiMError as exc:
        raise HTTPException(status_code=502, detail=f"Input switch failed: {exc}") from exc
    return {"ok": body.source, "token": token}


@router.post("/output")
async def set_output(ip: str, body: OutputBody) -> dict[str, str]:
    try:
        await _retry(lambda: manager.client(ip).set_audio_output_mode(body.mode))
    except WiiMError as exc:
        raise HTTPException(status_code=502, detail=f"Output switch failed: {exc}") from exc
    return {"ok": body.mode}
