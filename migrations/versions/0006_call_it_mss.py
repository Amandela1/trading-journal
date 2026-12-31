"""Call a change of character MSS, the name used on the trade form"""
from alembic import op

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def rename(old: str, new: str) -> None:
    op.execute(f"UPDATE trades SET confluence = array_replace(confluence, '{old}', '{new}') WHERE '{old}' = ANY(confluence)")


def upgrade() -> None:
    rename('Change of Character', 'MSS')


def downgrade() -> None:
    rename('MSS', 'Change of Character')
