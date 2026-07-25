"""Device discovery and per-device WiiMClient registry.

Known devices persist to devices.json so restarts don't lose them.
Validation of SSDP hits runs concurrently with a hard per-device timeout:
pywiim's own validation can spend >60s probing a non-LinkPlay responder
(TV, router, ...) which made discovery appear to hang.
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

import httpx
from pywiim import WiiMClient
from pywiim.discovery import discover_via_ssdp

from .config import settings

_LOGGER = logging.getLogger(__name__)

STATE_FILE = Path(__file__).resolve().parents[1] / "devices.json"

SSDP_TIMEOUT = 5
PROBE_TIMEOUT = 3.0


async def probe_wiim(ip: str) -> dict[str, Any] | None:
    """Fast, definitive LinkPlay check: getStatusEx on the two real API ports.

    pywiim's validate_device probes the SSDP-advertised UPnP port first and can
    take 20-60s per device; this resolves a live WiiM in under a second.
    """
    async with httpx.AsyncClient(verify=False, timeout=PROBE_TIMEOUT) as http:
        for protocol, port in (("https", 443), ("http", 80)):
            try:
                r = await http.get(
                    f"{protocol}://{ip}:{port}/httpapi.asp?command=getStatusEx"
                )
                data = r.json()
            except Exception:
                continue
            if isinstance(data, dict) and ("uuid" in data or "DeviceName" in data):
                return {
                    "ip": ip,
                    "name": data.get("DeviceName"),
                    "model": data.get("project"),
                    "firmware": data.get("firmware"),
                    "mac": data.get("MAC"),
                    "uuid": data.get("uuid"),
                    "port": port,
                    "protocol": protocol,
                    "vendor": "wiim",
                    "discovery_method": "probe",
                    "validated": True,
                }
    return None


class DeviceManager:
    """Tracks known WiiM devices and lazily creates one WiiMClient per IP."""

    def __init__(self) -> None:
        self._devices: dict[str, dict[str, Any]] = {}
        self._clients: dict[str, WiiMClient] = {}
        self._load()

    # -- persistence -----------------------------------------------------

    def _load(self) -> None:
        try:
            if STATE_FILE.is_file():
                self._devices = json.loads(STATE_FILE.read_text())
                _LOGGER.info("Loaded %d saved device(s)", len(self._devices))
        except Exception:
            _LOGGER.exception("Could not load %s", STATE_FILE)

    def _save(self) -> None:
        try:
            STATE_FILE.write_text(json.dumps(self._devices, indent=2))
        except Exception:
            _LOGGER.exception("Could not save %s", STATE_FILE)

    # -- discovery -------------------------------------------------------

    async def discover(self) -> list[dict[str, Any]]:
        candidate_ips: set[str] = set()
        try:
            candidate_ips = {d.ip for d in await discover_via_ssdp(timeout=SSDP_TIMEOUT)}
        except Exception:
            _LOGGER.exception("SSDP discovery failed")
        candidate_ips.update(settings.device_ips)

        results = await asyncio.gather(*(probe_wiim(ip) for ip in candidate_ips))
        for entry in results:
            if entry is not None:
                _LOGGER.info("Found WiiM device %s at %s", entry.get("name"), entry["ip"])
                self._devices[entry["ip"]] = entry

        self._save()
        return self.list()

    async def add_manual(self, ip: str) -> dict[str, Any] | None:
        entry = await probe_wiim(ip)
        if entry is None:
            return None
        entry["discovery_method"] = "manual"
        self._devices[ip] = entry
        self._save()
        return entry

    def list(self) -> list[dict[str, Any]]:
        return sorted(self._devices.values(), key=lambda d: d.get("name") or d["ip"])

    def client(self, ip: str) -> WiiMClient:
        if ip not in self._clients:
            # Reuse protocol/port from discovery so the first request doesn't
            # stumble through protocol autodetection (which can fail outright).
            entry = self._devices.get(ip, {})
            self._clients[ip] = WiiMClient(
                ip,
                port=entry.get("port"),
                protocol=entry.get("protocol"),
                timeout=4.0,
            )
        return self._clients[ip]

    async def close(self) -> None:
        for client in self._clients.values():
            try:
                await client.close()
            except Exception:
                pass
        self._clients.clear()


manager = DeviceManager()
