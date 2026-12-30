from urllib.parse import urlsplit

from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import MAX_CANDLE_BYTES, MAX_IMAGE_BYTES, MAX_IMPORT_BYTES, MAX_JSON_BYTES, settings

CSP = "; ".join([
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self'",
    "connect-src 'self'", "frame-src https://www.tradingview-widget.com", "manifest-src 'self'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
])
SIZE_LIMITS = {"/api/screenshots": MAX_IMAGE_BYTES, "/api/backup": MAX_IMPORT_BYTES, "/api/candles": MAX_CANDLE_BYTES}


def _from_another_site(headers: Headers) -> bool:
    site = headers.get("sec-fetch-site")
    if site:
        return site not in ("same-origin", "none")
    origin = headers.get("origin")
    return bool(origin) and urlsplit(origin).netloc != headers.get("host")


class Guard:
    """Refuses requests sent by other websites, caps upload size, and adds security headers."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path, headers = scope["path"], Headers(scope=scope)
        limit = SIZE_LIMITS.get(path, MAX_JSON_BYTES)
        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413, "That file is too large.")
            return message

        async def secure_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                out["X-Content-Type-Options"] = "nosniff"
                out["X-Frame-Options"] = "DENY"
                out["X-Robots-Tag"] = "noindex, nofollow"
                out["Referrer-Policy"] = "same-origin"
                out["Content-Security-Policy"] = CSP
                out.setdefault("Cache-Control", "no-store" if path.startswith("/api/") else "no-cache")
                if settings.production:
                    out["Strict-Transport-Security"] = "max-age=31536000"
            await send(message)

        if scope["method"] not in ("GET", "HEAD", "OPTIONS") and _from_another_site(headers):
            await JSONResponse({"detail": "Open the journal at its own address and try again."}, 403)(scope, receive, secure_send)
            return
        length = headers.get("content-length", "")
        if length.isdigit() and int(length) > limit:
            await JSONResponse({"detail": "That file is too large."}, 413)(scope, receive, secure_send)
            return
        await self.app(scope, limited_receive, secure_send)
