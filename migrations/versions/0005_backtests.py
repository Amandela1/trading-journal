"""Backtests: practice runs over old candles"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('trades', sa.Column('backtest', sa.String(length=36), server_default='', nullable=False))
    op.create_table('backtests',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('name', sa.String(length=60), nullable=False),
    sa.Column('pair', sa.String(length=20), nullable=False),
    sa.Column('started', sa.Integer(), nullable=False),
    sa.Column('at', sa.Integer(), nullable=False),
    sa.Column('balance', sa.Numeric(precision=18, scale=6), nullable=False),
    sa.Column('risk', sa.Numeric(precision=18, scale=6), nullable=False),
    sa.Column('size', sa.Numeric(precision=18, scale=6), nullable=False),
    sa.Column('spread', sa.Numeric(precision=18, scale=6), nullable=True),
    sa.Column('state', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_backtests_user_id', 'backtests', ['user_id'])


def downgrade() -> None:
    op.drop_table('backtests')
    # Without this column a practice trade would look like a real one.
    op.execute("DELETE FROM trades WHERE backtest <> ''")
    op.drop_column('trades', 'backtest')
