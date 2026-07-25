"""App configuration loaded from environment / .env file (all optional)."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")


class Settings:
    host: str = os.getenv("WIIMCTL_HOST", "0.0.0.0")
    port: int = int(os.getenv("WIIMCTL_PORT", "8321"))

    # Optional: skip discovery and pin device IPs (comma-separated).
    device_ips: list[str] = [
        ip.strip() for ip in os.getenv("WIIM_DEVICE_IPS", "").split(",") if ip.strip()
    ]


settings = Settings()
