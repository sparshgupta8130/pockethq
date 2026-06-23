"""Runtime configuration — a dependency-light, env-driven settings object.

Reads a `.env` file at repo root (if present) then the process environment. Every value has a
safe default so PocketHQ boots with an empty config in OFFLINE mode (no API keys needed).
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (no dependency). `KEY=value`, `#` comments, ignores blank lines.
    Does not override values already present in the real environment."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key, val = key.strip(), val.strip().strip('"').strip("'")
        os.environ.setdefault(key, val)


_load_dotenv(ROOT / ".env")


def _b(key: str, default: bool) -> bool:
    return os.environ.get(key, "1" if default else "0").lower() in ("1", "true", "yes", "on")


def _f(key: str, default: float) -> float:
    try:
        return float(os.environ.get(key, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    # identity
    assistant_name: str = os.environ.get("HQ_ASSISTANT_NAME", "Jarvis")

    # web
    web_host: str = os.environ.get("HQ_WEB_HOST", "127.0.0.1")
    web_port: int = int(os.environ.get("HQ_WEB_PORT", "8000"))
    web_token: str = os.environ.get("HQ_WEB_TOKEN", "")
    web_user_id: int = 1  # single-commander system; one logical user

    # engine: "auto" (real providers if available, else offline) | "offline"
    engine: str = os.environ.get("HQ_ENGINE", "auto")

    # providers
    anthropic_api_key: str = os.environ.get("ANTHROPIC_API_KEY", "")
    google_api_key: str = os.environ.get("GOOGLE_API_KEY", "")
    gemini_model: str = os.environ.get("HQ_GEMINI_MODEL", "gemini-3.1-pro")

    # budget pools
    op_ceiling_usd: float = _f("HQ_OP_CEILING_USD", 2.00)
    day_ceiling_usd: float = _f("HQ_DAY_CEILING_USD", 20.00)         # P1 / Claude
    google_day_ceiling_usd: float = _f("HQ_GOOGLE_DAY_CEILING_USD", 10.00)  # P2 / Gemini

    # push
    ntfy_server: str = os.environ.get("HQ_NTFY_SERVER", "https://ntfy.sh")
    ntfy_topic: str = os.environ.get("HQ_NTFY_TOPIC", "")
    fcm_credentials: str = os.environ.get("HQ_FCM_CREDENTIALS", "")

    # builder
    builder_root: str = os.environ.get("HQ_BUILDER_ROOT", "~/pockethq-builder")

    # storage
    db_path: str = os.environ.get("HQ_DB_PATH", str(ROOT / "data" / "pockethq.db"))

    @property
    def auth_mode(self) -> str:
        """'api-key' bills pay-as-you-go; 'subscription' uses your logged-in Claude CLI session."""
        return "api-key" if self.anthropic_api_key else "subscription"

    def guard_auth_mode(self) -> None:
        if self.anthropic_api_key and os.environ.get("HQ_ALLOW_API_KEY") != "1":
            print(
                "⚠️  ANTHROPIC_API_KEY is set: Claude calls will bill pay-as-you-go (NOT your "
                "subscription). Unset it to use the subscription pool, or set HQ_ALLOW_API_KEY=1 "
                "to silence this."
            )


settings = Settings()
