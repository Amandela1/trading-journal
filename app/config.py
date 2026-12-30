"""Settings, read once from environment variables."""
import os
from dataclasses import dataclass


def _database_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        raise RuntimeError("DATABASE_URL is not set. See docs/deploy.md.")
    # Hosting services give postgres:// or postgresql://. SQLAlchemy needs the driver named too.
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


def _setup_code() -> str:
    code = os.environ.get("SETUP_CODE", "").strip()
    if len(code) < 16:
        raise RuntimeError("SETUP_CODE must be set and at least 16 characters long. See docs/deploy.md.")
    return code


@dataclass(frozen=True)
class Settings:
    database_url: str
    setup_code: str
    production: bool
    timezone: str


settings = Settings(
    database_url=_database_url(),
    setup_code=_setup_code(),
    # Anything but an explicit "development" gets the strict cookie and HTTPS settings.
    production=os.environ.get("APP_ENV", "production").lower() != "development",
    timezone=os.environ.get("APP_TIMEZONE", "Africa/Addis_Ababa"),
)

SESSION_DAYS = 30
MAX_JSON_BYTES = 256 * 1024
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMPORT_BYTES = 100 * 1024 * 1024
MAX_IMAGES_PER_TRADE = 12
MAX_CANDLE_BYTES = 6 * 1024 * 1024  # in one upload
MAX_CANDLE_DAYS = 1200  # for each user, about 15 MB
MAX_STORAGE_BYTES = int(os.environ.get("MAX_STORAGE_MB", "60")) * 1024 * 1024  # screenshots, for each user
MAX_USERS = int(os.environ.get("MAX_USERS", "200"))
MAX_SIGNUPS_PER_HOUR = 20
