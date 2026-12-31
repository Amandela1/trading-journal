# Trading journal

A trading journal that knows your rules. It tells you when to stop for the day, checks every trade against your own limits, and shows what breaking them costs.

![Dashboard with result cards, a month calendar, a score chart and the latest trades](docs/dashboard.png)

*Every trade shown here is made up. You can load the same demo data yourself.*

## What makes it different

- **It answers "may I trade now?"** Set limits such as one win a day or $75 at risk, and the journal says *You're clear to trade* or *You had your win. Get off the charts.*
- **It prices your rule breaks.** Trades that kept every rule are compared with trades that broke one, rule by rule.
- **It measures trade management.** Add the best price a trade reached, and see how much profit you gave back, what you missed by leaving early, and what a fixed take profit would have made.
- **It replays your trades.** Watch any trade again candle by candle, with the future hidden. The journal finds your entry and exit on the chart, then shows what a different stop, target or break-even rule would have made.
- **It lets you practise.** Start on any past day, play the chart forward with the future hidden, and take trades with a stop, a target and a real position size. Your own rules apply there too, and none of it touches your real results.
- **It rewards staying out.** Clean days fill a string of beads towards your goal. A day without a trade counts.

| Today | The trade form, stopping a mistake |
|---|---|
| ![Today page after a winning trade, telling the trader to stop](docs/today.png) | ![Trade form warning that the risk is over the limit](docs/form.png) |

## Everything in it

- **Dashboard:** ten cards and nine panels to choose from. Drag them into your own order. Count results in dollars, percent, R or pips, or hide every amount with one button.
- **Import:** reads trade history from MetaTrader 4 and 5, TradingView, and most broker files in CSV, Excel or HTML. It shows what it read, spots trades you already logged, and never adds a trade twice.
- **Any market:** gold, currencies, indices, crypto or any name you type. The lot size follows the pair, and when the worth of a lot can't be known the journal asks instead of guessing.
- **Live chart:** TradingView's chart with OANDA prices, your moving averages and drawing tools, next to the answer to "may I trade now?" and your lot size.
- **Trade replay:** six candle sizes, four speeds, and it pauses by itself when you get in and out. It can fill in the best price, the times and whether your target was hit later, for one trade or for all of them.
- **Backtesting:** buy and sell now or at a price, pull the stop and target on the chart, skip to the London or New York open, moving averages, the high and low of the day and week before, and results for each run.
- **Full screen:** a button or the F key gives the live chart, a replay or a backtest the whole screen, with the trade panel beside it when you want it.
- **Accounts:** real money, demo, prop firm challenges with their targets and loss limits, and backtests that stay out of the real numbers.
- **Today:** the plan before trading, the trades you will take, a checklist, a lot-size calculator that never risks more than your limit, and a three-question review.
- **Daily journal and calendar:** every day's result, trades, plan and review, with a total for each week.
- **Trades:** search, filters, chart screenshots by upload or paste, mistakes, lessons.
- **Insights:** automatic findings, discipline score, results by mood, session, hour, setup and more.
- **Weekly review, playbook and notebook:** one focus for next week, how each setup really performs, and room for longer notes.
- **Sign-up** by invite code, open to anyone, or closed. Recovery codes instead of email.
- **Your data stays yours:** one ZIP holds every trade, screenshot, plan, review and note, and loads back in.

![Import page showing the trades found in a MetaTrader report](docs/import.png)

![Replay of a trade with its entry, stop and target drawn on the candles](docs/replay.png)

![Backtest with a practice trade being placed and the results so far](docs/backtest.png)

It works on a phone, in light or dark.

<p><img src="docs/phone-dashboard.png" width="230" alt="Dashboard on a phone"> <img src="docs/phone-today.png" width="230" alt="Today page on a phone"> <img src="docs/phone-journal.png" width="230" alt="Daily journal on a phone"></p>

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
| Pages | Plain JavaScript modules, D3 and TradingView Lightweight Charts. No framework and no build step |
| Tests | pytest against a real PostgreSQL, and Node's own test runner |
| Running it | Docker, with the live copy on Render and Neon |

### Decisions worth explaining

- **The rules engine has no page code in it.** [`web/js/rules.js`](web/js/rules.js), [`insights.js`](web/js/insights.js), [`calc.js`](web/js/calc.js), [`broker.js`](web/js/broker.js), [`replay.js`](web/js/replay.js), [`backtest.js`](web/js/backtest.js), [`tradingview.js`](web/js/tradingview.js) and [`markets.js`](web/js/markets.js) are pure functions, so the numbers are tested on their own. The form uses the same engine to warn before a trade is saved.
- **Order matters.** "Stop after a win" depends on which trade came first. Trades logged without a time are placed by their session.
- **Screenshots live in the database.** Free hosting wipes files saved next to the app on every restart. One database also means one backup.
- **Broker files are read in the browser.** Only the trades you tick are sent. Each one gets an id worked out from the broker's own number, so loading a file twice changes nothing.
- **A replay is found, not typed.** Logged times are often missing, or are the time of the exit. The journal follows every moment when price stood at the entry and keeps the path that fits the whole trade.
- **The stop wins a tie.** When one candle touches both the stop and the target, what-ifs and backtests count the stop, because the order can’t be known. When price jumps over an order, it fills at the first price after the jump.
- **Practice can’t leak into real results.** A practice trade carries the id of its backtest, and the server never lets it move to another account.
- **Candles are private.** Market data licences rarely allow sharing, so each person loads their own, from a file or with their own free data key.
- **The broker is right.** When a file has the real profit, it replaces the estimate and corrects the contract size.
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

Open http://localhost:8000 and create the owner's account with your `SETUP_CODE`. To fill it with demo data, open **Settings** and load [`demo/demo-trades.zip`](demo/demo-trades.zip). To try the replay, open **Replay**, then **Candles**, load [`demo/demo-candles.csv`](demo/demo-candles.csv) and watch the XAUUSD trade of 11 May 2026. The same candles work on the **Backtest** page.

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

- Trades come from a file or are typed in. There is no live broker connection or AI.
- The live chart moves about every five seconds, which is the pace TradingView gives charts shown on other sites. It runs in a frame, so neither side can read the other, and replays and backtests can't use its prices.
- A backtest holds one trade at a time, closes it whole, and has no going back.
- Without the broker's own number, profit and loss are estimates that leave out spread, commission and swap.
- Deposits and withdrawals are not tracked, so percent is measured against the starting balance.
- It needs an internet connection. Nothing is saved for offline use.
