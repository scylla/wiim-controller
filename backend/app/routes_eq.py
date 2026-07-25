"""Preset EQ routes (official WiiM HTTP API: EQGetList/EQLoad/EQOn/EQOff)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from pywiim import WiiMError

from .devices import manager

router = APIRouter(prefix="/api/devices/{ip}/eq", tags=["eq"])


class PresetBody(BaseModel):
    preset: str


class EnabledBody(BaseModel):
    enabled: bool


@router.get("")
async def get_eq(ip: str) -> dict[str, Any]:
    client = manager.client(ip)
    try:
        presets = await client.get_eq_presets()
        enabled = await client.get_eq_status()
        current = await client.get_eq()
    except WiiMError as exc:
        raise HTTPException(status_code=502, detail=f"EQ query failed: {exc}") from exc
    name = current.get("Name") if isinstance(current, dict) else None
    return {"presets": presets, "enabled": enabled, "current": name or None, "raw": current}


@router.post("/preset")
async def set_preset(ip: str, body: PresetBody) -> dict[str, str]:
    client = manager.client(ip)
    presets = await client.get_eq_presets()
    await client.set_eq_preset(body.preset, available_presets=presets)
    return {"ok": body.preset}


@router.post("/enabled")
async def set_enabled(ip: str, body: EnabledBody) -> dict[str, str]:
    await manager.client(ip).set_eq_enabled(body.enabled)
    return {"ok": str(body.enabled)}
