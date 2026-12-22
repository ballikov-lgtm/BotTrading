# Trading Setup — Project Hub (Strategy Index)

This file is a **searchable index of every strategy in this codebase**. Its job is to point Claude at the right deep-context memory file — NOT to contain strategy details itself.

**How a new session uses this file:**
1. User asks about a strategy by name, type, condition, or status
2. Look up matches in the [Strategy Index](#strategy-index) and the [Find by attribute](#find-by-attribute) lookup
3. Open the matching memory file from the "Deep context" column
4. **Read the deep context before answering** — don't infer from filenames or memory

---

## Strategy Index

| Strategy | Style | Timeframe | Assets | Best in market | Exchange | Status | Bot file | Deep context |
|----------|-------|-----------|--------|----------------|----------|--------|----------|---------------|
| **SID** | SWING | Daily | US stocks & ETFs | Mean-reversion (RSI extremes) | Alpaca | **LIVE PAPER** (v2.6.1 deployed; **v2.6.2** in review) | `SID/bot-sid.js` | [`SID/CLAUDE.md`](SID/CLAUDE.md) |
| **Ironclad** | SWING | Daily + 15m | Crypto + stocks + commodities | Trending | BitGet (3× futures) | **PAUSED** (being replaced by C.A.T.S.) | `bot-ironclad.js` | [`IRONCLAD-MEMORY.md`](IRONCLAD-MEMORY.md) |
| **VWAP Scalper** | SCALP | 4h | Crypto | Ranging / choppy | BitGet | **LIVE PAPER** | `bot.js` | [`VWAP-MEMORY.md`](VWAP-MEMORY.md) |
| **C.A.T.S.** | SCALP / short swing | 1H | Crypto | TBD (S&D levels-based design in progress) | BitGet | **ALPHA** (Pine visualiser built; bot TBD) | `bot-cats.js` (TBD) | [`CATS-MEMORY.md`](CATS-MEMORY.md) |
| **Maven** | Trend-pullback (long-only) | 4h + daily MTF | Crypto (BTC-outperforming alts) | Trending (sits out chop) | BitGet (public data; no keys) | **LIVE PAPER** | `maven/bot-maven.py` | [`maven/MAVEN.md`](maven/MAVEN.md) |

**Status legend:**
- **ALPHA** — in-development, not deployed
- **LIVE PAPER** — deployed and running with paper-money / simulated execution
- **LIVE** — running with real money
- **ARCHIVED** — retired, kept for reference only

**Outside this repo (mentioned by user, not modifiable from this session):**
- A separate crypto strategy that lives outside this codebase. If the user mentions it, **ask where it lives** — don't guess.

---

## Specialist agents (delegate to these)

The repo ships with four Claude Code subagents at [`.claude/agents/`](.claude/agents/). The main session (the orchestrator) should **delegate domain work to these** rather than handling everything itself — each agent runs in isolated context and won't pollute the main conversation.

| Agent | Use for | Mode |
|---|---|---|
| `sid-specialist` | All SID work — RSI mean-reversion on US stocks/ETFs via Alpaca | Read + write |
| `ironclad-specialist` | All Ironclad work — multi-timeframe trend bot on BitGet futures (PAUSED) | Read + write |
| `vwap-specialist` | All VWAP work — 4h crypto scalp on BitGet, ranging-market only | Read + write |
| `strategy-validator` | Cross-strategy audits, segregation checks, correctness drift | **Read-only** |

**Delegation rule:** When user asks about a strategy by name, route to that strategy's specialist. When they ask for an audit / "is this still correct" / cross-strategy check → `strategy-validator`. Each specialist reads its own domain memory file before acting and refuses to touch other strategies' files.

The roster + how-they-work is documented in [`.claude/agents/README.md`](.claude/agents/README.md). Run `/agents` in any Claude Code session to see them registered.

**Deferred to later phases:** `research-agent`, `design-agent`, `sipps-specialist`, `life-admin` — see `~/.claude/plans/hi-there-so-i-m-linked-pancake.md`.

---

## Find by attribute

When the user references a *type* of strategy rather than naming one, use this lookup to find the right memory file(s) to consult.

| User says... | Matching strategies | Why |
|---|---|---|
| "a swing strategy" / "swing rules" | SID, Ironclad | Both hold positions days-weeks |
| "a scalp" / "intraday" / "scalping logic" | VWAP Scalper, C.A.T.S. | VWAP=4h holds, C.A.T.S.=1H entries |
| "how we handle pullbacks" | SID, Ironclad | SID = daily RSI<30 pullback; Ironclad = 15m pullback within daily trend |
| "a crypto strategy" | VWAP, Ironclad, C.A.T.S., Maven | All trade BitGet |
| "a stocks strategy" / "US equities" | SID, Ironclad (stocks mode) | |
| "a ranging-market strategy" | VWAP | Explicitly skips trending |
| "a trending-market strategy" | Ironclad, Maven | Ironclad = daily trend; Maven = 4h long-only trend-pullback (needs confirmed uptrend) |
| "daily timeframe rules" | SID, Ironclad | |
| "intraday rules" | VWAP, Ironclad (15m entry side), C.A.T.S. (1H) | |
| "1H rules" / "hourly entries" | C.A.T.S. | Only one on 1H primary |
| "live status" / "running now" | SID + VWAP + Maven (LIVE PAPER), Ironclad PAUSED, C.A.T.S. ALPHA | |
| "backtest vault" / "tested variants" | SID — see `SID/strategy-test-vault/` | Others use ad-hoc records |
| "oversold entry" / "RSI extreme" | SID (RSI<30 daily) | Mean-reversion play |
| "trend break entry" | Ironclad (15m break of swing low/high) | Trend-following |
| "VWAP" / "RSI(3)" / "EMA(8)" | VWAP Scalper | Indicator stack lives there |
| "TP1 / TP2 / dynamic exits" | SID v2.1, C.A.T.S. (dynamic short TP planned) | See SID/CLAUDE.md § V2.1 method, CATS-MEMORY.md |
| "Railway" / "Cloudflare" / "futures account" | Ironclad | Only one on Railway |
| "Alpaca" / "PDT-immune" | SID | Only one on Alpaca |
| "supply / demand zones" / "S&D" / "rejection zones" / "order blocks" / "ICT" / "SMC" / "Wyckoff" | C.A.T.S. | Levels-based methodology research lives in CATS-MEMORY.md |
| "Ironclad replacement" / "new crypto bot" | C.A.T.S. | Explicitly the successor |
| "trend-pullback" / "pullback in an uptrend" / "4h trend-pullback" | Maven | Long-only; buys the first shallow RSI pullback after a confirmed uptrend |
| "MTF trend gate" / "multi-timeframe 200 slope" / "20×200 cross" | Maven | Needs 20>200 AND both 4h & daily 200-SMA sloping up before any entry |
| "relative strength vs BTC" / "BTC-outperforming alts" / "narrative rotation" | Maven | Coin selection = current narrative + live RS vs BTC, not deep history |
| "crypto on GitHub Actions" / "keyless / public-data-only crypto" | Maven | Only crypto strat running on GHA cron with BitGet public data (no API keys) |

When two strategies match, **read both memory files** and report what each does separately.

---

## Memory-update convention

**When you finish meaningful work on a strategy, append session lessons to that strategy's memory file BEFORE closing out.**

Memory files are append-mostly journals. They should capture:
- **What changed** — bot version bump, schema migration, config update, rule change
- **What broke** — and how it was fixed (so a future session doesn't re-hit it)
- **What was tested** — and the result, including negative results (so they aren't re-tried)
- **What is non-negotiable** — rules the user has explicitly locked
- **What is queued** — next steps, pending tasks, blocked items

**Where to write:**
- Strategy-specific lessons → that strategy's memory file
- Cross-cutting lessons (push protocol, GitHub Actions, dashboard infra, shared state files) → this root file
- Personal/cross-session facts (user preferences, environmental quirks) → `~/.claude/projects/.../memory/MEMORY.md`
- **Pine Script bugs and fixes → BOTH the strategy's memory file (detailed write-up) AND this root file's "Pine Script pitfall catalog" section (one-line summary + back-ref).** This is non-negotiable: Pine bugs almost always recur across strategies, and a future session creating a new Pine script must be able to scan a single catalog to avoid them. The detailed pitfall in the strategy memory captures root cause + code samples + symptom; the catalog row is the rapid-recall pointer.

**Don't summarise from session-to-session. Write it down.** The whole point of this architecture is that institutional memory persists.

---

## Public docs follow the code (mandatory ship-check)

**Rule of thumb for every strategy in this domain:** whenever a strategy's bot logic, entry rules, exit rules, risk parameters, sizing, or any rule that affects how trades fire changes — the public-facing docs get updated in the SAME commit (or immediate follow-up before close-out). Not "next session." Not "when I get to it." The repo is public — anyone following the strategy needs the README + dashboard to reflect reality at all times.

**The four artifacts that ALL get touched on every revision:**

| Artifact | Per strategy | What gets updated |
|---|---|---|
| **Bot/config files** | `bot-sid.js`, `bot-ironclad.js`, `bot.js` (VWAP), etc. | The actual code change |
| **Strategy README** | `SID/SID-README.md`, `IRONCLAD-README.md`, etc. | (a) Bump "Current version" line in the header. (b) Add a new row to the Version History table with date, summary of what changed, backtest delta, and what version it supersedes. |
| **Strategy dashboard** | `docs/sid/index.html`, `docs/index.html` (Ironclad), `docs/<name>/index.html` for new ones | (a) Bump version markers in `<title>`, brand header, beta-banner, perf-note, footer. (b) **Add a new entry at the TOP of the Updates tab** with `<span class="update-date">YYYY-MM-DD</span>`, category badge (RELEASE / FIX / INFRA / TRADE), title, and summary paragraph. (c) Increment the change-log count badge in the tab button AND the panel title. |
| **Strategy memory file** | `SID/CLAUDE.md`, `IRONCLAD-MEMORY.md`, etc. | Append what changed + why (per existing Memory-update convention) |

**Categories on the dashboard Updates tab** (used across all strategies' dashboards for consistency):
- **RELEASE** (orange `#ffaa00`) — version launch
- **FIX** (green `#39ff14`) — bug or rule correction
- **INFRA** (cyan `#00ffff`) — workflows / tooling / dashboard infra
- **TRADE** (magenta `#ff1493`) — live execution event worth flagging

**If any of these four artifacts are missed, the revision is NOT considered shipped.** Use this list as a pre-commit checklist any time you touch a strategy's bot file.

**Why this is rule #1, not a nice-to-have:** the dashboard is public via GitHub Pages. Anyone following the strategy reads the dashboard's Updates tab + the README to understand what's currently deployed. If those say v2.1 but the bot is running v2.2.1, followers may copy stale rules into their own setup or misinterpret live results. Alan's standing instruction (2026-06-09): "Whenever we publish a revision change on the strategy, the dashboard also needs updating along with the README file for the strategy. On the Updates tab also. As this is on the public repo, anyone that's following that wants to try this strategy needs to be aware of every update as and when they are published."

---

## Hard segregation rules (compact)

Each strategy owns specific files. Full lists live in each strategy's memory file — this is the cross-strategy summary so any session knows the boundaries.

| Strategy | Owned area |
|----------|------------|
| SID | `SID/` folder (incl. `SID/railway-sid-runner.js` + `SID/railway-sid.json` — SID’s OWN Railway service, v2.6.0), `docs/sid/`, `.github/workflows/sid*.yml`, `SID/requirements.txt` |
| Ironclad | `bot-ironclad.js`, `bot-hype-manager.js`, `audit.js`, `monitor.js`, `railway-runner.js` + the repo-root `railway.json` (Ironclad’s Railway service — **not** SID’s), `rules-ironclad.json`, `*-ironclad.json/csv`, `hype-state.json`, `docs/index.html` (research dashboard), `.github/workflows/ironclad.yml`, `.github/workflows/research.yml` |
| VWAP Scalper | `bot.js`, `rules.json`, `trades.csv`, `safety-check-log.json`, `.github/workflows/trade.yml` |
| **Maven** | `maven/` folder, `docs/maven/`, `maven/maven-*.json/csv`, `.github/workflows/maven-*.yml`, `MAVEN.md`, `MAVEN*.png` |
| **C.A.T.S.** | `bot-cats.js` (TBD), `rules-cats.json` (TBD), `*-cats.json/csv` (TBD), `cats/` folder if needed, `docs/cats/` (TBD), `pine/cats-visualiser.pine` (TBD), `.github/workflows/cats.yml` (TBD), `CATS-MEMORY.md` |
| Shared infra | `package.json`, `node_modules/`, `.env.example`, `README.md` (human-facing readmes are not memory files) |

**When in doubt, check the owning strategy's memory file before touching a file.**

---

## Cross-cutting stumbling blocks (universal — apply to any strategy)

These are the lessons that aren't strategy-specific. Read them once per session start.

### Push protocol
Bot/dashboard workflows auto-commit constantly. Local commits get rejected as non-fast-forward unless you rebase first.

Always: `git fetch origin main` → `git pull --rebase --autostash origin main` → `git push origin main`

**Never push to `main` without explicit user approval.** The auto-mode classifier blocks silent pushes.

### Git credential hygiene — never embed a PAT in the remote URL
Fixed 2026-06-29. The `origin` URL previously had a personal access token embedded in
plaintext (`https://<token>@github.com/...`), living in `.git/config`. It was never
committed, so it did not reach the repo — but it was readable by anything with disk
access, and trivially leaked by accident.

**Correct setup (now in place):** a clean remote URL plus a system credential helper,
which authenticates pushes silently in both interactive and non-interactive contexts.
The migration was simply `git remote set-url origin https://github.com/ballikov-lgtm/BotTrading.git`.
- **Never re-embed a token in a remote URL.** If auth breaks, complete the one-time
  helper sign-in prompt and it re-saves.
- `cmdkey /list` can show NOTHING from a sandboxed shell even when credentials exist —
  a shell-context limitation, not an empty vault. Verify from a normal terminal or the
  Credential Manager GUI.
- **NEVER document credential specifics in this file — it is PUBLIC.** No token names,
  scopes, expiry status, rotation state, or storage locations. Those belong only in the
  private user-memory outside the repo. (Learned 2026-09-04: this section previously
  advertised a non-expiring high-privilege token as unrotated — a target map for anyone
  reading the public repo.)
- **Secrets belong in `.env` (gitignored) and GitHub Secrets — never as a
  `|| '<literal>'` fallback in code.** A hardcoded BitGet key/secret/passphrase triple
  was committed here on 2026-05-10 and sat public for ~16 weeks before being revoked on
  2026-09-04. Enable GitHub secret scanning + push protection so this is blocked at push
  time rather than caught by audit.

### OneDrive stale `.git/config.lock` blocks config writes
Sister issue to the stale `rebase-merge` dir. OneDrive can leave a stale `.git/config.lock` (repo root is `Trading Setup/.git`) that makes `git config` / `git remote set-url` fail with `could not lock config file ... File exists` — even when **no git.exe is running** (check `tasklist | grep -i git.exe`). If no git process is active, the lock is stale: `rm -f .git/config.lock` and retry. Seen 2026-06-29 with a 3-week-old lock.

### Stash hygiene — `pull --rebase --autostash` accumulates leftover stashes
When `git pull --rebase --autostash` re-applies its autostash and the dirty working-tree files (bot-state JSON/CSV) conflict with the incoming cloud commits, git **keeps the autostash as a leftover stash** and leaves `UU` conflict markers. Resolution: bot-state files are **cloud-authoritative** — `git restore --source=HEAD --worktree <state files>` (take origin's version), never push local state over the cloud's. These autostashes pile up over time (9 found on 2026-06-29). Safe-prune method: a guarded loop that drops a stash ONLY if it's labelled `autostash` AND contains no source/other-strategy files (`grep -qiE 'bot-sid\.js|alpaca-executor|\.pine|ironclad|maven|rules-'`) — so it physically can't nuke real uncommitted work or another strategy's WIP. Keep any stash with source or another strategy's files for review.

### Worktree vs parent folder (SID-specific but symptomatic of the pattern)
The SID worktree lives at `.claude/worktrees/silly-robinson-abcf6c/SID/`. The parent `Trading Setup/SID/` folder is a stale snapshot. **Run `git worktree list` from the repo root to verify which paths are live.**

### GitHub Actions Python cache trap
`actions/setup-python@v5` with `cache: pip` requires:
1. `requirements.txt` or `pyproject.toml` to exist in the repo
2. `cache-dependency-path: <path>` pointing to it

Without both, the action fails with `No file in /home/runner/work/... matched to [**/requirements.txt or **/pyproject.toml]`. Cost the SID dashboard 6 days of downtime on 2026-05-18.

### GitHub Actions scheduled crons can be DELAYED by hours — add redundant runs for time-critical trades
GHA `schedule:` crons are **best-effort, not guaranteed on time** — under GitHub load they can start hours late. This is a real trade-execution hazard, not cosmetic. Confirmed on SID 2026-08: a single daily cron at `'35 14 * * 1-5'` (14:35 UTC, mid-session) actually started **23:51 UTC (Aug 27), 23:37 (Aug 28), 20:15 (Aug 31)** — every one AFTER the 20:00 UTC US market close. On a closed-market run the Alpaca executor refuses every order (`Market closed — refusing to submit ...`), so exits (TP1/TP2) and entries are silently skipped — a ripe SID TP1 never banked because no run landed in-hours.

**Rule:** for any bot whose orders must land inside a market window, schedule **multiple staggered crons across the window** (SID now runs 14:35 / 16:35 / 18:35 UTC) so a multi-hour delay on one still leaves ≥1 run in-hours — but ONLY if the bot is **idempotent across same-day runs** (single-fire exit guards that persist in committed state, open-symbol + per-calendar-day entry caps, de-duped notification/approval queues). Verify idempotency BEFORE adding crons; if a path re-fires (e.g. an alert sent every run), guard it first. See `SID/CLAUDE.md` § "CRON REDUNDANCY" for the full idempotency audit + the notification de-dupe guard. (Distinct from the "use GHA cron not local schedulers" rule below — that's about WHERE trades fire; this is about the cron being LATE.)

### Broker-reconciliation rules (any strategy that books P&L from fills)

Earned on SID v2.5.0 (2026-10-18), but these bite any bot that reconciles its own books
against a broker. Full write-up in [`SID/CLAUDE.md`](SID/CLAUDE.md) § v2.5.0.

- **Audit the WHOLE record set, never just the rows someone flagged.** A brief listing 5 bad
  trades turned out to understate it: auditing all 16 against real fills found 2 more drifted
  records *and* corrected one of the brief's own "true" figures (an entry price quoted from the
  signal, not the fill). Join every record to its broker fill and diff the lot.
- **Never derive a reconciliation target by subtracting from broker equity** — that's circular
  and it hides the error you're hunting. Compute P&L independently from the fill rows (per
  symbol: sell proceeds − buy cost; exact whenever the symbol is flat), compute fees
  independently from the fee rows, and only THEN check the two against equity. SID ties to the
  cent that way: records +$543.94 − $0.51 fees = +$543.43 = equity.
- **Regulatory fees are real and they are NOT the whole residual.** Alpaca posts them as
  separate `FEE` activities with sub-types TAF / CAT / REG. Sum the actual rows; don't hand-wave
  a residual as "fees" (SID's real fee total was $0.51 against a $1.66 assumed residual — the
  other $1.15 was four unnoticed data bugs).
- **An order's `filled_avg_price` is ROUNDED (6dp on Alpaca).** For any order whose individual
  fills are NOT all at the same price, compute the weighted average from the per-fill activity
  rows instead — the rounding alone shifted one SID leg by a cent and broke the tie-out. Use
  the fill-level rows (`/v2/account/activities/FILL`), which also expose per-execution ids that
  the orders endpoint can miss.
- **A correction script must assert its pre-state and refuse to run twice.** Dry-run by
  default; abort (non-zero, write nothing) on ANY field mismatch including "already corrected";
  store the previous values in-record so it's reversible; cross-check each recomputed figure
  against an independently derived target and abort on disagreement. That last guard is what
  caught the rounding bug above instead of silently shipping it.
- **Never invent a broker order id.** If an id looks unrecoverable, check the FILL activities
  endpoint before stamping `null` — SID had recorded `orderId:null` for a fill whose id was
  retrievable all along.
- **Two independent code paths agreeing is the standard of proof.** SID's correction script and
  `reconcile-account.js` (separate FIFO allocator) agreed on all 16 records at $0.00 delta.
- **Don't hand-edit a file the dashboard presents as "real broker equity."** A visibly
  flagged-stale number beats an unverified hand-written one. Let the bot's own writer refresh it.

### Don't delete the test harness (it is not scratch work)

SID's v2.4.1 and v2.4.3 harnesses (17/18 and 70/70) both ran in throwaway sandboxes that were
deleted when the session ended, so a later brief asking to "keep the existing 70/70 suite green"
could not be honoured — **the suite no longer existed** and had to be rebuilt from scratch.
Check the suite in (SID's now lives at `SID/tests/`). The sandbox pattern is still right for
anything that writes state: copy the module tree into a throwaway dir INSIDE the worktree (so
the root `node_modules` resolves), import the module from there so `__dirname`-anchored state
paths hit throwaway files, and delete the dir on exit — but the *test file itself* belongs in git.

**And prefer regression WITNESSES to bare assertions:** re-implement the pre-fix algorithm, run
it on the real data, and prove it reproduces the exact bad number that was on disk before
asserting the new code's number. A test that only checks the new value cannot tell you the bug
was ever real, nor catch a "fix" that was really a no-op.

### A counter that feeds a gate must count ONLY the thing the gate is about

Earned on SID v2.6.1 (2026-10-24), but it is a general shape. SID's "how many trades today?"
counter filtered its trade journal on the DATE alone — and that journal logs exits as well as
entries. It fed the max-entries-per-day gate, so **a single position closing consumed the whole
day's entry allowance** and the bot stopped looking for new trades. It did this for months.

- **The signature is a gate that fires while the thing it guards has not happened.** The live log
  said `Daily entry limit reached (1) — no new entries today` on a day the bot had opened nothing.
  Any message of that shape is worth two minutes of reading the counter.
- **Prefer a POSITIVE discriminator over a blacklist.** SID now requires the Side column to be
  EXACTLY `long` or `short`, rather than excluding the known exit suffixes — a blacklist silently
  re-breaks the moment someone adds an exit kind.
- **Enumerate every WRITER before you trust a reader.** The fix was only safe because every
  `appendTrade` call site in the repo was listed and checked, not just the ones in the obvious file.
- **An unverified cap is a silent strategy change.** SID's 1-entry-per-day default was never in the
  validated backtest (which has no caps at all) and nobody had written down that it diverged. If a
  live limit is not in the backtest, say so in the memory file and say WHY it is there.

### A derived quantity must be valid at BOTH ends of its range, and come from ONE helper

Earned on SID v2.6.2 (2026-12-20). "Sell 50% of the position" is fine until the position is
ONE share: `Math.floor(1 × 0.50)` is **0** (an unsubmittable order) and `Math.max(1, …)` is
**the whole position** (which the broker refuses as "not a partial"). SID had **three different
roundings of the same quantity** across four call sites, so one site failed one way, two failed
the other, and a fourth would have mis-detected a fill. A 1-share position therefore could
never take its first profit target — for weeks, in live paper.

- **Ask what the quantity means at the EXTREMES of its input**, not just the typical case. A
  fraction of a small integer is the classic one; so is anything with `Math.floor`/`Math.max`
  wrapped around it to "make it safe".
- **One helper, every call site, returning `usable` as well as the number.** A boolean the
  callers must consult is better than each caller inventing its own guard, and it gives the test
  suite a single thing to exhaust over 1..N.
- **When the degenerate case appears, ask what the step was FOR.** SID's TP1 does two jobs —
  bank half and de-risk. One share can't do the first but can absolutely do the second, so the
  fix is "move the stop to break-even and sell nothing", not "refuse" and not "force a bigger
  position" (which would have breached the 10% position cap).
- **A deterministically failing operation that is retried every cycle is not just noise.** Each
  CAT retry cancelled and re-placed the resting stop (8 orders in one day) — brief unprotected
  gaps, and the real loss was that the de-risk never happened. **Grep the live log for the same
  error repeating at the cycle cadence; that shape is always a bug.**

### A test pinned to a DATA SNAPSHOT goes red the moment the bot trades again

Also v2.6.2. The v2.5.0 suite asserted "16 paper records summing to +$543.94" by reading the
whole live `closed-positions-sid.json`. It was **already red at HEAD** (6 failures) before this
release touched anything, purely because the bot had since closed 9 more trades — so the brief's
"keep the suite green" could not be honoured as written, and nobody had noticed the suite had
been failing since October. Fix the SHAPE, not the number: address the snapshot by date
(`closeDate <= '2026-10-18'`) so the historic arithmetic is asserted forever, and replace the
frozen ledger totals with the **invariant the release actually shipped** (ledger == the sum
re-derived from the records). **Before claiming a suite is green, run it on HEAD first** —
otherwise you inherit someone else's red and report it as your own.

### Verify a brief's numbers against the live code before building on them

Recurring: v2.5.0 found the brief had quoted a signal price as a fill; v2.6.1 found the brief's
per-day cap recommendation would have breached the concurrent-position cap (3 open + a 5/day budget
= 8 concurrent) because the entry loop broke on the raw per-day number. **Re-derive the claim from
the source, then implement.** It cost minutes and caught a real risk-control hole both times.

### Line endings are NOT uniform in this repo — anchor-based patch scripts must detect them

`SID/bot-sid.js` is LF; `SID/tests/v2.6.0-queue-for-open.test.mjs` is CRLF (`core.autocrlf=true`
plus files created at different times). A Python/Node patch script with a multi-line anchor will
silently fail its `count(old) == 1` assertion on the CRLF file. Read with `newline=''`, detect
(`'
' if s.count('
') > s.count('
')/2 else '
'`), join anchors with that, and write back
with `newline=''` so you don't rewrite the whole file's endings. Also: a `<<'EOF'` heredoc in this
Git-Bash environment **eats backslashes** — `'\n'` arrives as `'
'`. Write patch scripts to a
file and run them, rather than piping them through a heredoc.

### Dashboard commit-message glossary
Different workflows write different commit messages — don't confuse them when grepping git log:

| Commit message prefix | Workflow | Updates |
|---|---|---|
| `Dashboard update YYYY-MM-DD ...` | `research.yml` | `docs/index.html` (Ironclad dashboard) |
| `SID dashboard update YYYY-MM-DD ...` | `sid-dashboard.yml` | `docs/sid/index.html` |
| `SID run YYYY-MM-DD ...` | `sid.yml` | SID state files |
| `SID railway run YYYY-MM-DD ...` | `SID/railway-sid-runner.js` on Railway cron (v2.6.0) | SID state files, pushed via the GitHub Contents API — NOT a git push, so it never appears as an Actions run |
| `Bot run YYYY-MM-DD ...` | `trade.yml` | VWAP state files |
| `Ironclad run YYYY-MM-DD ...` | `ironclad.yml` | Ironclad state (manual runs only) |
| `Maven paper run YYYY-MM-DD ...` | `maven-paper.yml` | `docs/maven/state.json` (Maven paper state + dashboard) |

### Dashboard is shared between strategies (additive-only rule)
The dashboard HTML files serve both SID and Ironclad on different subpaths. **New features for one strategy must be additive-only — never modify another strategy's sections.**

### TradingView automation — always try TV Desktop MCP first

There are TWO MCPs that can touch TradingView, and they are not interchangeable:

| MCP | Tools prefix | Mechanism | TV access |
|---|---|---|---|
| TV Desktop | `mcp__tradingview__*` | Chrome DevTools Protocol port (9222) into TV Desktop | ✅ Full Pine editor + chart control |
| Chrome-in-Chrome | `mcp__Claude_in_Chrome__*` | Anthropic Chrome extension into the user's Chrome | ❌ **HARDCODED BLOCKS `tradingview.com`** at safety-policy level |

Even if the user says "TV Desktop doesn't work," **always run `mcp__tradingview__tv_health_check` first** — it may already be connected. The Chrome MCP will refuse `tradingview.com` no matter what permission the user clicks. We wasted two turns on this on 2026-05-19 before checking.

For the full Pine-push workflow (open editor, inject source, compile, save, verify, suppress TV's auto trade markers, recent-bars visual gate) see `SID/CLAUDE.md` § "How to push a Pine Script to TradingView".

### Pine Script pitfall catalog (cross-strategy quick-reference)

When writing or auditing ANY Pine strategy, scan this list. Each entry is a bug pattern we've already hit + the canonical fix. Detailed write-ups (root cause, code samples, symptom) live in the linked strategy memory file — but the catalog is the rapid-recall layer so we don't pay the debugging tax twice.

**Convention:** when a major Pine bug is fixed in any strategy, add a one-line summary here AND a detailed pitfall section in the strategy's memory file. The owning agent is responsible — see "Memory-update convention" below.

| # | Pattern | Symptom | Fix |
|---|---|---|---|
| 1 | **ARM re-fires every bar in extreme zone** | Vertical line every 5-15 bars on trends, chart chaos | Use `crossingOversold`/`crossingOverbought` predicate (RSI just crossed INTO zone) + re-arm cooldown counter. See [SID/CLAUDE.md § ARM logic pitfall](SID/CLAUDE.md) |
| 2 | **TP conditions re-fire every bar after threshold met** | Stacked "TP2 Timeout 30/31/32…" labels across chart | Gate each TP condition with `not tp2Hit` so it fires once per trade. See [SID/CLAUDE.md § TP2 re-fire pitfall](SID/CLAUDE.md) |
| 3 | **`bgcolor()` paints every match across all history** | "Christmas tree" of entry bands on 5y backtest | Add `inVisualWindow = bar_index > last_bar_index - i_visualLookback` gate on all `bgcolor()` and conditional `label.new`. See [SID/CLAUDE.md § bgcolor pitfall](SID/CLAUDE.md) |
| 4 | **Stop-order persists after partial close** | Stop double-fires or replaces unexpectedly | `strategy.cancel("Stop X")` BEFORE submitting the replacement `strategy.exit("BE X", ...)`. See [SID/CLAUDE.md § stop-order replacement pitfall](SID/CLAUDE.md) |
| 5 | **`strategy.close()` blocked by pending `strategy.exit()`** | Position stuck "IN runner" for years past TP2 timeout, locks strategy slot forever | EVERY TP2 close branch must `strategy.cancel("BE X")` then `strategy.close()`. See [SID/CLAUDE.md § strategy.close blocked pitfall](SID/CLAUDE.md) |
| 6 | **`tp2*Be` branches relying on BE stop to fire** | After TP1 hits, price crosses BE, BE stop doesn't trigger, position stays runner, `tp2Hit=true` blocks all other exits — irrecoverable deadlock | tp2*Be branches must ALSO `cancel("BE X")` + `strategy.close()` — never trust the BE stop alone. See [SID/CLAUDE.md § tp2*Be pitfall](SID/CLAUDE.md) |
| 7 | **Safety force-close needs MULTI-LAYER check** | Adding a new safety guard variable doesn't catch positions opened before that variable existed (`entryBarIdx` is `na`) | Triple-layer net: (a) initialize var if `na`, (b) safety on `barsSinceEntry`, (c) safety on `barsSinceTp1`. See [SID/CLAUDE.md § three-layer safety pitfall](SID/CLAUDE.md) |
| 8 | **`barstate.islast` doesn't always fire on 1D** | Table renders fine on 4h, never on 1D — labels and lines draw OK so script IS running | Broaden gate to `barstate.islast or barstate.islastconfirmedhistory or bar_index >= last_bar_index - 1`. Confirm via `data_get_pine_tables` (4h returns table, 1D returns 0). See [SID/CLAUDE.md § barstate.islast pitfall](SID/CLAUDE.md) |
| 9 | **TV auto-renders "TP/Long/Short" labels at every fill** | Stacked orange labels on every historical trade bar, chart chaos | NOT fixable in Pine — instruct user: chart's indicator settings → Style tab → uncheck "Signal Labels" |
| 10 | **`pine_new` during error recovery creates duplicate scripts** | Orphaned "SID Strategy v2.1 4", "SID Strategy v2.1 5"… cluttering account | Recover by `pine_open` on any existing script (forces editor panel), then `pine_open` the target. NEVER call `pine_new` during error recovery |

**Debugging methodology** for any "visible draw is missing" report: see next section (the 5-step diagnostic ladder).

### Pine Script debugging methodology — when "something visual is missing"

When a user reports "the X isn't showing on my chart" for a Pine script (table, label, line, bgcolor, etc.), follow this ordered diagnostic ladder rather than jumping straight to source edits. Earned the hard way on the 2026-05-22 UNH 1D info table bug (8+ hours of debugging compressed into ~20 minutes of method).

**Step 1 — Confirm the script is loaded and running.**
- `chart_get_state` → is the study in the studies array?
- `data_get_study_values` → are its `plot()` outputs returning real numbers? (If yes, the script runs.)
- `pine_get_errors` → any compile errors? (If yes, fix those first — nothing else will work.)

**Step 2 — Query the Pine output API directly.** This is the killer diagnostic. Tradingview MCP exposes:
- `data_get_pine_tables { study_filter: "X" }` — returns the actual table rows the script is drawing
- `data_get_pine_labels { study_filter: "X" }` — returns all label.new texts
- `data_get_pine_lines { study_filter: "X" }` — returns line.new horizontals

If `data_get_pine_tables` returns `study_count: 0` but `data_get_pine_labels` returns N labels, **the script is running but the table block isn't executing**. That narrows the bug to the table's gate condition — not the table rendering, not overlap, not chart layout.

**Step 3 — Compare across timeframes.** Switch the chart timeframe (`chart_set_timeframe`) and re-query the same Pine output API. If 4h returns tables but 1D doesn't, the bug is a runtime condition that's timeframe-sensitive. Same compiled bytecode, different result → look at `barstate.*`, `request.security` warmup, `last_bar_index`, or any time-derived inputs.

**Step 4 — Don't assume overlap.** Pine tables anchored at the same `position.*` DO stack and last-rendered wins, but `data_get_pine_tables` returns whatever the script COMPUTED, regardless of z-ordering. If the API says no table, the overlap theory is wrong — move on.

**Step 5 — Don't assume stale cache without proof.** `pine_smart_compile` recompiles even when source is unchanged. If a force-recompile doesn't change behaviour, the issue is in the source itself, not a cached bytecode.

**Common Pine pitfalls that produce "invisible draw":**
- `barstate.islast` not firing on the last realtime forming bar with `calc_on_every_tick=false`. Workaround: broaden to `barstate.islast or barstate.islastconfirmedhistory or bar_index >= last_bar_index - 1`. (See `SID/CLAUDE.md` § pitfall.)
- `var table info = table.new(...)` inside an if-block — table is initialized only on the first bar the if condition is true. If that bar never arrives, the table never exists.
- `position.top_right` overlap from another script's table — but disprovable with `data_get_pine_tables` (Step 2).
- `inVisualWindow` gates that compute `bar_index > last_bar_index - N` — if `last_bar_index` is unstable on a given chart, the gate can silently flip.

**Workflow gotchas during the fix (lessons earned):**
- Don't paste Pine line-number-based instructions to the user — line numbers drift between local file and TV's saved version. Use **Find & Replace text** for manual edits.
- If the user's Pine Editor has an "Untitled script" tab open, `pine_open` on another script will fail. The user must close Untitled (don't save) first.
- `pine_new` should NEVER be called during error recovery — it creates a duplicate script slot. Always recover by calling `pine_open` on an existing script (any script will force the editor panel open, then re-open the target script). See `SID/CLAUDE.md` § pitfall.

### Ad-hoc cloud-fired trades — use GHA cron, never local schedulers

**Rule:** any trade automation (scheduled bot runs, one-off pipeline tests, manual S&D entries) MUST run in the cloud and be PC-independent. The user's machine may be off when trades are due.

**Never use:** Claude Code's `scheduled-tasks` MCP for trade execution. Those tasks require the local Claude Code app to be open at fire time — if the PC is off, the task runs on next launch (after market close, the trade fails). Confirmed 2026-05-22 — wrong tool, retracted in favour of GHA cron.

**Cloud-fired pattern for one-off ad-hoc trades:**

1. Write the underlying logic as a Node script (e.g. `SID/manual-trade.js`) that reads trade params from env vars
2. Create a workflow that exposes BOTH triggers:
   - `workflow_dispatch` with inputs (for manual triggers via `gh workflow run` or GitHub UI from anywhere — phone, laptop, Railway)
   - `schedule: cron` with the desired fire time (for hands-off scheduled execution)
3. For one-shot crons, add a **year guard** in the workflow body (`if [ "$year" != "2026" ]; exit 1`) to prevent accidental yearly re-fires if the file isn't deleted after firing
4. After the one-shot fires successfully, delete the workflow file in the next housekeeping push

**Live example:** `.github/workflows/sid-oneshot-mcd-2026-05-22.yml` — fires MCD trade once via cron `'35 13 22 5 *'` (13:35 UTC = 14:35 BST May 22), year-guarded to 2026.

**Why this matters:** The user has Railway available and can also dispatch via webhook → GHA REST API if more complex scheduling logic is needed (e.g. multi-leg trades, conditional fires). But for simple "fire X at time T", GHA cron + year guard is the lowest-engineering path. Railway is reserved for stateful, long-running, or sub-minute-cadence work (like the Ironclad 15-min loop).

### Sizing methodology — always note which
Three methodologies coexist:
- **Fixed dollar risk** ($200/trade) — raw backtest JSON/CSV
- **1% compounding** — instructor reports, V2 Excel
- **2% compounding** — older deprecated style

Same trade set, wildly different totals. Always cite the methodology when quoting P&L.

---

## GitHub Actions inventory (which workflow does what)

| Workflow | Cadence | Trigger | Strategy | What it does |
|----------|---------|---------|----------|--------------|
| `sid.yml` | 14:35 / 16:35 / 18:35 UTC weekdays | schedule + manual | SID | Runs SID bot. **Phase 1 (v2.6.0): still enabled**, running alongside the Railway cron service — see `SID/RAILWAY-DEPLOY.md`. **v2.6.1 asymmetry:** an Actions run scans for entries whenever it lands (mid-session, unfinished bar) — the close-window discipline lives in `SID/railway-sid-runner.js`, not in `bot-sid.js`. One more reason to get to Phase 2. |
| `sid-dashboard.yml` | 3× daily | schedule + manual | SID | Scans + rebuilds `docs/sid/index.html` |
| `research.yml` | 2× daily | schedule + manual | Ironclad | Runs research, rebuilds `docs/index.html` |
| `ironclad.yml` | Manual only | workflow_dispatch | Ironclad | Backup bot run (Railway is primary; Cloudflare blocks GH IPs from BitGet) |
| `trade.yml` | Multi-cadence | schedule + manual | VWAP | Runs VWAP scalper |
| `maven-paper.yml` | Every 30 min | schedule + manual | Maven | Runs the Maven paper bot (Python); commits `docs/maven/state.json` |

> **Maven note:** `maven-research.yml` and `maven-strategist.yml` exist locally but are **NOT committed** (untracked) — they can't run in the cloud and would be lost with the machine. They back the research/strategist agents, which are still at the spec stage (`maven/research-agent-spec.md`), not built. Commit them only when those agents are real.

---

## Live runtimes

- **SID** → **GitHub Actions runner AND (v2.6.0) a Railway CRON service** (`SID/railway-sid-runner.js`, one-shot per cycle, `*/15 13-23 * * 1-5` UTC, gated on Alpaca `/v2/clock`). Both run in Phase 1 because GHA crons were landing ~3h late. Alpaca paper. Deploy + cutover plan: `SID/RAILWAY-DEPLOY.md`. **v2.6.1:** the Railway runner now holds the ENTRY SCAN until **T-3 minutes before the close** (window derived from `/v2/clock`'s `next_close`, so DST and half-day sessions are the broker's problem) — because the strategy is defined as `entry = close`. Every other cycle is exits-only. Knobs `SID_CLOSE_WINDOW_MIN` / `SID_ENTRY_SUBMIT_OFFSET_MIN`; the cron expression is unchanged. See `SID/RAILWAY-DEPLOY.md` § 5a.
- **Ironclad** → **Railway** (continuous 15-min loop). `railway-runner.js` is the driver. State pushed to `logs` branch.
- **VWAP Scalper** → GitHub Actions runner. Schedule per `trade.yml`.
- **Maven** → GitHub Actions runner (`maven-paper.yml`, every ~30 min). **BitGet public market data only — no API keys** (so unaffected by the 2026-09-04 key revocation). Paper. NB: a Railway *project* historically named "Ironclad" also hosts a Maven session (rename pending) — but the GHA cron is the paper-bot runtime that produces the live state + dashboard.

---

## Adding a new strategy

Every new strategy in this domain ships with a dashboard from day one — no exceptions. The dashboard makes the strategy visible alongside the others at a glance (Alan's standing instruction, 2026-06-09: *"Whenever a new strategy is created by default, a dashboard should always be created to match the strategy in line with the others. This is so we can see at a glance everything that is happening."*). Skipping this on initial scaffold means the strategy is invisible to the public repo for whatever interval until someone backfills it — that interval has historically been weeks. Don't pay that tax.

1. **Pick a layout:**
   - Subfolder (recommended) → `<NAME>/CLAUDE.md` inside it (Claude auto-loads)
   - Root-level → `<NAME>-MEMORY.md` alongside this hub (referenced from index)
2. **Add a row to the [Strategy Index](#strategy-index)** with all attributes filled in:
   - Style (SWING / SCALP / POSITION / etc.)
   - Timeframe
   - Assets
   - Best in market
   - Exchange
   - Status (ALPHA / LIVE PAPER / LIVE / ARCHIVED)
   - Bot file
   - Deep context link
3. **Add entries to the [Find by attribute](#find-by-attribute) lookup** for any unique tags (new style, new asset, new market type)
4. **Add a row to the segregation rules table** with the owned files (including the new `docs/<name>/` path so future sessions know who owns it)
5. **Add a row to the GitHub Actions inventory** if it ships a workflow
6. **Seed the memory file** with: strategy summary, owned files, deployment, common gotchas, cross-references to root CLAUDE.md and any sibling memory files
7. **Build the dashboard scaffold** at `docs/<strategy-slug>/index.html` — required from day one. Clone the structure from `docs/sid/index.html` (for swing strategies) or `docs/index.html` (for trend strategies) and customise. Minimum required sections: brand header with version, performance panel, **Updates tab with at least a v1.0 RELEASE entry**, footer with version. If the dashboard has dynamic data (e.g. trade counts, equity curve), also add `.github/workflows/<strategy>-dashboard.yml` to rebuild it on a schedule.
8. **README scaffold** at `<NAME>/<NAME>-README.md` (or `<NAME>-README.md` at root). Minimum required sections: header with "Current version" line, "What Makes <NAME> Different" table, Core Logic walkthrough, Files table, **Version History table seeded with the v1.0 row**.
9. **Add the dashboard URL to the Strategy Index row** so anyone scanning the hub can jump straight to it.

The root CLAUDE.md is **the single source of truth** for "what strategies exist and where their context lives." Keep it accurate; the deep details go in the per-strategy files. **The dashboard + README are the source of truth for what the public sees** — see the "Public docs follow the code" section above for the ongoing maintenance rule.

---

## User-level memory (cross-session personal facts)

```
~/.claude/projects/C--Users-balli-OneDrive-Documents-Claude-Base-Trading-Setup/memory/MEMORY.md
```

User preferences, environmental quirks (Hamachi/NordVPN conflict, SendGrid trial expiry), and high-level rules (SID instructor's strategy is non-negotiable, dashboard is shared between strategies). Check it for any "why does the user always say X?" question. **Don't duplicate its content here** — point to it.

---

## See also

- SID deep context → [`SID/CLAUDE.md`](SID/CLAUDE.md)
- Ironclad deep context → [`IRONCLAD-MEMORY.md`](IRONCLAD-MEMORY.md)
- VWAP Scalper deep context → [`VWAP-MEMORY.md`](VWAP-MEMORY.md)
- Human-facing READMEs → `README.md`, `IRONCLAD-README.md`, `SID/SID-README.md`
