"""Parametric EQ (LV2) and RoomFit routes.

These wrap pywiim's PEQ support, which uses WiiM's unofficial LV2 EQ
endpoints (EQGetLV2SourceBandEx / EQSetLV2SourceBand / EQSourceSave ...).
A firmware update may break them; errors surface as HTTP 502 with detail.

RoomFit updates use RoomCorrSet (verified working on WiiM Pro,
Linkplay.4.8.x): the block is read first, merged with the requested
changes, and written back whole.
"""

from __future__ import annotations

import json
from dataclasses import asdict
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from pywiim import PEQBand, WiiMError

from .devices import manager

router = APIRouter(prefix="/api/devices/{ip}/peq", tags=["peq"])


class BandModel(BaseModel):
    letter: str = Field(pattern="^[a-j]$")
    mode: int = Field(ge=-1, le=2)  # -1=Off, 0=LowShelf, 1=Peak, 2=HighShelf
    frequency: float = Field(ge=10, le=22000)
    q: float = Field(ge=0.01, le=24)
    gain: float = Field(ge=-12, le=12)


class SetBandsBody(BaseModel):
    bands: list[BandModel]
    channel_mode: str = "Stereo"
    source_name: str | None = None


class SetBandsLRBody(BaseModel):
    bands_l: list[BandModel]
    bands_r: list[BandModel]
    source_name: str | None = None


class EnabledBody(BaseModel):
    enabled: bool
    source_name: str | None = None


class NameBody(BaseModel):
    name: str
    source_name: str | None = None


class RenameBody(BaseModel):
    name: str
    new_name: str


def _wrap(exc: WiiMError) -> HTTPException:
    return HTTPException(
        status_code=502,
        detail=f"PEQ endpoint failed (unofficial API, may be firmware-dependent): {exc}",
    )


@router.get("")
async def get_peq(ip: str, source_name: str | None = None) -> dict[str, Any]:
    try:
        peq = await manager.client(ip).get_peq_bands(source_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return asdict(peq)


@router.post("/bands")
async def set_bands(ip: str, body: SetBandsBody) -> dict[str, str]:
    bands = [PEQBand(**b.model_dump()) for b in body.bands]
    try:
        await manager.client(ip).set_peq_bands(
            bands, channel_mode=body.channel_mode, source_name=body.source_name
        )
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": "bands"}


@router.post("/bands-lr")
async def set_bands_lr(ip: str, body: SetBandsLRBody) -> dict[str, str]:
    bands_l = [PEQBand(**b.model_dump()) for b in body.bands_l]
    bands_r = [PEQBand(**b.model_dump()) for b in body.bands_r]
    try:
        await manager.client(ip).set_peq_bands_lr(bands_l, bands_r, source_name=body.source_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": "bands-lr"}


@router.post("/enabled")
async def set_enabled(ip: str, body: EnabledBody) -> dict[str, str]:
    try:
        await manager.client(ip).set_peq_enabled(body.enabled, source_name=body.source_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": str(body.enabled)}


@router.get("/presets")
async def presets(ip: str) -> dict[str, Any]:
    try:
        detailed = await manager.client(ip).get_peq_preset_list_detailed()
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {
        group: [asdict(p) for p in items] for group, items in detailed.items()
    }


@router.post("/presets/save")
async def save_preset(ip: str, body: NameBody) -> dict[str, str]:
    try:
        await manager.client(ip).save_peq(body.name, source_name=body.source_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": body.name}


@router.post("/presets/load")
async def load_preset(ip: str, body: NameBody) -> dict[str, Any]:
    try:
        peq = await manager.client(ip).load_peq(body.name, source_name=body.source_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return asdict(peq)


@router.post("/presets/rename")
async def rename_preset(ip: str, body: RenameBody) -> dict[str, str]:
    try:
        await manager.client(ip).rename_peq(body.name, body.new_name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": body.new_name}


@router.delete("/presets/{name}")
async def delete_preset(ip: str, name: str) -> dict[str, str]:
    try:
        await manager.client(ip).delete_peq(name)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    return {"ok": name}


@router.get("/room-correction")
async def room_correction(ip: str) -> dict[str, Any]:
    """Read-only RoomFit (room correction) settings via RoomCorrGet.

    Note: on WiiM Pro firmware (Linkplay.4.8.x) the EQStat field of this block
    does not track the WiiM Home app's RoomFit toggle, so `enabled` is reported
    as the device states it but flagged unreliable.
    """
    client = manager.client(ip)
    try:
        rc = await client.get_room_correction()
        raw = await client._request("/httpapi.asp?command=RoomCorrGet")
    except WiiMError as exc:
        raise _wrap(exc) from exc
    result = asdict(rc)
    result["enabled_reliable"] = False

    # pywiim only parses bands a-j; RoomFit can use more (a-l seen on Pro
    # firmware), so re-parse the raw band array covering every letter present.
    raw_dict = raw.parsed if isinstance(raw.parsed, dict) else {}
    params: dict[str, float] = {
        b["param_name"]: b["value"]
        for b in raw_dict.get("EQBand", [])
        if isinstance(b, dict) and "param_name" in b
    }
    letters = sorted({name.split("_")[0] for name in params if "_" in name})
    if letters:
        result["bands"] = [
            {
                "letter": letter,
                "mode": int(params.get(f"{letter}_mode", -1)),
                "frequency": float(params.get(f"{letter}_freq", 0.0)),
                "q": float(params.get(f"{letter}_q", 1.0)),
                "gain": float(params.get(f"{letter}_gain", 0.0)),
            }
            for letter in letters
        ]

    try:
        meta_raw = await client._request("/httpapi.asp?command=getRoomCorrection")
        meta = meta_raw.parsed if isinstance(meta_raw.parsed, dict) else {}
        result["rc_version"] = meta.get("RC_Version")
        result["measured"] = meta.get("Time")
    except Exception:
        result["rc_version"] = None
        result["measured"] = None
    return result


class RoomCorrBandModel(BaseModel):
    letter: str = Field(pattern="^[a-x]$")  # RoomFit blocks use 12+ bands (a-l seen)
    mode: int = Field(ge=-1, le=2)
    frequency: float = Field(ge=10, le=22000)
    q: float = Field(ge=0.01, le=24)
    gain: float = Field(ge=-15, le=15)


class RoomCorrUpdateBody(BaseModel):
    bands: list[RoomCorrBandModel]
    name: str | None = None
    eq_level: int | None = None


class RoomCorrEnableBody(BaseModel):
    enabled: bool


@router.post("/room-correction/enabled")
async def set_room_correction_enabled(ip: str, body: RoomCorrEnableBody) -> dict[str, Any]:
    """Toggle RoomFit via RoomCorrOn/RoomCorrOff.

    Verified on WiiM Pro (Linkplay.4.8.x): RoomCorrOn works; RoomCorrOff is
    accepted but the device may keep reporting On — the response reflects the
    re-read state so the UI shows the truth.
    """
    client = manager.client(ip)
    cmd = "RoomCorrOn" if body.enabled else "RoomCorrOff"
    try:
        resp = await client._request(f"/httpapi.asp?command={cmd}")
    except WiiMError as exc:
        raise _wrap(exc) from exc
    parsed = resp.parsed if isinstance(resp.parsed, dict) else {}
    if parsed.get("status") != "OK":
        raise HTTPException(status_code=502, detail=f"{cmd} rejected: {parsed}")
    return await room_correction(ip)


@router.put("/room-correction")
async def update_room_correction(ip: str, body: RoomCorrUpdateBody) -> dict[str, Any]:
    """Update the RoomFit correction filters via RoomCorrSet.

    The current block is read first and merged: fields not supplied keep
    their existing values, and band letters not supplied stay untouched.
    The device silently drops RoomCorrSet while the block is Off (verified
    on WiiM Pro), so RoomFit is enabled first when needed.
    """
    client = manager.client(ip)
    try:
        raw = await client._request("/httpapi.asp?command=RoomCorrGet")
    except WiiMError as exc:
        raise _wrap(exc) from exc
    current = raw.parsed if isinstance(raw.parsed, dict) else {}
    if current.get("status") != "OK" or "EQBand" not in current:
        raise HTTPException(status_code=502, detail=f"RoomCorrGet returned no block: {current}")

    if str(current.get("EQStat", "Off")).lower() != "on":
        try:
            await client._request("/httpapi.asp?command=RoomCorrOn")
        except WiiMError as exc:
            raise _wrap(exc) from exc

    params: dict[str, float] = {
        b["param_name"]: b["value"]
        for b in current["EQBand"]
        if isinstance(b, dict) and "param_name" in b
    }
    for band in body.bands:
        params[f"{band.letter}_mode"] = float(band.mode)
        params[f"{band.letter}_freq"] = float(band.frequency)
        params[f"{band.letter}_q"] = float(band.q)
        params[f"{band.letter}_gain"] = float(band.gain)

    payload = {
        "source_name": current.get("source_name", "default"),
        "Name": body.name if body.name is not None else current.get("Name"),
        "pluginURI": current.get("pluginURI"),
        "channelMode": current.get("channelMode"),
        "EQLevel": body.eq_level if body.eq_level is not None else current.get("EQLevel"),
        "EQBand": [{"param_name": k, "value": v} for k, v in params.items()],
    }
    endpoint = "/httpapi.asp?command=RoomCorrSet:" + quote(
        json.dumps(payload, separators=(",", ":"))
    )
    try:
        resp = await client._request(endpoint)
    except WiiMError as exc:
        raise _wrap(exc) from exc
    parsed = resp.parsed if isinstance(resp.parsed, dict) else {}
    if parsed.get("status") != "OK":
        raise HTTPException(status_code=502, detail=f"RoomCorrSet rejected: {parsed}")
    return await room_correction(ip)
