"""Trading accounts, real broker results and a notebook"""
from alembic import op
import sqlalchemy as sa

revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('trades', sa.Column('account', sa.String(length=20), server_default='main', nullable=False))
    op.add_column('trades', sa.Column('money', sa.Numeric(precision=18, scale=6), nullable=True))
    op.create_table('notebook',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('user_id', sa.Uuid(), nullable=False),
    sa.Column('title', sa.String(length=120), nullable=False),
    sa.Column('body', sa.Text(), nullable=False),
    sa.Column('pinned', sa.Boolean(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_notebook_user_id'), 'notebook', ['user_id'])


def downgrade() -> None:
    op.drop_table('notebook')
    op.drop_column('trades', 'money')
    op.drop_column('trades', 'account')
