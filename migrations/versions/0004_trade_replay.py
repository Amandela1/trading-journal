"""Candles, a data key and closing times for trade replay"""
from alembic import op
import sqlalchemy as sa

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('feed_key', sa.String(length=100), nullable=True))
    op.add_column('trades', sa.Column('ended', sa.String(length=16), server_default='', nullable=False))
    op.create_table('candle_days',
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('pair', sa.String(length=20), nullable=False),
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('step', sa.Integer(), nullable=False),
    sa.Column('digits', sa.Integer(), nullable=False),
    sa.Column('data', sa.LargeBinary(), nullable=False),
    sa.Column('hours', sa.LargeBinary(), nullable=False),
    sa.Column('source', sa.String(length=20), nullable=False),
    sa.Column('complete', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id', 'pair', 'day')
    )


def downgrade() -> None:
    op.drop_table('candle_days')
    op.drop_column('trades', 'ended')
    op.drop_column('users', 'feed_key')
