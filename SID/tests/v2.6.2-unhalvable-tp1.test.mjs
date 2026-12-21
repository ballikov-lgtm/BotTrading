/**
 * SID v2.6.2 — TP1 ON A POSITION TOO SMALL TO HALVE: REGRESSION SUITE
 * ===================================================================
 *
 * THE LIVE BUG. CAT, 1 share, entry $548.38, opened 2026-11-23, +$22.73 (+4.15%)
 * at the time of the fix. Its RSI(14) reached 50 on 2026-12-18 and the TP1 partial
 * then failed on EVERY cycle:
 *
 *   {"kind":"tp1_close_fail","symbol":"CAT",
 *    "error":"Partial qty 1 >= total 1 — use closePosition() for full closes",
 *    "reprotected":true}        (17:01, 17:15, 17:32, 17:45 UTC on 18 Dec, and on)
 *
 * Branch A computed `Math.max(1, Math.floor(1 * 0.50))` = `Math.max(1, 0)` = 1 —
 * the WHOLE position — and `alpaca-executor.closePartial` correctly refuses a
 * "partial" that is the entire holding. Two consequences; the second is the one
 * that costs money:
 *   1. CHURN — each failure cancelled the resting stop and re-placed it.
 *   2. THE STOP NEVER MIGRATED TO BREAK-EVEN. CAT's stop stayed at the ORIGINAL
 *      $508 against a $548.38 entry, so the whole +$22.73 was unprotected.
 *
 * ALAN'S DECISION: when TP1 cannot halve a position, sell NOTHING — move the stop
 * to break-even and let the position run to TP2.
 *
 * REGRESSION WITNESSES (group W): the PRE-FIX code is re-implemented and the REAL
 * executor is driven on a REAL 1-share position until it reproduces the EXACT live
 * error string and the ZERO stop migration, BEFORE any new behaviour is asserted.
 * A test that only checks the new answer cannot tell you the bug was ever real.
 *
 * Group D drives the SHIPPED `skipTp1MigrateToBreakEven` against a REAL
 * `AlpacaExecutor` wrapping a mock broker, so the actual cancel/sweep/wait/place
 * code executes. The mock enforces the two broker behaviours the design depends on:
 * client_order_id uniqueness, and an open order HOLDS the shares.
 *
 * NO NETWORK. NO BROKER CALLS. NO REAL WAITING. State-touching functions run
 * inside a throwaway copy of the module tree (`SID/_v262_sandbox/`), removed on
 * exit (test Z1 asserts it).
 *
 *   node tests/v2.6.2-unhalvable-tp1.test.mjs
 *
 * ASCII-only console output (cp1252 machine — see SID/CLAUDE.md).
 */

import fs   from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

process.env.TELEGRAM_ALERTS_ENABLED = 'false';
process.env.SID_TRADING_MODE = process.env.SID_TRADING_MODE || 'dry_run';
// The shipped DEFAULTS are part of what is under test — don't inherit the shell's
// overrides (the live .env carries SID_MAX_PER_DAY=1 and SID_MAX_POSITIONS=3).
delete process.env.SID_MAX_PER_DAY;
delete process.env.SID_MAX_POSITIONS;
delete process.env.SID_TP1_PORTION;
delete process.env.SID_DYNAMIC_TP;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SID_DIR   = path.join(__dirname, '..');
const REPO_ROOT = path.join(SID_DIR, '..');
const SANDBOX   = path.join(SID_DIR, '_v262_sandbox');

let pass = 0, fail = 0;
const failures = [];
function check(name, got, want, tol = 0) {
  const ok_ = (typeof want === 'number' && typeof got === 'number' && tol > 0)
    ? Math.abs(got - want) <= tol
    : JSON.stringify(got) === JSON.stringify(want);
  if (ok_) { pass++; console.log(`  [PASS] ${name}`); }
  else { fail++; failures.push(name); console.log(`  [FAIL] ${name}\n         got  ${JSON.stringify(got)}\n         want ${JSON.stringify(want)}`); }
}
function ok(name, cond) { check(name, !!cond, true); }
function section(t) { console.log(`\n== ${t} ==`); }
function pathToUrl(p) { return 'file:///' + p.replace(/\\/g, '/'); }

// ── Sandbox ─────────────────────────────────────────────────────────────────
const MODULES = ['bot-sid.js', 'alpaca-executor.js', 'alpaca-client.js', 'rsi-target-price.js', 'telegram-alerts.js'];
const DATA    = ['watchlist-sid.json', 'event-dates.json', 'asset-classification.json', 'rules-sid.json'];
const TRADES_HEADER = 'Date,Time,Exchange,Symbol,Side,Shares,Entry Price,Stop Loss,Total USD,Risk USD,Risk %,Signal Date,Order ID,Mode,Strategy';
function makeSandbox() {
  fs.rmSync(SANDBOX, { recursive: true, force: true });
  fs.mkdirSync(SANDBOX, { recursive: true });
  for (const m of [...MODULES, ...DATA]) {
    const src = path.join(SID_DIR, m);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(SANDBOX, m));
  }
  resetState();
}
function resetState() {
  fs.writeFileSync(path.join(SANDBOX, 'open-positions-sid.json'), '[]');
  fs.writeFileSync(path.join(SANDBOX, 'closed-positions-sid.json'), '[]');
  fs.writeFileSync(path.join(SANDBOX, 'sid-log.json'), '[]');
  fs.writeFileSync(path.join(SANDBOX, 'sid-account.json'), JSON.stringify({
    accountUsd: 10571.31, startingUsd: 10000, realizedPnl: 571.31, tradeCount: 25, mode: 'paper',
  }, null, 2));
  fs.writeFileSync(path.join(SANDBOX, 'trades-sid.csv'), TRADES_HEADER + '\n');
}
const sb       = f => path.join(SANDBOX, f);
const readSb   = f => fs.readFileSync(sb(f), 'utf8');
const readJson = f => JSON.parse(readSb(f));

makeSandbox();
const bot  = await import(pathToUrl(sb('bot-sid.js')));
const exec = await import(pathToUrl(sb('alpaca-executor.js')));

const {
  BOT_VERSION, CONFIG, tp1SplitFor, breakEvenStopPrice, shouldSkipTp1AsUnhalvable,
  skipTp1MigrateToBreakEven, deriveLedger, recordExternalClose, bookQueuedExitFill,
  realisedPnlFor,
} = bot;
const { AlpacaExecutor } = exec;

const realSrc  = fs.readFileSync(path.join(SID_DIR, 'bot-sid.js'), 'utf8');
const execSrc  = fs.readFileSync(path.join(SID_DIR, 'alpaca-executor.js'), 'utf8');
const manualSrc = fs.readFileSync(path.join(SID_DIR, 'manual-trade.js'), 'utf8');
const tgSrc    = fs.readFileSync(path.join(SID_DIR, 'telegram-alerts.js'), 'utf8');
// Comment-stripped source, for assertions that must not be satisfied by a comment.
const strip = src => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
  .map(l => l.replace(/(^|[^:])\/\/.*$/, '$1')).join('\n');
const codeSrc  = strip(realSrc);

// ── Mock Alpaca client ──────────────────────────────────────────────────────
// Enforces (a) client_order_id uniqueness and (b) an open order HOLDS the shares
// (the v2.2.5/2.2.6/v2.4.2 trap), so the cancel-first ordering is actually proven.
function makeMockClient({ open = [], holdShares = true, rejectStop = false, activities = [] } = {}) {
  const st = {
    open: open.map(o => ({ ...o })),
    byId: new Map(),
    submitted: [],
    cancelled: [],
    closePositionCalls: [],
    clientIds: new Set(),
    activities: activities.slice(),
  };
  for (const o of st.open) st.byId.set(o.id, o);
  for (const o of open) if (o.client_order_id) st.clientIds.add(o.client_order_id);
  return {
    st,
    async listOrders({ status, symbols } = {}) {
      return st.open.filter(o => (!symbols || o.symbol === symbols) &&
        (status !== 'open' || ['open', 'new', 'accepted'].includes(o.status)));
    },
    async cancelOrder(id) {
      const o = st.byId.get(id);
      if (!o) { const e = new Error('order not found'); e.status = 404; throw e; }
      o.status = 'canceled';
      st.open = st.open.filter(x => x.id !== id);
      st.cancelled.push(id);
      return o;
    },
    async submitOrder(o) {
      if (o.client_order_id && st.clientIds.has(o.client_order_id)) {
        const e = new Error('client_order_id must be unique'); e.status = 422; throw e;
      }
      if (rejectStop && o.type === 'stop' && !/-restop-/.test(o.client_order_id || '')) {
        const e = new Error('stop order rejected by the mock broker'); e.status = 422; throw e;
      }
      if (holdShares && st.open.some(x => x.symbol === o.symbol)) {
        const e = new Error(`insufficient qty available for order (requested: ${o.qty}, available: 0)`);
        e.status = 403; throw e;
      }
      const rec = {
        ...o, id: `mock-${st.submitted.length + 1}`,
        status: o.time_in_force === 'gtc' ? 'open' : 'accepted',
        filled_qty: '0', filled_avg_price: null,
      };
      if (o.client_order_id) st.clientIds.add(o.client_order_id);
      st.byId.set(rec.id, rec);
      st.submitted.push(rec);
      if (rec.status === 'open') st.open.push(rec);
      return rec;
    },
    async closePosition(symbol, qty) {
      if (st.open.some(x => x.symbol === symbol)) {
        const e = new Error(`insufficient qty available for order (requested: ${qty}, available: 0)`);
        e.status = 403; throw e;
      }
      const rec = { id: `close-${st.closePositionCalls.length + 1}`, symbol, qty: String(qty), status: 'accepted' };
      st.closePositionCalls.push({ symbol, qty });
      st.byId.set(rec.id, rec);
      return rec;
    },
    async getOrder(id) {
      const o = st.byId.get(id);
      if (!o) { const e = new Error('order not found'); e.status = 404; throw e; }
      return o;
    },
    async getActivities() { return st.activities; },
  };
}
function makeExecutor(client, { isOpen = true } = {}) {
  const e = new AlpacaExecutor({ mode: 'paper', client, log: { log() {}, error() {}, warn() {} } });
  e.clock   = { is_open: isOpen, timestamp: '2026-12-18T12:01:29.000000000-05:00',
                next_open: '2026-12-21T09:30:00-05:00', next_close: '2026-12-18T16:00:00-05:00' };
  e.account = { equity: '100571.31', buying_power: '200000', cash: '100000' };
  return e;
}

// ── THE REAL LIVE POSITION this release is named after ──────────────────────
// Byte-for-byte the CAT record as it stands on origin/main (open-positions-sid.json).
const CAT = () => ({
  id: '7685417c-f58b-4eb4-95af-f43579518de0', symbol: 'CAT', side: 'long',
  entry: 548.38, stopLoss: 508, shares: 1, shares_total: 1, shares_remaining: 1,
  orig_stop: 508, tp1_hit: false, totalUsd: 548.38, riskUsd: 40.16,
  signalDate: '2026-11-18', openDate: '2026-11-23', openTime: '20:57:38',
  mode: 'paper', strategy: 'SID v2.6.1',
  brokerStopOrderId: '51e558cd-d2ee-43d2-91dd-144454618bb5',
  clientOrderIdPrefix: 'SID-CAT-20261118-long',
  entry_source: 'alpaca_fill', signal_entry: 548.1599731445312, entry_fill_qty: 1,
  manual_watch: false, manual_watch_reason: null,
});
// The real resting GTC stop, read from the broker 2026-12-20 (read-only GET).
const CAT_STOP = () => ({
  id: '51e558cd-d2ee-43d2-91dd-144454618bb5', symbol: 'CAT', status: 'new',
  side: 'sell', qty: '1', type: 'stop', stop_price: '508', time_in_force: 'gtc',
  client_order_id: 'SID-CAT-20261118-long-stop-1797616889616',
});
// A 2-share long — the BOUNDARY: TP1 = 1 share, which must still work normally.
const TWO_SHARE = () => ({
  id: 'two-share-1', symbol: 'GE', side: 'long',
  entry: 300.00, stopLoss: 280, shares: 2, shares_total: 2, shares_remaining: 2,
  orig_stop: 280, tp1_hit: false, mode: 'paper', strategy: 'SID v2.6.1',
  brokerStopOrderId: 'ge-stop', clientOrderIdPrefix: 'SID-GE-20261201-long',
  signalDate: '2026-12-01', openDate: '2026-12-02',
});
const TWO_SHARE_STOP = () => ({
  id: 'ge-stop', symbol: 'GE', status: 'open', side: 'sell', qty: '2', type: 'stop',
  stop_price: '280', time_in_force: 'gtc', client_order_id: 'SID-GE-20261201-long-stop',
});
// A 1-share SHORT (entry carries a half-cent, like the real PYPL short did).
const ONE_SHARE_SHORT = () => ({
  id: 'short-1', symbol: 'PYPL', side: 'short',
  entry: 60.675, stopLoss: 66, shares: 1, shares_total: 1, shares_remaining: 1,
  orig_stop: 66, tp1_hit: false, mode: 'paper', strategy: 'SID v2.6.1',
  brokerStopOrderId: 'pypl-stop', clientOrderIdPrefix: 'SID-PYPL-20261201-short',
  signalDate: '2026-12-01', openDate: '2026-12-02',
});
const SHORT_STOP = () => ({
  id: 'pypl-stop', symbol: 'PYPL', status: 'open', side: 'buy', qty: '1', type: 'stop',
  stop_price: '66', time_in_force: 'gtc', client_order_id: 'SID-PYPL-20261201-short-stop',
});

// ═══════════════════════════════════════════════════════════════════════════
section('V. Version + canon (the EXACT pin lives in this, the newest, suite)');

check('V1  bot reports v2.6.2', BOT_VERSION, 'v2.6.2');
{
  const v = execFileSync(process.execPath, ['railway-sid-runner.js', '--version'],
    { cwd: SID_DIR, encoding: 'utf8' }).trim();
  check('V2  RUNTIME: the runner reports v2.6.2, in lockstep with the bot',
    v, 'SID Railway cron runner v2.6.2');
}
check('V3  TP1 portion still 50% (instructor canon — v2.6.2 changes WHEN it is usable, never the portion)',
  CONFIG.tp1Portion, 0.5);
check('V4  RSI extreme thresholds still 30 / 70',
  [/const RSI_OVERSOLD\s*=\s*30;/.test(realSrc), /const RSI_OVERBOUGHT\s*=\s*70;/.test(realSrc)], [true, true]);
check('V5  RSI no-go zones still 45 / 55', [CONFIG.rsiNoGoLong, CONFIG.rsiNoGoShort], [45, 55]);
check('V6  earnings blackout still 14 days', CONFIG.earningsWindow, 14);
check('V7  TP2 timeout still 30 trading days', CONFIG.tp2TimeoutDays, 30);
check('V8  concurrent cap still 5', CONFIG.maxOpenPositions, 5);
check('V9  no daily entry cap by default (v2.6.1)', CONFIG.maxPerDay, 0);
ok('V10 the RSI-50 TP1 trigger expression is UNCHANGED',
  /const rsi50Hit = pos\.side === 'long' \? rsi >= 50 : rsi <= 50;/.test(realSrc));
ok('V11 TP2 SMA50/SMA200 triggers intact', /sma50_touch/.test(realSrc) && /sma200_touch/.test(realSrc));
ok('V12 earnings + PPI blackouts still applied in run()',
  /isWithinEarningsWindow/.test(realSrc) && /isWithinPPIWindow/.test(realSrc));
ok('V13 MACD alignment still computed', /calcMACD/.test(realSrc));
check('V14 AUTO tier is still 80 tickers',
  (realSrc.match(/const AUTO_APPROVED_TICKERS = new Set\(\[([\s\S]*?)\]\)/)[1].match(/'/g).length) / 2, 80);
ok('V15 entry is still the signal bar CLOSE', /const ep\s*=\s*closes\[i\]/.test(realSrc));
check('V16 10% position cap untouched', CONFIG.maxPositionPct, 0.10);
ok('V17 NO minimum-share-count was introduced (Alan rejected it explicitly)',
  !/minShares|MIN_SHARES|Math\.max\(2,/.test(codeSrc));
ok('V18 calcPositionSize body untouched by this release',
  /function calcPositionSize/.test(realSrc) && !/tp1SplitFor/.test(
    realSrc.slice(realSrc.indexOf('function calcPositionSize'),
                  realSrc.indexOf('function calcPositionSize') + 2500)));

// ═══════════════════════════════════════════════════════════════════════════
section('W. REGRESSION WITNESS — the pre-fix path reproduces the live CAT failure');

// W1: the pre-fix arithmetic, re-implemented verbatim from the v2.6.1 source.
const preFixTp1Shares = total => Math.max(1, Math.floor(total * 0.50));
check('W1  PRE-FIX: Math.max(1, Math.floor(1 * 0.50)) = 1 — the WHOLE position', preFixTp1Shares(1), 1);
check('W1b PRE-FIX on 2 shares = 1 (correct, and must stay correct)', preFixTp1Shares(2), 1);
check('W1c PRE-FIX on 23 shares = 11 (the real PYPL TP1 — unchanged by the fix)', preFixTp1Shares(23), 11);
check('W2  PRE-FIX at the broker-OCO site: Math.floor(1 * 0.50) = 0 — an unsubmittable order',
  Math.floor(1 * 0.50), 0);

// W3: drive the REAL executor with the REAL pre-fix quantity on the REAL position
// and reproduce the EXACT live error string, character for character.
const LIVE_ERROR = 'Partial qty 1 >= total 1 — use closePosition() for full closes';
{
  const client = makeMockClient({ open: [CAT_STOP()] });
  const ex = makeExecutor(client, { isOpen: true });   // market OPEN, as it was at 17:01 UTC
  const pos = CAT();
  let caught = null;
  try { await ex.closePartial(pos, preFixTp1Shares(pos.shares_total), 'V2.1 TP1 — RSI 50.0 reached, closing 1 sh (50%)'); }
  catch (e) { caught = e; }
  ok('W3  PRE-FIX: closePartial THROWS on the 1-share position', caught !== null);
  check('W4  PRE-FIX: the message is the live sid-log string, exactly', caught && caught.message, LIVE_ERROR);
  check('W5  PRE-FIX: no close order ever reached the broker', client.st.closePositionCalls.length, 0);
  check('W6  PRE-FIX: the stop was NOT migrated — still the original $508', pos.stopLoss, 508);
  check('W7  PRE-FIX: tp1_hit was never set', pos.tp1_hit, false);

  // The pre-fix catch block's re-protect: a stop at pos.stopLoss, i.e. $508 again.
  await ex.cancelOrderById(pos.brokerStopOrderId);
  const rp = await ex.placeStop(pos, pos.shares_remaining, pos.stopLoss, 'restop');
  check('W8  PRE-FIX: the re-protect put the stop back at $508, NOT at break-even',
    parseFloat(client.st.submitted.find(o => o.id === rp.stopOrderId).stop_price), 508);
  ok('W9  PRE-FIX: the re-placed id is `-restop-<ts>`, which findOpenOrder\'s /-stop(-\\d+)?$/ CANNOT see — this is why the churn alternated',
    /-restop-\d+$/.test(client.st.submitted.find(o => o.id === rp.stopOrderId).client_order_id) &&
    !/-stop(-\d+)?$/.test(client.st.submitted.find(o => o.id === rp.stopOrderId).client_order_id));
}

// W10: the churn, measured. Four pre-fix cycles = four cancels + four re-places.
{
  const client = makeMockClient({ open: [CAT_STOP()] });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = CAT();
  for (let cycle = 0; cycle < 4; cycle++) {
    try { await ex.closePartial(pos, preFixTp1Shares(pos.shares_total), 'tp1'); } catch (_) { /* expected */ }
    await ex.cancelOrderById(pos.brokerStopOrderId);
    // 2ms so `placeStop`'s `Date.now()` client_order_id differs per cycle. Real
    // cycles are ~15 MINUTES apart; this is the v2.6.0-documented residual risk #1
    // (placeStop ids are not deterministic) showing up as a test artifact.
    await new Promise(r => setTimeout(r, 2));
    const rp = await ex.placeStop(pos, pos.shares_remaining, pos.stopLoss, 'restop');
    pos.brokerStopOrderId = rp.stopOrderId;
  }
  check('W10 PRE-FIX: 4 cycles produced 4 cancels + 4 replacements (the live 18 Dec churn)',
    [client.st.cancelled.length, client.st.submitted.length], [4, 4]);
  check('W11 PRE-FIX: after all that churn the stop is STILL $508, never break-even',
    [...new Set(client.st.submitted.map(o => parseFloat(o.stop_price)))], [508]);
  check('W12 PRE-FIX: and the position is STILL unprotected above entry $548.38 (BE would be 548.39)',
    pos.stopLoss < 548.38, true);
}

// W13: the live data witness — the committed log really does carry that string.
{
  const log = JSON.parse(fs.readFileSync(path.join(SID_DIR, 'sid-log.json'), 'utf8'));
  const rows = (Array.isArray(log) ? log : []).filter(e => e && e.kind === 'tp1_close_fail' && e.symbol === 'CAT');
  ok('W13 the committed sid-log.json carries the CAT tp1_close_fail rows', rows.length >= 4);
  ok('W14 ...with exactly the error string reproduced above',
    rows.every(r => r.error === LIVE_ERROR));
  ok('W15 ...all dated 2026-12-18, i.e. one trading day of repeats',
    rows.every(r => String(r.timestamp).startsWith('2026-12-18')));
}
// W16: the live position record really is unhalvable, per the shipped gate.
ok('W16 the shipped gate flags the REAL CAT record as unhalvable', shouldSkipTp1AsUnhalvable(CAT()) === true);

// ═══════════════════════════════════════════════════════════════════════════
section('A. tp1SplitFor — the ONE place a TP1 quantity is computed');

check('A1  1 share  -> unusable, qty 0, runner = the full 1',
  tp1SplitFor(1), { sharesTotal: 1, qty: 0, runnerShares: 1, usable: false, reason: 'rounds_to_zero' });
check('A2  2 shares -> THE BOUNDARY: qty 1, runner 1, usable',
  tp1SplitFor(2), { sharesTotal: 2, qty: 1, runnerShares: 1, usable: true, reason: null });
check('A3  3 shares -> qty 1, runner 2',
  tp1SplitFor(3), { sharesTotal: 3, qty: 1, runnerShares: 2, usable: true, reason: null });
check('A4  4 shares -> qty 2, runner 2', [tp1SplitFor(4).qty, tp1SplitFor(4).runnerShares], [2, 2]);
check('A5  23 shares -> qty 11, runner 12 (the real PYPL TP1, unchanged)',
  [tp1SplitFor(23).qty, tp1SplitFor(23).runnerShares], [11, 12]);
check('A6  0 shares -> unusable, reason no_shares', tp1SplitFor(0).reason, 'no_shares');
check('A7  a portion of 1.0 -> qty would BE the whole position -> unusable',
  tp1SplitFor(4, 1.0), { sharesTotal: 4, qty: 0, runnerShares: 4, usable: false, reason: 'rounds_to_whole_position' });
check('A8  a portion of 0.99 on 2 shares -> qty 1 (< total) -> still usable', tp1SplitFor(2, 0.99).qty, 1);
check('A9  garbage input is treated as no shares', tp1SplitFor(undefined).usable, false);
check('A10 a fractional share count floors', tp1SplitFor(5.9).sharesTotal, 5);
ok('A11 INVARIANT over 1..200 shares: qty + runnerShares === sharesTotal, ALWAYS',
  Array.from({ length: 200 }, (_, i) => i + 1).every(n => {
    const s = tp1SplitFor(n); return s.qty + s.runnerShares === s.sharesTotal;
  }));
ok('A12 INVARIANT: a usable qty is >= 1 AND strictly < sharesTotal, for every size',
  Array.from({ length: 200 }, (_, i) => i + 1).every(n => {
    const s = tp1SplitFor(n); return !s.usable || (s.qty >= 1 && s.qty < s.sharesTotal);
  }));
ok('A13 INVARIANT: exactly ONE size (1 share) is unhalvable at the canon 50%',
  Array.from({ length: 200 }, (_, i) => i + 1).filter(n => !tp1SplitFor(n).usable).join(',') === '1');
ok('A14 an unusable split NEVER proposes selling anything',
  [0, 1].every(n => tp1SplitFor(n).qty === 0) && tp1SplitFor(4, 1.0).qty === 0);
check('A15 manual-trade.js uses the SAME helper, so it can never disagree with the bot',
  /import \{ tp1SplitFor \} from '\.\/bot-sid\.js'/.test(manualSrc) &&
  /const tp1Split\s*=\s*tp1SplitFor\(shares\)/.test(manualSrc) &&
  !/Math\.floor\(shares \/ 2\)/.test(strip(manualSrc)), true);
ok('A15b manual-trade.js still FAILS FAST on an unsplittable size - correct for a human-driven one-shot that writes NO managed position',
  /if [(]!tp1Split[.]usable[)] bail[(]/.test(manualSrc));

// ═══════════════════════════════════════════════════════════════════════════
section('B. shouldSkipTp1AsUnhalvable — the gate');

ok('B1  1-share long  -> true',  shouldSkipTp1AsUnhalvable(CAT()));
ok('B2  1-share short -> true',  shouldSkipTp1AsUnhalvable(ONE_SHARE_SHORT()));
ok('B3  2-share long  -> FALSE (the boundary takes the normal TP1)', !shouldSkipTp1AsUnhalvable(TWO_SHARE()));
ok('B4  23-share long -> FALSE', !shouldSkipTp1AsUnhalvable({ ...CAT(), shares_total: 23, shares_remaining: 23 }));
ok('B5  SINGLE-FIRE: once tp1_skipped_unhalvable is stamped -> FALSE',
  !shouldSkipTp1AsUnhalvable({ ...CAT(), tp1_skipped_unhalvable: true }));
ok('B6  a position that already took a real TP1 -> FALSE',
  !shouldSkipTp1AsUnhalvable({ ...CAT(), tp1_hit: true }));
ok('B7  falls back to `shares` when shares_total is missing (legacy record)',
  shouldSkipTp1AsUnhalvable({ side: 'long', entry: 10, shares: 1 }));
ok('B8  null/undefined are safe', !shouldSkipTp1AsUnhalvable(null) && !shouldSkipTp1AsUnhalvable(undefined));

// ═══════════════════════════════════════════════════════════════════════════
section('C. breakEvenStopPrice — the SAME convention the normal TP1 path uses');

check('C1  CAT long 548.38 -> 548.39 (entry + 1c)', breakEvenStopPrice({ entry: 548.38, side: 'long' }), 548.39);
check('C2  IBM long 217.23 -> 217.24 (matches the LIVE closed record)',
  breakEvenStopPrice({ entry: 217.23, side: 'long' }), 217.24);
check('C3  PYPL long 41.395 -> 41.41 (the v2.2.5 write-up worked example, verbatim: round(41.395*100)=4140 -> 41.40 -> +1c long bias -> 41.41)',
  breakEvenStopPrice({ entry: 41.395, side: 'long' }), 41.41);
check('C4  short 60.675 -> 60.67 (entry - 1c after the cent rounding)',
  breakEvenStopPrice({ entry: 60.675, side: 'short' }), 60.67);
check('C5  short 300.00 -> 299.99', breakEvenStopPrice({ entry: 300.00, side: 'short' }), 299.99);
ok('C6  a long BE is ALWAYS above entry and a short BE ALWAYS below, over 500 prices',
  Array.from({ length: 500 }, (_, i) => 10 + i * 0.137).every(p =>
    breakEvenStopPrice({ entry: p, side: 'long' }) > p - 0.005 &&
    breakEvenStopPrice({ entry: p, side: 'short' }) < p + 0.005));
ok('C7  Branch A now CALLS the helper instead of duplicating the arithmetic',
  /const bePrice = breakEvenStopPrice\(pos\);/.test(codeSrc) &&
  (codeSrc.match(/Math\.round\(pos\.entry \* 100\)/g) || []).length === 1);

// ═══════════════════════════════════════════════════════════════════════════
section('D. THE NEW PATH, DRIVEN FOR REAL (real executor + mock broker)');

// D1-D14: the CAT case, market OPEN.
{
  resetState();
  const csvBefore = readSb('trades-sid.csv');
  const acctBefore = readSb('sid-account.json');
  const client = makeMockClient({ open: [CAT_STOP()] });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = CAT();
  const res = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-18', rsi: 50.3 });

  check('D1  migrated', res.migrated, true);
  check('D2  SOLD NOTHING — no close-by-qty ever submitted', client.st.closePositionCalls.length, 0);
  ok('D3  SOLD NOTHING — the only order submitted is a STOP',
    client.st.submitted.length === 1 && client.st.submitted[0].type === 'stop');
  check('D4  the old resting stop was cancelled BY ITS TRACKED ID first',
    client.st.cancelled[0], '51e558cd-d2ee-43d2-91dd-144454618bb5');
  const placed = client.st.submitted[0];
  check('D5  the new stop is the FULL size (1 sh), not a half', parseInt(placed.qty, 10), 1);
  check('D6  ...at break-even $548.39', parseFloat(placed.stop_price), 548.39);
  check('D7  ...GTC, sell side (long position)', [placed.time_in_force, placed.side], ['gtc', 'sell']);
  check('D8  shares_remaining is UNCHANGED at the full size', pos.shares_remaining, 1);
  check('D9  NOTHING booked: tp1_shares 0, tp1_pnl 0, tp1_price null',
    [pos.tp1_shares, pos.tp1_pnl, pos.tp1_price], [0, 0, null]);
  check('D10 provenance a human can read',
    [pos.tp1_skipped_unhalvable, pos.tp1_reason, pos.tp1_skipped_reason, pos.tp1_pnl_source],
    [true, 'rsi50_unhalvable', 'rounds_to_zero', 'none']);
  check('D11 tp1_hit set (routes to Branch B so TP2 SMA50/200 can fire)', pos.tp1_hit, true);
  check('D12 stopLoss migrated 508 -> 548.39, orig_stop preserved', [pos.stopLoss, pos.orig_stop], [548.39, 508]);
  check('D13 the tracked broker stop id now points at the BE order', pos.brokerStopOrderId, placed.id);
  check('D14 NO trades-sid.csv row was written (there was no fill)', readSb('trades-sid.csv'), csvBefore);
  check('D15 NO closed record was written', readJson('closed-positions-sid.json').length, 0);
  check('D16 the ledger file was not touched at all', readSb('sid-account.json'), acctBefore);
  const logRows = readJson('sid-log.json').filter(e => e.kind === 'tp1_skipped_unhalvable');
  check('D17 one sid-log row, carrying the whole story', logRows.length, 1);
  check('D18 ...with shares_sold 0 and pnl_booked 0 stated explicitly',
    [logRows[0].shares_sold, logRows[0].pnl_booked, logRows[0].symbol, logRows[0].bePrice, logRows[0].origStop],
    [0, 0, 'CAT', 548.39, 508]);

  // D19-D21: THE NEXT CYCLE. The whole point: it must not retry.
  ok('D19 NEXT CYCLE: the gate now refuses to fire again', !shouldSkipTp1AsUnhalvable(pos));
  const submittedAfterFirst = client.st.submitted.length;
  const cancelledAfterFirst = client.st.cancelled.length;
  // Respecting the caller's gate, nothing further runs. Prove no churn is possible
  // even if something DID call it again: the stop is already at BE, so it adopts.
  const res2 = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-21', rsi: 51.0 });
  check('D20 NEXT CYCLE: a re-entrant call ADOPTS the resting BE stop — zero new orders',
    [client.st.submitted.length, client.st.cancelled.length, res2.migrated],
    [submittedAfterFirst, cancelledAfterFirst, true]);
  check('D21 NEXT CYCLE: THE CHURN IS DEAD — 1 cancel + 1 place in total, forever',
    [client.st.cancelled.length, client.st.submitted.length], [1, 1]);
}

// D22-D26: the 1-share SHORT.
{
  resetState();
  const client = makeMockClient({ open: [SHORT_STOP()] });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = ONE_SHARE_SHORT();
  const res = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-18', rsi: 49.4 });
  const placed = client.st.submitted[0];
  check('D22 SHORT: migrated, nothing sold', [res.migrated, client.st.closePositionCalls.length], [true, 0]);
  check('D23 SHORT: BE is BELOW entry (60.675 -> 60.67)', parseFloat(placed.stop_price), 60.67);
  check('D24 SHORT: the stop is a BUY to cover, full size', [placed.side, parseInt(placed.qty, 10)], ['buy', 1]);
  check('D25 SHORT: nothing booked', [pos.tp1_pnl, pos.tp1_shares, pos.shares_remaining], [0, 0, 1]);
  check('D26 SHORT: stopLoss migrated 66 -> 60.67', pos.stopLoss, 60.67);
}

// D27-D29: market CLOSED. There is no sale to queue, so the de-risk happens NOW.
{
  resetState();
  const client = makeMockClient({ open: [CAT_STOP()] });
  const ex = makeExecutor(client, { isOpen: false });
  const pos = CAT();
  const res = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-18', rsi: 50.3 });
  check('D27 MARKET CLOSED: the BE migration still happens (no sale to queue)',
    [res.migrated, pos.stopLoss], [true, 548.39]);
  check('D28 MARKET CLOSED: still nothing sold', client.st.closePositionCalls.length, 0);
  ok('D29 placeStop has no market-hours guard, which is what makes D27 true',
    /async placeStop\(localPos, qty, stopPrice, tag = 'stop'\) \{\s*\n\s*if \(!\(qty > 0\)\)/.test(execSrc));
}

// D30-D34: the BE placement FAILS. Never leave it naked; don't stamp; alert once.
{
  resetState();
  const client = makeMockClient({ open: [CAT_STOP()], rejectStop: true });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = CAT();
  const res = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-18', rsi: 50.3 });
  check('D30 FAILURE: reports migrated:false', res.migrated, false);
  check('D31 FAILURE: the flag is NOT stamped, so it retries next cycle',
    [pos.tp1_skipped_unhalvable, pos.tp1_hit], [undefined, false]);
  const restop = client.st.submitted.find(o => /-restop-/.test(o.client_order_id || ''));
  check('D32 FAILURE: RE-PROTECTED at the ORIGINAL stop $508 — never naked',
    restop ? parseFloat(restop.stop_price) : null, 508);
  check('D33 FAILURE: stopLoss was NOT moved', pos.stopLoss, 508);
  check('D34 FAILURE: logged as tp1_unhalvable_be_fail',
    readJson('sid-log.json').filter(e => e.kind === 'tp1_unhalvable_be_fail').length, 1);
  check('D35 FAILURE: the attempt counter is 1, and the alert is gated on === 1 (no per-cycle spam)',
    [pos.tp1_unhalvable_attempts, /tp1_unhalvable_attempts === 1/.test(codeSrc)], [1, true]);
  const res2 = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-21', rsi: 50.3 });
  check('D36 FAILURE: a second failure increments the counter but sends NO second alert',
    [res2.migrated, pos.tp1_unhalvable_attempts], [false, 2]);
}

// D37-D39: dry-run / no executor (the bot runs with executor=null in dry_run).
{
  resetState();
  const pos = CAT();
  const res = await skipTp1MigrateToBreakEven({ pos, executor: null, triggerDate: '2026-12-18', rsi: 50.3 });
  check('D37 DRY RUN: stamps the state without any broker call', [res.migrated, pos.stopLoss], [true, 548.39]);
  check('D38 DRY RUN: still books nothing', [pos.tp1_pnl, pos.tp1_shares], [0, 0]);
  check('D39 DRY RUN: still writes no CSV row', readSb('trades-sid.csv'), TRADES_HEADER + '\n');
}

// D40-D42: idempotent adoption when a BE stop is already resting (crash recovery).
{
  resetState();
  const already = { id: 'already-be', symbol: 'CAT', status: 'open', side: 'sell', qty: '1',
                    type: 'stop', stop_price: '548.39', time_in_force: 'gtc',
                    client_order_id: 'SID-CAT-20261118-long-stop-1797700000000' };
  const client = makeMockClient({ open: [already] });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = { ...CAT(), brokerStopOrderId: 'already-be' };
  const res = await skipTp1MigrateToBreakEven({ pos, executor: ex, triggerDate: '2026-12-18', rsi: 50.3 });
  check('D40 ADOPT: an existing full-size BE stop is adopted, not re-placed',
    [res.migrated, client.st.submitted.length, client.st.cancelled.length], [true, 0, 0]);
  check('D41 ADOPT: the state is stamped anyway (the flag is what stops the retry)',
    [pos.tp1_skipped_unhalvable, pos.stopLoss], [true, 548.39]);
  check('D42 ADOPT: it keeps pointing at the order that already exists', pos.brokerStopOrderId, 'already-be');
}

// ═══════════════════════════════════════════════════════════════════════════
section('E. THE BOUNDARY — 2 shares still takes a NORMAL TP1 (nothing regressed)');

{
  resetState();
  const client = makeMockClient({ open: [TWO_SHARE_STOP()] });
  const ex = makeExecutor(client, { isOpen: true });
  const pos = TWO_SHARE();
  const split = tp1SplitFor(pos.shares_total);
  check('E1  the split is usable: 1 of 2', [split.usable, split.qty, split.runnerShares], [true, 1, 1]);
  ok('E2  the unhalvable gate does NOT claim it', !shouldSkipTp1AsUnhalvable(pos));
  // Cancel-first, exactly as Branch A does, then the REAL partial close.
  await ex.cancelOrderById(pos.brokerStopOrderId);
  await ex.cancelAllOpenOrders(pos.symbol);
  await ex.waitForNoOpenOrders(pos.symbol);
  let err = null, resClose = null;
  try { resClose = await ex.closePartial(pos, split.qty, 'V2.1 TP1'); } catch (e) { err = e; }
  check('E3  closePartial ACCEPTS 1 of 2 — no "qty >= total" refusal', [err, resClose && resClose.qty], [null, 1]);
  check('E4  the broker was asked to close exactly 1 share of GE',
    client.st.closePositionCalls, [{ symbol: 'GE', qty: 1 }]);
  // ...and the BE stop then goes on the RUNNER only (1 share), per v2.2.5.
  const rp = await ex.placeStop(pos, split.runnerShares, breakEvenStopPrice(pos), 'stop');
  const placed = client.st.submitted.find(o => o.id === rp.stopOrderId);
  check('E5  the BE stop covers the RUNNER half only', parseInt(placed.qty, 10), 1);
  check('E6  ...at entry + 1c', parseFloat(placed.stop_price), 300.01);
}
check('E7  3 shares: TP1 1, runner 2 — still a normal halving', tp1SplitFor(3).usable, true);
{
  // A 1-share position is the ONLY one the executor would refuse at 50%.
  const refused = [];
  for (let n = 1; n <= 40; n++) {
    const q = tp1SplitFor(n).qty;
    if (q >= n || q < 1) refused.push(n);
  }
  check('E8  over 1..40 shares, exactly ONE size yields an unusable TP1 qty', refused, [1]);
}

// ═══════════════════════════════════════════════════════════════════════════
section('F. ACCOUNTING — a skipped TP1 can never book a phantom half');

{
  resetState();
  const skipped = { ...CAT(), tp1_hit: true, tp1_pnl: 0, tp1_shares: 0, tp1_skipped_unhalvable: true };
  check('F1  deriveLedger ignores a skipped-TP1 position',
    deriveLedger('paper', { closed: [], open: [skipped] }).realizedPnl, 0);
  // Plant a NON-ZERO tp1_pnl: the explicit guard must still refuse it. (This is the
  // test that proves the guard exists rather than the arithmetic merely being 0.)
  const poisoned = { ...skipped, tp1_pnl: 999.99 };
  check('F2  ...and refuses even a planted non-zero tp1_pnl (the guard is explicit, not incidental)',
    deriveLedger('paper', { closed: [], open: [poisoned] }).realizedPnl, 0);
  check('F3  a REAL banked TP1 still compounds into the ledger (v2.4.1 behaviour preserved)',
    deriveLedger('paper', { closed: [], open: [{ ...CAT(), tp1_hit: true, tp1_pnl: 40.56 }] }).realizedPnl, 40.56);
  ok('F4  deriveLedger carries the explicit guard',
    /if \(r\.tp1_skipped_unhalvable === true\) return s;/.test(codeSrc));
  ok('F5  recordExternalClose refuses to carry a skipped leg',
    /pos\.tp1_skipped_unhalvable !== true && !tp1AlreadyBooked/.test(codeSrc));
}

// F6-F12: a TP2 full close on an unhalvable position = a correct SINGLE-LEG record.
{
  resetState();
  const pos = {
    ...CAT(), tp1_hit: true, tp1_date: '2026-12-18', tp1_price: null, tp1_shares: 0,
    tp1_pnl: 0, tp1_reason: 'rsi50_unhalvable', tp1_rsi: 50.3, tp1_pnl_source: 'none',
    tp1_skipped_unhalvable: true, tp1_skipped_reason: 'rounds_to_zero',
    shares_remaining: 1, stopLoss: 548.39,
    pending_exit: {
      order_id: 'tp2-order-1', client_order_id: 'SID-CAT-tp2-20261222', time_in_force: 'opg',
      status: 'queued', reason: 'tp2_sma50_touch', kind: 'full', shares: 1,
      queued_at: '2026-12-21T22:10:00Z', attempt: 1,
      booking: { trigger_date: '2026-12-21', trigger_rsi: 55.2, estimate_price: 617.42,
                 tp2_reason: 'sma50_touch', exit_level: 'sma50_touch', exit_strategy: 'v2.1-tp1+tp2' },
    },
  };
  const filled = {
    id: 'tp2-order-1', symbol: 'CAT', side: 'sell', status: 'filled', qty: '1',
    filled_qty: '1', filled_avg_price: '617.420000', type: 'market',
    client_order_id: 'SID-CAT-tp2-20261222', filled_at: '2026-12-22T14:30:05Z',
  };
  const client = makeMockClient({ open: [], activities: [] });
  client.st.byId.set('tp2-order-1', filled);
  const ex = makeExecutor(client, { isOpen: true });
  // bookQueuedExitFill pushes into the array it is GIVEN (its caller persists it),
  // and resolves the price via weightedFillPrice(order) — so pass the real shapes.
  const closedArr = [];
  const stayedOpen = await bookQueuedExitFill({
    pos, order: filled, filledQty: 1, executor: ex,
    closedPositions: closedArr, openPeers: [],
  });
  const closed = closedArr;
  check('F6  the position is fully closed by the TP2', [stayedOpen, closed.length], [false, 1]);
  const rec = closed[0];
  const expected = realisedPnlFor('long', 548.38, 617.42, 1);
  check('F7  SINGLE LEG: total_pnl is the one real leg only', rec.total_pnl, expected);
  check('F8  ...and tp2_shares is the FULL position, not a half', rec.tp2_shares, 1);
  check('F9  ...with no phantom TP1 leg carried', [rec.tp1_pnl, rec.tp1_shares, rec.tp1_pnl_included], [0, 0, undefined]);
  check('F10 the provenance follows the REAL TP2 fill, not the phantom TP1 source',
    rec.pnl_source, 'alpaca_fill');
  check('F11 the record still says plainly that TP1 was skipped, not taken',
    [rec.tp1_skipped_unhalvable, rec.tp1_reason], [true, 'rsi50_unhalvable']);
  check('F12 it books as a WIN on the single leg', [rec.outcome, rec.realizedPnl], ['WIN', expected]);
}

// F13-F16: the same via recordExternalClose (the BE stop filling at the broker).
{
  resetState();
  const pos = {
    ...CAT(), tp1_hit: true, tp1_pnl: 0, tp1_shares: 0, tp1_skipped_unhalvable: true,
    tp1_pnl_source: 'none', shares_remaining: 1, stopLoss: 548.39,
  };
  const client = makeMockClient({});
  client.listOrders = async () => ([{
    id: 'be-stop-fill', symbol: 'CAT', side: 'sell', status: 'filled', qty: '1',
    filled_qty: '1', filled_avg_price: '548.39', type: 'stop',
    client_order_id: 'SID-CAT-20261118-long-stop-1797616889616',
    filled_at: '2026-12-22T15:00:00Z', submitted_at: '2026-12-18T18:01:29Z',
  }]);
  await recordExternalClose({
    pos, sharesClosed: 1, alpacaClient: client, reasonKind: 'external_full_close', isFullClose: true,
  });
  const closed = readJson('closed-positions-sid.json');
  check('F13 one closed record', closed.length, 1);
  check('F14 total_pnl = the single leg (+0.01), with NO TP1 leg carried',
    [closed[0].total_pnl, closed[0].tp1_pnl_included], [0.01, undefined]);
  check('F15 exit_shares is the FULL position', closed[0].exit_shares, 1);
  check('F16 and the trade is break-even-positive, exactly as the BE stop promises',
    closed[0].total_pnl > 0, true);
}

// ═══════════════════════════════════════════════════════════════════════════
section('X. WIRING on the live source (checkPositions is not drivable without network)');

ok('X1  Branch A computes the unhalvable gate from the hoisted rsi50Hit',
  /const unhalvableTp1Due = CONFIG\.useDynamicTp && rsi50Hit && shouldSkipTp1AsUnhalvable\(pos\);/.test(codeSrc));
ok('X2  ...and calls the handler BEFORE any partial close',
  codeSrc.indexOf('await skipTp1MigrateToBreakEven(') < codeSrc.indexOf('await executor.closePartial(pos, tp1Shares'));
ok('X3  ...and BEFORE the queue-for-open branch of the TP1 path (there is no sale to queue)',
  codeSrc.indexOf('await skipTp1MigrateToBreakEven(') < codeSrc.indexOf("reason: 'tp1_rsi50'"));
ok('X4  a failed migration pushes the position back to stillOpen and retries (never silently drops it)',
  /if \(!skip\.migrated\) \{[\s\S]{0,400}?stillOpen\.push\(pos\);[\s\S]{0,120}?break;/.test(codeSrc));
ok('X5  a SUCCESSFUL migration `continue`s, so TP2 can still fire later in the same scan',
  /skipTp1MigrateToBreakEven\([\s\S]{0,700}?continue;/.test(codeSrc));
ok('X6  the v2.2-SHORT routing lets ONLY the unhalvable case through',
  /if \(posIsV2_2 && pos\.side === 'short' && !unhalvableTp1Due\) continue;/.test(codeSrc));
check('X7  the pre-fix TP1 rounding `Math.max(1, Math.floor(<pos>.shares_total ...` is GONE',
  /Math\.max\(1, Math\.floor\((?:pos|livePos)\.shares_total/.test(codeSrc), false);
check('X7b ...while the UNRELATED share-count tolerance keeps its own Math.max(1, ...) ',
  /const tolerance = Math\.max\(1, Math\.floor\(expectedTp1Qty \* 0\.10\)\)/.test(codeSrc), true);
check('X8  all four TP1-quantity call sites now use the shared helper',
  (codeSrc.match(/tp1SplitFor\(/g) || []).length >= 5, true);
check('X9  CONFIG.tp1Portion is no longer multiplied out anywhere except inside the helper',
  (codeSrc.match(/\* CONFIG\.tp1Portion/g) || []).length, 0);
ok('X10 Branch B\'s combined provenance follows TP2 alone for a skipped TP1',
  /const combinedSource = pos\.tp1_skipped_unhalvable === true\s*\n\s*\? tp2PnlSource/.test(codeSrc));
ok('X11 bookQueuedExitFill got the same single-leg treatment',
  /const combinedSource = \(isTp2 && !tp1SkippedUnhalvable\)/.test(codeSrc));
ok('X12 the v2.2 TP1-fill DETECTION is gated off for an unhalvable position',
  /!livePos\.tp1_hit && liveSplit\.usable/.test(codeSrc));
check('X13 EXACT PIN: five cancel-first sweeps now exist (4 pre-v2.6.2 + the BE migration)',
  (realSrc.match(/await executor\.cancelAllOpenOrders\(pos\.symbol\)/g) || []).length, 5);
ok('X14 the BE migration cancels the TRACKED id first (the churn produced `-restop-<ts>`, which findOpenOrder cannot see)',
  /if \(pos\.brokerStopOrderId\) await executor\.cancelOrderById\(pos\.brokerStopOrderId\);[\s\S]{0,400}?waitForNoOpenOrders\(pos\.symbol\)/.test(codeSrc));
ok('X15 a dedicated, de-duped Telegram alert exists',
  /export async function alertTp1Unhalvable\(/.test(tgSrc) && /tg\.alertTp1Unhalvable\(/.test(codeSrc));
ok('X16 the alert says plainly that nothing was sold and the stop moved to BE',
  /Nothing was sold/.test(tgSrc) && /STOP MOVED TO BREAK-EVEN/.test(tgSrc));
check('X17 EXITS-ONLY: no entry-side code was touched (entryBudgetFor/countTodayEntries intact)',
  [typeof bot.entryBudgetFor, typeof bot.countTodayEntries], ['function', 'function']);
check('X18 the four exit paths still consult the queue gate',
  (realSrc.match(/if \(shouldQueueExitForOpen\(executor\)\)/g) || []).length, 4);

// ═══════════════════════════════════════════════════════════════════════════
section('S. Ship-check artifacts (docs follow the code)');

{
  const readme = fs.readFileSync(path.join(SID_DIR, 'SID-README.md'), 'utf8');
  ok('S1  README "Current version" says v2.6.2', /\*\*Current version:\*\* v2\.6\.2/.test(readme));
  ok('S2  README Version History has a v2.6.2 row', /\|\s*\*\*v2\.6\.2\*\*/.test(readme));
  const dash = fs.readFileSync(path.join(SID_DIR, 'sid-dashboard.js'), 'utf8');
  ok('S3  dashboard STRATEGY_VERSION = 2.6.2', /const STRATEGY_VERSION = '2\.6\.2';/.test(dash));
  check('S4  dashboard version markers bumped (banner / brand-sub / perf-note)',
    (dash.match(/V2\.6\.2/g) || []).length >= 3, true);
  ok('S5  the dashboard labels a skipped TP1 honestly, NOT as "BANKED"',
    /tp1_skipped_unhalvable/.test(dash));
  const updates = JSON.parse(fs.readFileSync(path.join(SID_DIR, 'strategy-updates.json'), 'utf8'));
  check('S6  strategy-updates.json has a new top entry, categorised FIX (it is a bug fix, per the root CLAUDE.md categories)',
    [updates[0].category, /V2\.6\.2/.test(updates[0].title)], ['fix', true]);
  check('S7  ...and the count badge (array length) incremented to 32', updates.length, 32);
  const root = fs.readFileSync(path.join(REPO_ROOT, 'CLAUDE.md'), 'utf8');
  ok('S8  root CLAUDE.md index row says v2.6.2', /v2\.6\.2/.test(root));
  const mem = fs.readFileSync(path.join(SID_DIR, 'CLAUDE.md'), 'utf8');
  ok('S9  SID/CLAUDE.md carries the v2.6.2 write-up', /v2\.6\.2/i.test(mem));
  ok('S10 ...including the exact live error string, so the next session can grep it',
    mem.includes('Partial qty 1 >= total 1'));
}

// ═══════════════════════════════════════════════════════════════════════════
section('M. Segregation + hygiene');

{
  const forbidden = ['bot-ironclad.js', 'bot.js', 'rules.json', 'rules-ironclad.json',
                     'railway-runner.js', 'railway.json', 'audit.js', 'monitor.js'];
  const touched = forbidden.filter(f => {
    try {
      const out = execFileSync('git', ['status', '--porcelain', '--', f],
        { cwd: REPO_ROOT, encoding: 'utf8' });
      return out.trim().length > 0;
    } catch (_) { return false; }
  });
  check('M1  no Ironclad / VWAP file is modified', touched, []);
  let mavenTouched = '';
  try {
    mavenTouched = execFileSync('git', ['status', '--porcelain', '--', 'maven', 'docs/maven'],
      { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  } catch (_) { /* dir may not exist in this worktree */ }
  check('M2  no Maven file is modified by this release', mavenTouched.includes('.js'), false);
  ok('M3  no credential value appears in the changed sources',
    ![realSrc, execSrc, tgSrc, manualSrc].some(s => /APCA-API-KEY-ID['"]?\s*[:=]\s*['"][A-Z0-9]{16,}/.test(s)));
}

// ═══════════════════════════════════════════════════════════════════════════
section('Z. Sandbox');

fs.rmSync(SANDBOX, { recursive: true, force: true });
ok('Z1  sandbox removed (no real state file was ever touched)', !fs.existsSync(SANDBOX));
{
  const live = JSON.parse(fs.readFileSync(path.join(SID_DIR, 'open-positions-sid.json'), 'utf8'));
  const cat = live.find(p => p.symbol === 'CAT');
  ok('Z2  the REAL CAT record on disk is untouched by this suite',
    cat && cat.tp1_hit === false && cat.stopLoss === 508 && cat.shares_remaining === 1 &&
    cat.tp1_skipped_unhalvable === undefined);
}

console.log('\n' + '='.repeat(60));
console.log(`RESULT: ${pass} passed, ${fail} failed, ${pass + fail} total`);
if (failures.length) { console.log('FAILURES:'); for (const f of failures) console.log('  - ' + f); }
console.log('='.repeat(60));
process.exit(fail === 0 ? 0 : 1);
