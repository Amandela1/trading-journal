# Trading journal

A private web app for logging trades and seeing what actually makes money. It works out every result in **R** (profit or loss divided by the amount risked), so a small trade and a large one can be compared fairly.

![Dashboard with headline numbers, an equity curve and breakdowns](docs/dashboard.png)

*Every trade shown here is made up. You can load the same demo data yourself.*

## What it does

- **Answers the useful question.** Results are broken down by whether the plan was followed, how the trader felt, the session and the setup.
- **Checks numbers while you type.** The form shows risk, planned reward and result before saving, and refuses a stop on the wrong side of the entry.
- **Keeps the evidence.** Chart screenshots can be uploaded or pasted, and sit next to the lesson from that trade.
- **Helps before the trade.** A checklist and a position-size calculator that never rounds up past the risk limit.
- **Never holds your data hostage.** One click downloads every trade and screenshot as a ZIP, with a table that opens in Excel. Loading it back restores everything.
- **Works on a phone.** Same features, light or dark, and it can be added to the home screen.

| Charts and lessons | On a phone |
|---|---|
| ![Recent trades with their charts and lessons](docs/reviews.png) | <img src="docs/phone-dark.png" width="240" alt="Breakdowns on a phone in dark mode"> <img src="docs/phone-light.png" width="240" alt="Dashboard on a phone in light mode"> |

<details>
<summary>The trade form</summary>

![Trade form with live risk and result](docs/trade-form.png)

</details>

## How it is built

```mermaid
flowchart LR
  B["Browser<br>HTML, JavaScript, D3"] -->|"JSON over HTTPS"| A["FastAPI<br>login, trades, backups"]
  A --> P[("PostgreSQL<br>trades, screenshots, logins")]
```

| Part | Tools |
|---|---|
| Server | Python 3.13, FastAPI, SQLAlchemy 2, Pydantic, Alembic |
| Database | PostgreSQL |
| Pages | Plain JavaScript modules and D3. No framework and no build step |
| Tests | pytest against a real PostgreSQL, and Node's own test runner |
| Running it | Docker, with the live copy on Render and Neon |

### Decisions worth explaining

- **Screenshots live in the database.** Free hosting wipes files saved next to the app on every restart. A journal's pictures are small and few, so one database is simpler than adding file storage, and one backup covers everything.
- **Two devices can't overwrite each other.** Each trade has a version number. Saving an old version is refused with a clear message instead of silently losing the newer one.
- **Loading a backup is all or nothing.** One bad trade or damaged picture cancels the whole load, so a journal is never left half restored. Trades already there are skipped.
- **All dashboard maths is in one file.** [`web/js/calc.js`](web/js/calc.js) has no page code in it, so the numbers can be tested on their own.
- **Prices are stored as exact decimals**, not floating point.

### Security

- Passwords are hashed with Argon2id. Login tokens are stored only as hashes.
- Login cookies can't be read by scripts and are sent only over HTTPS.
- After ten wrong passwords or setup codes, further tries are blocked for 15 minutes.
- Requests from other websites are refused, and a strict content security policy blocks injected scripts.
- Uploads are identified by their contents, not their name, and have size limits.
- Every query is tied to the logged-in user, and tests prove one user can't reach another's trades or pictures.

## Try it

You need Docker.

```
cp .env.example .env      # then fill in both values
docker compose up --build
```

Open http://localhost:8000 and create the account with your `SETUP_CODE`. To fill it with demo data, open **Account and backup** and load [`demo/demo-trades.zip`](demo/demo-trades.zip).

To put it online, follow [docs/deploy.md](docs/deploy.md).

## Run the tests

```
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/journal_test .venv/bin/pytest
node --test tests/calc.test.mjs
```

The tests erase the database they use, so they only run on one whose name ends in `_test`.

## Where things are

```
app/          server: login, trades, backups, security
web/          pages, styles and scripts
migrations/   database tables, applied when the app starts
tests/        server and calculation tests
demo/         made-up trades, and the script that makes them
docs/         deployment guide and screenshots
```

## Limits

- One journal has one account. Trades are already tied to a user, so sign-up could be added.
- Profit and loss are estimates. They leave out spread, commission and swap.
- It needs an internet connection. Nothing is saved for offline use.
