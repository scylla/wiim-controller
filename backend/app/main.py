"""WiiM Controller backend — FastAPI app.

Two feature areas: input/output switching and EQ (preset EQ + per-source
Left/Right parametric EQ with REW import).
"""

from __future__ import annotations

import asyncio
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import routes_eq, routes_io, routes_peq
from .devices import manager

logging.basicConfig(level=logging.INFO)

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Discover in the background at startup if we know no devices yet
    task: asyncio.Task[Any] | None = None
    if not manager.list():
        task = asyncio.create_task(manager.discover())
    yield
    if task and not task.done():
        task.cancel()
    await manager.close()


app = FastAPI(title="WiiM Controller", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # LAN-only app
    allow_methods=["*"],
    allow_headers=["*"],
)

_DEVICE_ROUTE_RE = re.compile(r"^/api/devices/[^/]+/")


@app.middleware("http")
async def device_route_watchdog(request: Request, call_next: Any) -> Any:
    """Cap per-device requests so an unreachable device fails fast.

    pywiim retries across protocols/ports and can take >60s to give up.
    """
    if not _DEVICE_ROUTE_RE.match(request.url.path):
        return await call_next(request)
    try:
        async with asyncio.timeout(12):
            return await call_next(request)
    except TimeoutError:
        return JSONResponse(
            status_code=504,
            content={"detail": f"Device did not respond: {request.url.path.split('/')[3]}"},
        )


devices_router = APIRouter(prefix="/api/devices", tags=["devices"])


class ManualDeviceBody(BaseModel):
    ip: str


@devices_router.get("")
async def list_devices() -> list[dict[str, Any]]:
    return manager.list()


@devices_router.post("/discover")
async def discover() -> list[dict[str, Any]]:
    return await manager.discover()


@devices_router.post("/manual")
async def add_manual(body: ManualDeviceBody) -> dict[str, Any]:
    entry = await manager.add_manual(body.ip)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"No WiiM device at {body.ip}")
    return entry


app.include_router(devices_router)
app.include_router(routes_eq.router)
app.include_router(routes_peq.router)
app.include_router(routes_io.router)


if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
