# Put it online

These steps use Render to run the app and Neon for the database. Both have free plans.

1. **Code.** Fork this repository, or push a copy to your own GitHub.
2. **Database.** Create a project at neon.com. Press **Connect** and copy the connection string that starts with `postgresql://`. Treat it like a password.
3. **App.** At render.com choose **New > Web Service** and pick the repository. Render finds the Dockerfile by itself.
   - Choose the same region as the database.
   - Choose the **Free** plan. A paid one is selected at first.
   - Under **Advanced**, set the health check path to `/healthz`.
4. **Settings.** Add these environment variables, then deploy:
   - `DATABASE_URL`: the connection string from Neon.
   - `SETUP_CODE`: press **Generate**.
5. **Account.** Open the app's address straight away. Enter the setup code, an email and a new password.

**New > Blueprint** does steps 3 and 4 from `render.yaml`, if your Render workspace allows Blueprints.

## What the free plans mean

- The app sleeps after 15 minutes without visits. The next visit takes about a minute to open.
- Neon holds 1 GB for free and can only rewind the database about 6 hours. Download a backup often.

## Good to know

- **Forgotten password:** use your recovery code on the login page. The owner can also use the setup code. Both log out every device.
- **Who can sign up:** on the Settings page, the owner chooses between an invite code, anyone, or nobody. It starts with an invite code.
- **Keep the setup code and connection string private.** Either one gives full access to the journal.
- **Candles for replay and backtests** come from each person’s own file or own free Twelve Data key. They take about 12 KB a day and are not part of the backup.
- **Never commit a real backup.** `.gitignore` leaves out ZIP and CSV files, apart from the demo.

## Settings

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `SETUP_CODE` | Yes | 16 characters or more. Creates the account and resets the password |
| `MAX_USERS` | No | Most accounts the site accepts. Default 200 |
| `MAX_STORAGE_MB` | No | Screenshot space for each account. Default 60 |
| `APP_TIMEZONE` | No | Time zone for new accounts. Default `Africa/Addis_Ababa` |
| `APP_ENV` | No | `development` allows login without HTTPS. Never set it online |

After changing `app/models.py`, run `alembic revision --autogenerate -m "what changed"`. The app applies it when it starts.
