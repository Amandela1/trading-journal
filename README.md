# Trading journal

A trading journal that knows your rules. It tells you when to stop for the day, checks every trade against your own limits, and shows what breaking them costs.

![Insights page with results, automatic findings and an equity curve](docs/insights.png)

*Every trade shown here is made up. You can load the same demo data yourself.*

## What makes it different

- **It answers "may I trade now?"** Set limits such as one win a day or $75 at risk, and the Today page says *You're clear to trade* or *You had your win. Get off the charts.*
- **It prices your rule breaks.** Trades that kept every rule are compared with trades that broke one, rule by rule.
- **It measures trade management.** Add the best price a trade reached, and see how much profit you gave back, what you missed by leaving early, and what a fixed take profit would have made.
- **It rewards staying out.** Clean days fill a string of beads towards your goal. A day without a trade counts.
- **It works in R** (profit or loss divided by the amount risked), so a small trade and a large one can be compared fairly.

| Today | The trade form, stopping a mistake |
|---|---|
| ![Today page after a winning trade, telling the trader to stop](docs/today.png) | ![Trade form warning that the risk is over the limit](docs/form.png) |

## Everything in it

- **Today:** the plan before trading, the trades you will take, a checklist, a lot-size calculator that never risks more than your limit, and a three-question review.
- **Calendar:** every day's result, with planned, reviewed and rule-breaking days marked.
- **Trades:** search, filters, chart screenshots by upload or paste, mistakes, lessons.
- **Insights:** automatic findings, discipline score, results by mood, session, setup, weekday and more.
- **Weekly review:** the week summed up for you, and one focus carried into the next.
- **Playbook:** your setups, their checklists and how each one really performs.
- **Accounts:** sign-up by invite code, open to anyone, or closed. Recovery codes instead of email.
- **Your data stays yours:** one ZIP holds every trade, screenshot, plan and review, and loads back in.

It works on a phone, in light or dark.

<p><img src="docs/phone-today.png" width="230" alt="Today page on a phone"> <img src="docs/phone-calendar.png" width="230" alt="Calendar on a phone"> <img src="docs/phone-insights.png" width="230" alt="Insights on a phone"></p>

## How it is built

```mermaid
flowchart LR
  B["Browser<br>JavaScript modules, D3"] -->|"JSON over HTTPS"| A["FastAPI<br>accounts, journal, backups"]
  A --> P[("PostgreSQL<br>trades, screenshots, plans, logins")]
```

| Part | Tools |
|---|---|
| Server | Python 3.13, FastAPI, SQLAlchemy 2, Pydantic, Alembic |
| Database | PostgreSQL |
| Pages | Plain JavaScript modules and D3. No framework and no build step |
| Tests | pytest against a real PostgreSQL, and Node's own test runner |
| Running it | Docker, with the live copy on Render and Neon |

### Decisions worth explaining

- **The rules engine has no page code in it.** [`web/js/rules.js`](web/js/rules.js), [`insights.js`](web/js/insights.js) and [`calc.js`](web/js/calc.js) are pure functions, so the numbers are tested on their own. The form uses the same engine to warn before a trade is saved.
- **Order matters.** "Stop after a win" depends on which trade came first. Trades logged without a time are placed by their session.
- **Screenshots live in the database.** Free hosting wipes files saved next to the app on every restart. One database also means one backup.
- **Two devices can't overwrite each other.** Trades, plans and reviews carry a version number, and saving an old version is refused.
- **Loading a backup is all or nothing.** One damaged trade cancels the whole load.
- **No email service.** A one-time recovery code replaces "we sent you a link", so there is nothing extra to run or pay for.

### Security

- Passwords are hashed with Argon2id. Login tokens and recovery codes are stored only as hashes.
- Login cookies can't be read by scripts and are sent only over HTTPS.
- Repeated wrong passwords, recovery codes and invite codes are blocked for a while.
- Requests from other websites are refused, and a strict content security policy blocks injected scripts.
- Uploads are identified by their contents, not their name, and every account has a storage limit.
- Every query is tied to the logged-in user, and tests prove one user can't reach another's data.

## Try it

You need Docker.

```
cp .env.example .env      # then fill in both values
docker compose up --build
```

Open http://localhost:8000 and create the owner's account with your `SETUP_CODE`. To fill it with demo data, open **Settings** and load [`demo/demo-trades.zip`](demo/demo-trades.zip).

To put it online, follow [docs/deploy.md](docs/deploy.md).

## Run the tests

```
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/journal_test .venv/bin/pytest
node --test "tests/*.test.mjs"
```

The tests erase the database they use, so they only run on one whose name ends in `_test`.

## Limits

- Trades are typed in by hand. There is no broker connection yet.
- Profit and loss are estimates. They leave out spread, commission and swap.
- It needs an internet connection. Nothing is saved for offline use.
