"""Accounts, rules, plans and reviews"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('site',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('signup', sa.String(length=10), nullable=False),
    sa.Column('invite_code', sa.String(length=40), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('days',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('bias', sa.String(length=10), nullable=False),
    sa.Column('levels', sa.Text(), nullable=False),
    sa.Column('news', sa.Text(), nullable=False),
    sa.Column('scenarios', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('perfect', sa.Text(), nullable=False),
    sa.Column('actual', sa.Text(), nullable=False),
    sa.Column('gap', sa.Text(), nullable=False),
    sa.Column('stayed_out', sa.Boolean(), nullable=False),
    sa.Column('planned_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'date', name='uq_days_user_date')
    )
    op.create_table('weeks',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('monday', sa.Date(), nullable=False),
    sa.Column('worked', sa.Text(), nullable=False),
    sa.Column('change', sa.Text(), nullable=False),
    sa.Column('focus', sa.String(length=300), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'monday', name='uq_weeks_user_monday')
    )
    op.add_column('trades', sa.Column('setup', sa.String(length=60), server_default='', nullable=False))
    op.add_column('trades', sa.Column('scenario', sa.String(length=120), server_default='', nullable=False))
    op.add_column('trades', sa.Column('tags', postgresql.ARRAY(sa.String(length=60)), server_default='{}', nullable=False))
    op.add_column('trades', sa.Column('best', sa.Numeric(precision=18, scale=6), nullable=True))
    op.add_column('trades', sa.Column('stop_move', sa.String(length=20), server_default='', nullable=False))
    op.add_column('trades', sa.Column('hit_later', sa.String(length=3), server_default='', nullable=False))
    op.add_column('users', sa.Column('name', sa.String(length=60), server_default='', nullable=False))
    op.add_column('users', sa.Column('role', sa.String(length=10), server_default='member', nullable=False))
    op.add_column('users', sa.Column('recovery_hash', sa.String(length=64), nullable=True))
    op.add_column('users', sa.Column('settings', postgresql.JSONB(astext_type=sa.Text()), server_default='{}', nullable=False))
    # Until now there was only one account, and it belongs to the owner.
    op.execute("UPDATE users SET role = 'owner'")


def downgrade() -> None:
    op.drop_column('users', 'settings')
    op.drop_column('users', 'recovery_hash')
    op.drop_column('users', 'role')
    op.drop_column('users', 'name')
    op.drop_column('trades', 'hit_later')
    op.drop_column('trades', 'stop_move')
    op.drop_column('trades', 'best')
    op.drop_column('trades', 'tags')
    op.drop_column('trades', 'scenario')
    op.drop_column('trades', 'setup')
    op.drop_table('weeks')
    op.drop_table('days')
    op.drop_table('site')
