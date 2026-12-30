from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from .config import settings

engine = create_engine(
    settings.database_url,
    pool_size=5,
    max_overflow=5,
    # Hosted databases go to sleep and drop idle connections. Check before each use.
    pool_pre_ping=True,
    pool_recycle=240,
    # Prepared statements break behind the connection poolers that hosted databases use.
    connect_args={"prepare_threshold": None, "connect_timeout": 20},
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    with SessionLocal() as db:
        yield db
