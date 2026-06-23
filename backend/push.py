"""Phone push — two channels, both optional and graceful no-ops when unconfigured.

  • ntfy   — system alerts (budget breach, morning cost digest, auth health). One HTTP POST.
  • FCM    — native-app push on turn completion / escalations (wakes the Android app). HTTP v1.

Neither requires a paid service. With nothing configured, every function returns quietly so the
rest of the system runs unchanged.
"""
from __future__ import annotations

import json
import logging
import urllib.request

from .config import settings

log = logging.getLogger("pockethq.push")


def ntfy_push(message: str, title: str | None = None) -> bool:
    """Fire a system alert to your ntfy topic. No-op (returns False) if no topic is set."""
    if not settings.ntfy_topic:
        return False
    url = f"{settings.ntfy_server.rstrip('/')}/{settings.ntfy_topic}"
    headers = {"Title": title} if title else {}
    try:
        req = urllib.request.Request(url, data=message.encode(), headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status < 300
    except Exception as e:  # noqa: BLE001
        log.warning("ntfy push failed: %s", e)
        return False


# `notify` is the name the budget sentinel + server import for system alerts.
def notify(message: str, title: str | None = None) -> None:
    ntfy_push(message, title)


# ── FCM (native app) ──────────────────────────────────────────────────────────
_fcm_creds = None


def _access_token_and_project():
    """Load the service account and mint a short-lived FCM access token. Returns (None, None)
    when HQ_FCM_CREDENTIALS is unset or google-auth isn't installed (graceful no-op)."""
    if not settings.fcm_credentials:
        return None, None
    try:
        from google.auth.transport.requests import Request
        from google.oauth2 import service_account
    except ImportError:
        log.warning("FCM configured but google-auth not installed; skipping FCM push.")
        return None, None
    global _fcm_creds
    if _fcm_creds is None:
        _fcm_creds = service_account.Credentials.from_service_account_file(
            settings.fcm_credentials,
            scopes=["https://www.googleapis.com/auth/firebase.messaging"])
    _fcm_creds.refresh(Request())
    project_id = getattr(_fcm_creds, "project_id", None) or json.loads(
        open(settings.fcm_credentials).read()).get("project_id")
    return _fcm_creds.token, project_id


def push_fcm(ledger, title: str, body: str, data: dict | None = None) -> int:
    """Send a data+notification push to every registered device. Returns count delivered
    (0 when FCM is unconfigured). Prunes tokens the server reports as unregistered."""
    token, project = _access_token_and_project()
    if not token or not project:
        return 0
    sent = 0
    url = f"https://fcm.googleapis.com/v1/projects/{project}/messages:send"
    for device in ledger.list_push_tokens():
        payload = {"message": {
            "token": device,
            "notification": {"title": title, "body": body},
            "data": {k: str(v) for k, v in (data or {}).items()},
            "android": {"priority": "high"},
        }}
        try:
            req = urllib.request.Request(
                url, data=json.dumps(payload).encode(),
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                method="POST")
            with urllib.request.urlopen(req, timeout=10) as r:
                if r.status < 300:
                    sent += 1
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):  # UNREGISTERED / invalid → prune
                ledger.drop_push_token(device)
        except Exception as e:  # noqa: BLE001
            log.warning("FCM push failed: %s", e)
    return sent
