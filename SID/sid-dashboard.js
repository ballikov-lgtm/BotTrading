/**
 * sid-dashboard.js — Private SID-only dashboard generator
 *
 * Reads SID data files and writes a self-contained, futuristic-themed HTML
 * dashboard to docs/sid/index.html. Independent of the Ironclad/Perplexity
 * pipeline. Designed to be hosted on GitHub Pages (or anywhere static).
 *
 * Inputs (all optional — gracefully degrades if missing):
 *   SID/scanner-sid.json           — live watchlist + signals
 *   SID/closed-positions-sid.json  — historical trades
 *   SID/open-positions-sid.json    — currently open positions
 *   SID/asset-classification.json  — AUTO_TRADE / MONITOR tiers
 *   SID/backtest-report_rsi75_lo_rsi3_weekly.json — v1.4 backtest results
 *
 * Output:
 *   docs/sid/index.html (single file, inline CSS+JS, no external deps)
 *
 * Run:
 *   node SID/sid-dashboard.js
 *
 * Theme: cyberpunk neon — cyan + magenta + electric green on pure black.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT  = path.join(ROOT, 'docs', 'sid', 'index.html');

const STRATEGY_VERSION = '2.6.2';
// v2.4.1 (2026-07-18) = ACCOUNTING RECONCILE. NOT a signal-logic change: the headline
// LIVE net-P&L now reads the REAL Alpaca paper-account equity from
// alpaca-account-sid.json (reconciled to the broker's fills) instead of summing the
// internal records — labelled "Paper account (simulated)" so it's never mistaken for
// real cash. Under the hood the bot now books each close at the CONFIRMED Alpaca fill
// price (TP1/TP2/external) and re-derives the ledger from records (never a running
// counter → no phantom loss), paper/live segregated. NO canon rule change — the
// HEADLINE backtest below is UNCHANGED. Details below carried from —
// v2.4.0 (2026-07-17) = PDT-SAFE EXECUTION MODE. New opt-in execution mode, NOT a
// signal-logic change: adds SID_PDT_SAFE (default FALSE = the standard "PDT version"
// with real broker GTC stops for tight intraday fills). When SID_PDT_SAFE=true, the
// bot places NO broker order that can fire intraday same-day (no GTC stop, no resting
// short-TP1 limit) — positions are managed solely by the once-a-day poll, so no exit
// can land on the same calendar day as entry → cannot trigger the Pattern Day Trader
// rule (recommended for accounts under $25,000, which run on margin because SID shorts
// need it). Trade-off: exits deferred to the next day's open → ~few-% profit reduction
// vs the PDT version, and no intraday broker safety net. The fresh installer now asks
// the follower's funding size and picks the mode. NO canon rule change — the HEADLINE
// backtest below is UNCHANGED. Details below carried from —
// v2.3.0 (2026-07-17) = TELEGRAM YES/NO TRADE-APPROVAL FLOW. New capability, NOT a
// signal-logic change: the v2.2.4 short-approval gate now carries [Approve]/[Skip]
// inline buttons on its Telegram alert. Approve → a Cloudflare Worker (chat-id
// allowlist + webhook-secret header + least-privilege GitHub token) dispatches
// sid-approve-trade.yml → approve-trade.js enters the trade as a PROPERLY TRACKED
// bot position (full TP1/TP2 management), closing the old "untracked manual one-shot"
// gap. Bullish-asset shorts are queued to pending-approvals-sid.json; approvals may
// arrive days later so entry is at the CURRENT market price with a recomputed stop +
// 1% sizing and a logged proposed-vs-actual delta; aborts safely on an unknown/stale
// id. A shared buildEntryPositionRecord() factory is the single schema source of truth
// for BOTH entry paths. Fires on PAPER. NO canon rule change — the HEADLINE backtest
// below is UNCHANGED. Details below carried from —
// v2.2.6 (2026-07-17) = TP2 CANCEL-FIRST / RUNNER-HELD-SHARES FIX + CAP 3->5 + BITF
// DELIST REMOVAL. Exact twin of the v2.2.5 TP1 bug, on the TP2 branch: after TP1
// banks, the full-runner break-even GTC stop "holds" the runner shares, so the TP2
// full close (DELETE /v2/positions/SYM) got `insufficient qty available
// (available: 0)` every run (PYPL 12sh BE $41.41 4x, ADBE 2sh BE $200.79 2x,
// 2026-07-13->16). The TP2 trigger itself was LEGITIMATE (both runners rallied up
// through their SMA50). Fix: cancel the resting BE stop FIRST to release the runner
// shares -> close -> poll the fill; a rejected/unconfirmed close re-protects the
// runner + raises a LOUD tg.alertTp2CloseFailed alarm (tp2Hit not booked -> retry).
// Also: concurrent-position cap 3->5 (SID_MAX_POSITIONS); BITF removed from the
// universe (delisted, Alpaca HTTP 404 every run; AUTO-80 unchanged). A live-execution
// plumbing + config + universe-hygiene fix, NOT a signal-logic change. The HEADLINE
// backtest below is UNCHANGED. Details below carried from —
// v2.2.5 (2026-07-01) = TP1 CANCEL-FIRST / HELD-SHARES FIX + EXIT-TARGET READOUT.
// A live-execution plumbing + observability fix, NOT a signal-logic change. The
// long TP1 partial close was failing every run (PYPL, 5 days silent) because the
// full-size resting GTC stop "held" all shares, so the DELETE-by-qty partial got
// `insufficient qty available (available: 0)`. Fix: cancel the resting stop FIRST
// to release shares → partial close → poll the fill → re-place the BE stop on the
// runner only; a failed/unconfirmed close re-protects the full qty and raises a
// LOUD Telegram alarm. Short-side twin fixed: while TP1 is pending the resting
// stop reserves only the runner half so the resting TP1 limit can place, and the
// TP1 half is now an OCO (limit+stop). Dashboard: each open-position card now
// shows the dynamic EXIT TARGETS (TP1 RSI-50 status, TP2 SMA50/SMA200, stop/BE).
// The HEADLINE backtest below is UNCHANGED — no rule changed. Details below carried from —
// v2.2.4 (2026-07-01) = SHORT APPROVAL GATE. A LIVE execution-discipline overlay,
// NOT a signal-logic change: a mechanical SHORT on a long-term-bullish asset
// (price>SMA200 AND SMA50>SMA200) is no longer auto-fired — it is logged +
// Telegram-alerted for Alan to fire manually into the right level (e.g. a supply
// zone) via the manual one-shot flow. Motivated by UNH auto-shorting at $416.52
// on 2026-06-30, far below its 439-440 supply zone (v2.2.2's MANUAL-WATCH flag
// only flagged it post-entry; this gates it pre-entry). NO canon rule changed
// (RSI 30/70, MACD alignment, RSI-50 exit untouched). The HEADLINE backtest below
// is UNCHANGED — the v2.2.x backtests still fire these shorts mechanically, so
// LIVE performance will deliberately diverge from the pure backtest on this
// subset. Toggle: SID_SHORT_APPROVAL_GATE=false. Details below carried from —
// v2.2.3 (2026-06-28) = ENTRY OVERHAUL. Brought the live bot's entry back into
// line with the validated backtest (it had drifted loose) + an Alan refinement:
//   - 3-day arm timeout (was none — bot took stale signals like the ADBE entry
//     6 trading days after the oversold signal)
//   - RSI(3) extreme confirmation required to arm (was missing live)
//   - weekly SMA50/200 arm gate (was missing live; needs 5y of data — scan
//     fetch bumped 2y -> 5y so the gate actually applies)
//   - free-rearm LONGS / shorts-only 5-day re-arm cooldown (Alan: bullish names
//     V-recover, so longs re-arm fast; shorts wait out the recovery)
// Exit logic unchanged from the v2.2.1 HYBRID (close-based long TP1 / intraday
// short TP1, broker GTC stops, internal-ledger sizing) + the v2.2.2 MANUAL-WATCH flag.
// Backtest (tier1 80-ticker AUTO, 5y, fixed $200 risk):
//   280 trades, 73.9% WR, PF 3.19, +$31,426 — Pareto-dominates v2.2.1
//   (+$2,091, +0.50 PF, +2.9pp WR); short WR cleaned 62.9% -> 72.3%.
// Currently PAPER TRADING — switch to live after live paper performance
// crosses LIVE_TRADE_THRESHOLD (see below).

// Headline backtest numbers for V2.2.3 (used as default until enough live data)
const HEADLINE_BACKTEST_WR     = 73.9;   // v2.2.3 AUTO-tier 5y WR (matches what bot trades)
const HEADLINE_BACKTEST_PNL    = 31426;  // 5y net P&L at fixed $200 risk, AUTO tier
const HEADLINE_BACKTEST_TRADES = 280;    // AUTO-tier trade count for the same window
const HEADLINE_BACKTEST_WINS   = 207;    // 73.9% of 280
const HEADLINE_BACKTEST_LOSSES = 73;     // 280 - 207
const HEADLINE_BACKTEST_CAGR   = 35.76;  // carried from V2 baseline — v2.2.x CAGR not separately measured
const HEADLINE_MAX_DD          = 7.95;   // carried from V2 baseline — v2.2.x max DD not separately measured
const PAPER_TRADING_MODE       = true;   // Banner flag — flip to false after Alpaca live

// Performance pie/tiles default to BACKTEST data until live closed-trade count
// reaches this threshold, then auto-switch to LIVE. User can still toggle
// either direction at any time (persisted in localStorage).
const LIVE_TRADE_THRESHOLD = 10;

// ── Data loading (all optional) ──────────────────────────────────────────
function loadJSON(relPath, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8')); }
  catch { return fallback; }
}

const scanner        = loadJSON('SID/scanner-sid.json', null);
const closed         = loadJSON('SID/closed-positions-sid.json', []);
const open           = loadJSON('SID/open-positions-sid.json', []);
const classification = loadJSON('SID/asset-classification.json', null);
const backtest       = loadJSON('SID/backtest-report_rsi75_lo_rsi3_weekly.json', null);
const manualTrades   = loadJSON('SID/manual-trades-log.json', []);
const strategyUpdates = loadJSON('SID/strategy-updates.json', []);
// v2.4.1 — REAL Alpaca paper-account equity snapshot (written by reconcile-account.js
// / the per-close reconcile). The headline P&L reads THIS (source of truth) rather
// than summing the internal records, so the dashboard shows the actual paper account.
// Falls back to null → the LIVE tile falls back to the records-sum (never breaks).
const alpacaAccount  = loadJSON('SID/alpaca-account-sid.json', null);

// Normalize closed positions — sometimes array, sometimes object
const closedArr = Array.isArray(closed) ? closed : (Array.isArray(closed.positions) ? closed.positions : []);

// Normalize manual trades into the same shape as open-positions so they render
// alongside the bot's positions. Tagged with _manual so cards show a badge.
const manualTradesArr = Array.isArray(manualTrades) ? manualTrades : [];
const manualNormalized = manualTradesArr.map(t => ({
  id:               t.entry_order_id || `manual-${t.ticker}-${t.timestamp || ''}`,
  symbol:           t.ticker,
  side:             t.side,
  entry:            t.entry_fill_price,
  stopLoss:         t.sl_price,
  shares:           t.shares_total,
  shares_total:     t.shares_total,
  shares_remaining: t.shares_total,
  tp1_hit:          false,
  totalUsd:         (t.shares_total || 0) * (t.entry_fill_price || 0),
  riskUsd:          Math.abs((t.entry_fill_price || 0) - (t.sl_price || 0)) * (t.shares_total || 0),
  signalDate:       (t.timestamp || '').slice(0, 10),
  openDate:         (t.timestamp || '').slice(0, 10),
  openTime:         (t.timestamp || '').slice(11, 19),
  mode:             t.mode || 'paper',
  strategy:         'SID hybrid (manual)',
  _manual:          true,
  _tp1_price:       t.tp1_price,
  _note:            t.note,
}));

// Combine bot + manual trades into a single live-positions list, sorted by openDate desc
const allLivePositions = [...(open || []), ...manualNormalized].sort((a, b) => {
  return String(b.openDate || '').localeCompare(String(a.openDate || ''));
});

// ── Aggregations ─────────────────────────────────────────────────────────
function aggClosed(rows) {
  const wins = rows.filter(r => (r.realizedPnl ?? r.pnl ?? 0) > 0);
  const losses = rows.filter(r => (r.realizedPnl ?? r.pnl ?? 0) <= 0);
  const totalPnl = rows.reduce((s, r) => s + (r.realizedPnl ?? r.pnl ?? 0), 0);
  return {
    total: rows.length,
    wins: wins.length,
    losses: losses.length,
    winRate: rows.length ? (wins.length / rows.length * 100) : 0,
    netPnl: totalPnl,
  };
}

const liveStats = aggClosed(closedArr);

// ── LIVE headline P&L = REAL Alpaca paper equity (source of truth) ──────────
// The dashboard headline now shows the actual paper-account net P&L from
// alpaca-account-sid.json (reconciled to the broker's fills), NOT the internal
// records-sum. Falls back to the records-sum if the snapshot is missing so the
// dashboard never breaks. Labelled "Paper account (simulated)" so it's never
// mistaken for real cash — a separate "Live — real cash" panel comes later.
const hasAlpacaSnap  = alpacaAccount && Number.isFinite(alpacaAccount.netPnl);
const liveHeadlineNetPnl = hasAlpacaSnap ? alpacaAccount.netPnl : liveStats.netPnl;
const liveHeadlineEquity = hasAlpacaSnap ? alpacaAccount.equity : null;
const liveHeadlineBase   = hasAlpacaSnap ? (alpacaAccount.startingEquity || 100000) : null;
const liveHeadlineSource = hasAlpacaSnap ? 'Alpaca paper (real)' : 'records sum';

// ── v2.4.3: STALENESS GUARD on the Alpaca snapshot ──────────────────────────
// Until v2.4.3 the snapshot's only writer was `reconcile-account.js --write`
// (a manual workflow_dispatch). The bot never wrote it and this file only reads
// it, so the headline rendered a FROZEN 2026-07-17 equity as "current" for
// SEVEN WEEKS. v2.4.3 makes bot-sid.js refresh it every run — but a display
// that silently presents an old number as live is the actual hazard, so the
// tile now flags anything older than SNAPSHOT_STALE_DAYS instead of hiding it.
// The value is still shown (hiding it would be its own kind of lie); it is just
// unambiguously labelled STALE with its age, so nobody trades off a dead number.
const SNAPSHOT_STALE_DAYS = 2;
const snapAsOfMs   = hasAlpacaSnap ? Date.parse(alpacaAccount.asOf || '') : NaN;
const snapAgeDays  = Number.isFinite(snapAsOfMs) ? (Date.now() - snapAsOfMs) / 86400000 : null;
// No parsable asOf is treated as stale — an undateable snapshot can't be trusted as current.
const snapStale    = hasAlpacaSnap && (snapAgeDays === null || snapAgeDays > SNAPSHOT_STALE_DAYS);
const snapAsOfLabel = Number.isFinite(snapAsOfMs) ? new Date(snapAsOfMs).toISOString().slice(0, 10) : 'unknown date';
const snapAgeLabel  = snapAgeDays === null ? 'age unknown' : `${Math.floor(snapAgeDays)}d old`;
// Mode-aware label so a future LIVE snapshot is never captioned as paper money.
const snapModeLabel = String(alpacaAccount?.mode || 'paper').toLowerCase() === 'live'
  ? 'Live account (real cash)'
  : 'Paper account (simulated)';

// Classification breakdown
const byTier = classification?.tickers
  ? classification.tickers.reduce((acc, t) => {
      acc[t.tier] = acc[t.tier] || [];
      acc[t.tier].push(t);
      return acc;
    }, {})
  : { AUTO_TRADE: [], MONITOR: [], EXCLUDED: [], INSUFFICIENT_DATA: [] };

// Scanner signals
const liveSignals = scanner?.tickers
  ? scanner.tickers.filter(t =>
      t.status === 'SIGNAL_LONG' || t.status === 'SIGNAL_SHORT' ||
      t.status === 'OVERSOLD_WAIT_MACD' || t.status === 'OVERBOUGHT_WAIT_MACD'
    )
  : [];
const approaching = scanner?.tickers
  ? scanner.tickers.filter(t => t.status === 'APPROACHING_LONG' || t.status === 'APPROACHING_SHORT')
  : [];

// ── Helpers ──────────────────────────────────────────────────────────────
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmtUSD = n => (n >= 0 ? '+' : '-') + '$' + Math.abs(n).toFixed(2);
const fmtPct = n => n.toFixed(1) + '%';

// ── SVG donut chart ──────────────────────────────────────────────────────
// `centerLabel` is the big number printed in the middle (e.g. "69.5%").
// `centerSubtitle` is the small caption below it ("BACKTEST WR" / "LIVE WR").
function donutChart(segments, centerLabel, centerSubtitle = 'WIN RATE', size = 220) {
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.4;
  const inner = r * 0.62;
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  let offset = -Math.PI / 2;
  const arcs = segments.map(seg => {
    const angle = (seg.value / total) * Math.PI * 2;
    const x1 = cx + r * Math.cos(offset);
    const y1 = cy + r * Math.sin(offset);
    const x2 = cx + r * Math.cos(offset + angle);
    const y2 = cy + r * Math.sin(offset + angle);
    const x3 = cx + inner * Math.cos(offset + angle);
    const y3 = cy + inner * Math.sin(offset + angle);
    const x4 = cx + inner * Math.cos(offset);
    const y4 = cy + inner * Math.sin(offset);
    const large = angle > Math.PI ? 1 : 0;
    const d = `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${large} 0 ${x4} ${y4} Z`;
    offset += angle;
    return `<path d="${d}" fill="${seg.color}" stroke="#000" stroke-width="1.5" style="filter: drop-shadow(0 0 6px ${seg.color})"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" style="overflow:visible">
    ${arcs}
    <circle cx="${cx}" cy="${cy}" r="${inner - 2}" fill="#000"/>
    <text x="${cx}" y="${cy - 6}" text-anchor="middle" fill="#00ffff" font-family="Orbitron, monospace" font-size="20" font-weight="700" style="filter: drop-shadow(0 0 4px #00ffff)">${centerLabel}</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#888" font-family="Share Tech Mono, monospace" font-size="9">${centerSubtitle}</text>
  </svg>`;
}

// ── Render: live signals table ───────────────────────────────────────────
function renderSignalsTable(signals, title, emptyMsg) {
  if (!signals.length) {
    return `<div class="hud-empty">${emptyMsg}</div>`;
  }
  const rows = signals.slice(0, 12).map(t => {
    const isLong = (t.status || '').includes('LONG') || (t.direction || '').toUpperCase() === 'LONG';
    const isShort = (t.status || '').includes('SHORT') || (t.direction || '').toUpperCase() === 'SHORT';
    const color = isLong ? '#39ff14' : isShort ? '#ff1493' : '#00ffff';
    const arrow = isLong ? '▲' : isShort ? '▼' : '◆';
    const stateLabel = ({
      SIGNAL_LONG: 'SIGNAL LONG',
      SIGNAL_SHORT: 'SIGNAL SHORT',
      OVERSOLD_WAIT_MACD: 'OVERSOLD · WAITING MACD',
      OVERBOUGHT_WAIT_MACD: 'OVERBOUGHT · WAITING MACD',
      APPROACHING_LONG: 'APPROACHING LONG',
      APPROACHING_SHORT: 'APPROACHING SHORT',
    })[t.status] || t.status || 'UNKNOWN';
    const tierBadge = classification?.tickers?.find(c => c.symbol === t.symbol)?.tier;
    const tierColor = ({AUTO_TRADE: '#39ff14', MONITOR: '#ffaa00', EXCLUDED: '#666'})[tierBadge] || '#888';
    const tierLabel = tierBadge === 'AUTO_TRADE' ? 'AUTO' : tierBadge === 'MONITOR' ? 'MONITOR' : tierBadge === 'EXCLUDED' ? '—' : '·';
    return `<tr class="signal-row">
      <td class="sig-arrow" style="color:${color};text-shadow:0 0 8px ${color}">${arrow}</td>
      <td class="sig-symbol">${esc(t.symbol)}</td>
      <td class="sig-state" style="color:${color}">${stateLabel}</td>
      <td class="sig-rsi">${t.rsi != null ? t.rsi.toFixed(1) : '—'}</td>
      <td class="sig-price">$${t.lastClose != null ? t.lastClose.toFixed(2) : '—'}</td>
      <td class="sig-tier" style="color:${tierColor}">${tierLabel}</td>
    </tr>`;
  }).join('');
  return `<table class="signals-table">
    <thead><tr><th></th><th>SYMBOL</th><th>STATE</th><th>RSI</th><th>PRICE</th><th>TIER</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

// ── Render: open positions as cards with mini-chart ───────────────────
function renderOpenPositionsCards(rows) {
  if (!rows.length) {
    return `<div class="hud-empty">// NO OPEN POSITIONS // STANDING BY //</div>`;
  }
  const todayMs = Date.now();
  // Map of current prices from scanner data (if available)
  const scanPriceBySymbol = {};
  // Map of per-ticker exit-target indicators from the scanner (v2.2.5): daily
  // RSI(14), daily SMA50/SMA200 (TP2 runner exits), and the short RSI-50 target
  // price. Used to render each open position's dynamic exit targets.
  const scanIndBySymbol = {};
  if (scanner?.tickers) {
    for (const t of scanner.tickers) {
      if (!t.symbol) continue;
      if (t.lastClose != null) scanPriceBySymbol[t.symbol] = t.lastClose;
      scanIndBySymbol[t.symbol] = {
        rsi:         t.rsi ?? null,
        dailySma50:  t.dailySma50 ?? null,
        dailySma200: t.dailySma200 ?? null,
        rsi50Target: t.rsi50Target ?? null,
      };
    }
  }

  const cards = rows.map(r => {
    const isLong = (r.side || '').toLowerCase() === 'long';
    const sideColor = isLong ? '#39ff14' : '#ff1493';
    const sideArrow = isLong ? '▲' : '▼';
    const entry = r.entry ?? r.entryPrice ?? 0;
    const stop  = r.stopLoss ?? r.stop ?? 0;
    const current = scanPriceBySymbol[r.symbol] ?? entry;  // fallback to entry if no live price
    let daysOpen = '—';
    if (r.openDate) {
      const opened = new Date(r.openDate + 'T00:00:00Z').getTime();
      if (!Number.isNaN(opened)) daysOpen = String(Math.max(0, Math.floor((todayMs - opened) / (1000*60*60*24))));
    }

    // P&L % since entry
    const pnlPct = isLong
      ? ((current - entry) / entry) * 100
      : ((entry - current) / entry) * 100;
    const inProfit = pnlPct > 0;
    const pnlColor = inProfit ? '#39ff14' : (pnlPct < 0 ? '#ff0044' : '#888');

    // Distance to stop %
    const stopDistPct = isLong
      ? ((current - stop) / current) * 100
      : ((stop - current) / current) * 100;

    // Mini chart SVG showing entry · current · stop on a horizontal price band
    // For LONG: stop (left) → entry → upside (right)
    // For SHORT: stop (right, above) ← entry ← downside (left)
    // We normalize so the chart shows: 1.5R risk band centered around entry
    const risk = Math.abs(entry - stop);
    const target = isLong ? entry + risk * 3 : entry - risk * 3;  // 3R upside reference
    const minPrice = isLong ? stop : target;
    const maxPrice = isLong ? target : stop;
    const range = Math.max(maxPrice - minPrice, 0.001);
    const W = 280, H = 56;
    const padL = 12, padR = 12;
    const innerW = W - padL - padR;
    const xAt = (p) => padL + ((p - minPrice) / range) * innerW;
    const cy = H / 2;

    const xStop    = xAt(stop);
    const xEntry   = xAt(entry);
    const xCurrent = xAt(Math.max(minPrice, Math.min(maxPrice, current)));
    const xTarget  = xAt(target);

    const profitGrad = isLong
      ? `linear-gradient(90deg, rgba(255,0,68,0.4) 0%, rgba(255,0,68,0.4) ${(xEntry-padL)/innerW*100}%, rgba(57,255,20,0.3) ${(xEntry-padL)/innerW*100}%, rgba(57,255,20,0.05) 100%)`
      : `linear-gradient(90deg, rgba(57,255,20,0.05) 0%, rgba(57,255,20,0.3) ${(xEntry-padL)/innerW*100}%, rgba(255,0,68,0.4) ${(xEntry-padL)/innerW*100}%, rgba(255,0,68,0.4) 100%)`;

    const chartSvg = `
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" class="position-chart">
        <defs>
          <linearGradient id="grad-${esc(r.id)}" x1="0" y1="0" x2="1" y2="0">
            ${isLong
              ? `<stop offset="0%" stop-color="#ff0044" stop-opacity="0.45"/><stop offset="${(xEntry-padL)/innerW*100}%" stop-color="#ff0044" stop-opacity="0.45"/><stop offset="${(xEntry-padL)/innerW*100}%" stop-color="#39ff14" stop-opacity="0.3"/><stop offset="100%" stop-color="#39ff14" stop-opacity="0.05"/>`
              : `<stop offset="0%" stop-color="#39ff14" stop-opacity="0.05"/><stop offset="${(xEntry-padL)/innerW*100}%" stop-color="#39ff14" stop-opacity="0.3"/><stop offset="${(xEntry-padL)/innerW*100}%" stop-color="#ff0044" stop-opacity="0.45"/><stop offset="100%" stop-color="#ff0044" stop-opacity="0.45"/>`}
          </linearGradient>
        </defs>
        <!-- background band showing profit / loss zones -->
        <rect x="${padL}" y="${cy-6}" width="${innerW}" height="12" fill="url(#grad-${esc(r.id)})" rx="2"/>
        <!-- baseline -->
        <line x1="${padL}" y1="${cy}" x2="${W-padR}" y2="${cy}" stroke="#1a4040" stroke-width="0.5"/>
        <!-- stop marker -->
        <line x1="${xStop}" y1="${cy-10}" x2="${xStop}" y2="${cy+10}" stroke="#ff0044" stroke-width="2" stroke-dasharray="2,2" style="filter: drop-shadow(0 0 4px #ff0044)"/>
        <text x="${xStop}" y="${H-2}" text-anchor="middle" font-size="8" fill="#ff0044" font-family="Share Tech Mono, monospace">STOP</text>
        <!-- entry marker -->
        <line x1="${xEntry}" y1="${cy-12}" x2="${xEntry}" y2="${cy+12}" stroke="#00ffff" stroke-width="1.5" style="filter: drop-shadow(0 0 4px #00ffff)"/>
        <text x="${xEntry}" y="${H-2}" text-anchor="middle" font-size="8" fill="#00ffff" font-family="Share Tech Mono, monospace">ENTRY</text>
        <!-- current price pulsing dot -->
        <circle cx="${xCurrent}" cy="${cy}" r="5" fill="${pnlColor}" style="filter: drop-shadow(0 0 6px ${pnlColor})">
          <animate attributeName="r" values="5;6.5;5" dur="1.6s" repeatCount="indefinite"/>
        </circle>
        <text x="${xCurrent}" y="${cy-10}" text-anchor="middle" font-size="9" fill="${pnlColor}" font-family="Share Tech Mono, monospace" font-weight="700" style="filter: drop-shadow(0 0 4px ${pnlColor})">$${current.toFixed(2)}</text>
      </svg>`;

    const manualBadge = r._manual
      ? `<span class="pos-tag-manual" title="${esc(r._note || 'Manual hybrid trade')}">MANUAL · S&amp;D</span>`
      : '';
    // MANUAL-WATCH: short on a long-term-bullish asset — mechanical TP2 blind spot,
    // monitor support for a discretionary runner exit. Set by bot-sid.js.
    const watchBadge = r.manual_watch
      ? `<span class="pos-tag-watch" title="${esc(r.manual_watch_reason || 'Short on long-term-bullish asset — monitor support for the runner exit')}">👁 WATCH · S/R</span>`
      : '';
    const tp1Line = r._manual && r._tp1_price
      ? `<span>TP1 <strong>$${Number(r._tp1_price).toFixed(2)}</strong></span>`
      : '';

    // ── EXIT TARGETS readout (v2.2.5) ───────────────────────────────────────
    // Surfaces the DYNAMIC exit levels so they're always visible on the card:
    //   TP1  — the RSI-50 trigger: current daily RSI(14) vs 50 + tp1_hit status.
    //          Long fires at RSI ≥ 50 (daily close); short at RSI ≤ 50 (intraday
    //          touch) — for a short we also show the RSI-50 target PRICE.
    //   TP2  — the runner exits: daily SMA50 and SMA200 (price touch closes the
    //          remaining 50%).
    //   STOP/BE — the current stop (pre-TP1) or break-even (post-TP1).
    const ind = scanIndBySymbol[r.symbol] || {};
    const tp1Hit = !!r.tp1_hit;
    // v2.6.2: a position too small to halve takes NO TP1 sale - the stop is moved to
    // break-even instead. tp1_hit is set (it routes the position to the TP2 scan), so
    // without this the card would claim "BANKED" when nothing was ever sold.
    const tp1Skipped = r.tp1_skipped_unhalvable === true;
    const curRsi = ind.rsi;
    const rsiStr = curRsi != null ? Number(curRsi).toFixed(1) : '—';
    // RSI-vs-50 progress: long wants RSI up to 50, short wants RSI down to 50.
    const rsiReached = curRsi != null && (isLong ? curRsi >= 50 : curRsi <= 50);
    const tp1Color = tp1Skipped ? '#ffaa00' : tp1Hit ? '#00ffff' : (rsiReached ? '#39ff14' : '#ffaa00');
    const tp1Status = tp1Skipped
      ? 'N/A · TOO SMALL TO HALVE → STOP AT BE'
      : tp1Hit
      ? 'BANKED'
      : rsiReached
        ? 'RSI 50 REACHED'
        : `RSI ${rsiStr} → 50`;
    const shortTgt = (!isLong && !tp1Hit && ind.rsi50Target != null)
      ? ` @ $${Number(ind.rsi50Target).toFixed(2)}`
      : '';
    const sma50Str  = ind.dailySma50  != null ? `$${Number(ind.dailySma50).toFixed(2)}`  : '—';
    const sma200Str = ind.dailySma200 != null ? `$${Number(ind.dailySma200).toFixed(2)}` : '—';
    const stopLabel = tp1Hit ? 'BE STOP' : 'STOP';   // v2.6.2: a skipped TP1 also sits at BE
    const exitTargets = `
      <div class="pos-exits" title="Dynamic exit targets from the last scanner run (3×/day). TP1 = RSI(14) reaches 50 (long ≥50 close / short ≤50 touch). TP2 = price touches daily SMA50 or SMA200 (closes the runner). ${stopLabel} = current protective stop.">
        <div class="pos-exit-row">
          <span class="pos-exit-k" style="color:${tp1Color}">TP1 · RSI 50</span>
          <span class="pos-exit-v" style="color:${tp1Color}">${tp1Status}${shortTgt}</span>
        </div>
        <div class="pos-exit-row">
          <span class="pos-exit-k">TP2 · SMA50</span>
          <span class="pos-exit-v">${sma50Str}</span>
        </div>
        <div class="pos-exit-row">
          <span class="pos-exit-k">TP2 · SMA200</span>
          <span class="pos-exit-v">${sma200Str}</span>
        </div>
        <div class="pos-exit-row">
          <span class="pos-exit-k">${stopLabel}</span>
          <span class="pos-exit-v">$${stop.toFixed(2)}</span>
        </div>
      </div>`;

    return `<div class="position-card${r._manual ? ' position-card-manual' : ''}">
      <div class="pos-head">
        <div>
          <span class="pos-symbol">${esc(r.symbol || '—')}</span>
          <span class="pos-side" style="color:${sideColor};text-shadow:0 0 6px ${sideColor}">${sideArrow} ${(r.side || '?').toUpperCase()}</span>
          ${manualBadge}
          ${watchBadge}
        </div>
        <div class="pos-pnl" style="color:${pnlColor};text-shadow:0 0 8px ${pnlColor}">${inProfit ? '+' : ''}${pnlPct.toFixed(2)}%</div>
      </div>
      ${chartSvg}
      <div class="pos-meta">
        <span>ENTRY <strong>$${entry.toFixed(2)}</strong></span>
        <span>STOP <strong>$${stop.toFixed(2)}</strong></span>
        <span title="Snapshot from last scanner run (3×/day) — may lag real-time. Compare against your broker for live P&amp;L.">SNAPSHOT <strong>$${current.toFixed(2)}</strong></span>
        ${tp1Line}
        <span>QTY <strong>${r.shares ?? '—'}</strong></span>
        <span>RISK <strong>$${(r.riskUsd ?? 0).toFixed(2)}</strong></span>
        <span>TO STOP <strong>${stopDistPct.toFixed(1)}%</strong></span>
        <span>DAYS <strong>${daysOpen}</strong></span>
        <span>OPEN <strong>${esc(r.openDate || '—')}</strong></span>
      </div>
      ${exitTargets}
    </div>`;
  }).join('');

  return `<div class="position-grid">${cards}</div>`;
}

// ── Render: strategy updates / change log ────────────────────────────────
function renderStrategyUpdates(rows) {
  if (!Array.isArray(rows) || !rows.length) {
    return `<div class="hud-empty">// NO UPDATES LOGGED YET //</div>`;
  }
  const sorted = [...rows].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const catColor = {
    fix:     '#39ff14',  // green
    infra:   '#00ffff',  // cyan
    trade:   '#ff1493',  // magenta
    release: '#ffaa00',  // amber
  };
  const items = sorted.map(u => {
    const c = catColor[u.category] || '#888';
    return `<li class="update-item">
      <div class="update-meta">
        <span class="update-date">${esc(u.date || '')}</span>
        <span class="update-cat" style="color:${c};border-color:${c}">${esc((u.category || '?').toUpperCase())}</span>
      </div>
      <div class="update-title">${esc(u.title || '')}</div>
      <div class="update-summary">${esc(u.summary || '')}</div>
    </li>`;
  }).join('');
  return `<ul class="update-list">${items}</ul>`;
}

// ── Render: history rows ─────────────────────────────────────────────────
function renderHistoryTable(rows) {
  if (!rows.length) {
    return `<div class="hud-empty">// NO CLOSED TRADES YET // PAPER TRADING NOT INITIATED //</div>`;
  }
  const sorted = [...rows].sort((a, b) => new Date(b.closeDate || b.exitDate || 0) - new Date(a.closeDate || a.exitDate || 0));
  const body = sorted.slice(0, 50).map(r => {
    const pnl = r.realizedPnl ?? r.pnl ?? 0;
    const win = pnl > 0;
    const sideColor = (r.side === 'long' || r.side === 'LONG') ? '#39ff14' : '#ff1493';
    const pnlColor = win ? '#00ffff' : '#ff0044';
    return `<tr>
      <td>${esc(r.closeDate || r.exitDate || '—')}</td>
      <td class="sig-symbol">${esc(r.symbol || '—')}</td>
      <td style="color:${sideColor}">${(r.side || '?').toUpperCase()}</td>
      <td>$${(r.entryPrice ?? r.entry ?? 0).toFixed(2)}</td>
      <td>$${(r.exitPrice ?? r.exit ?? 0).toFixed(2)}</td>
      <td style="color:${pnlColor};text-shadow:0 0 6px ${pnlColor}">${fmtUSD(pnl)}</td>
      <td>${esc(r.exitReason || r.exit_reason || '—')}</td>
    </tr>`;
  }).join('');
  return `<table class="history-table">
    <thead><tr><th>DATE</th><th>SYMBOL</th><th>SIDE</th><th>ENTRY</th><th>EXIT</th><th>P&amp;L</th><th>REASON</th></tr></thead>
    <tbody>${body}</tbody>
  </table>`;
}

// ── Render: heatmap (recycled SVG style from earlier) ────────────────────
function renderHeatmap() {
  if (!scanner?.tickers?.length) {
    return `<div class="hud-empty">// SCANNER OFFLINE // RUN scan-sid.js TO REFRESH //</div>`;
  }
  // Render ALL tickers but tag EXCLUDED ones — CSS hides them by default,
  // a toggle button reveals them. This way the filter is reversible client-side.
  const excludedSet = new Set(
    (classification?.tickers || [])
      .filter(c => c.tier === 'EXCLUDED')
      .map(c => c.symbol)
  );
  const valid = scanner.tickers.filter(t => !t.error && t.rsi != null && t.score != null);
  if (!valid.length) {
    return `<div class="hud-empty">// NO ASSETS WITH DATA YET //</div>`;
  }
  // Geometry tuned for 113-ticker V2 universe (was 480 tall — too cramped).
  // Tickers cluster heavily in the top half (score 80-100), so we give the
  // upper region more room and apply a deterministic jitter so overlapping
  // dots become individually visible.
  const W = 900, H = 600, padL = 60, padR = 30, padT = 60, padB = 60;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const xOf = rsi => padL + (Math.max(0, Math.min(100, rsi)) / 100) * innerW;
  const yOfBase = score => padT + (1 - Math.max(0, Math.min(100, score)) / 100) * innerH;

  const tierColor = (sym) => {
    const tier = classification?.tickers?.find(c => c.symbol === sym)?.tier;
    return tier === 'AUTO_TRADE' ? '#39ff14'
         : tier === 'MONITOR'    ? '#ffaa00'
         : tier === 'EXCLUDED'   ? '#ff0044'
         : '#00ffff';
  };

  const grid = [0, 25, 50, 75, 100].map(v => `
    <line x1="${xOf(v)}" y1="${padT}" x2="${xOf(v)}" y2="${padT + innerH}" stroke="#0a4a4a" stroke-width="0.5" opacity="0.6"/>
    <line x1="${padL}" y1="${yOfBase(v)}" x2="${padL + innerW}" y2="${yOfBase(v)}" stroke="#0a4a4a" stroke-width="0.5" opacity="0.6"/>
  `).join('');

  const refLines = `
    <line x1="${xOf(30)}" y1="${padT}" x2="${xOf(30)}" y2="${padT + innerH}" stroke="#39ff14" stroke-width="1" stroke-dasharray="4,4" opacity="0.5" style="filter: drop-shadow(0 0 4px #39ff14)"/>
    <line x1="${xOf(75)}" y1="${padT}" x2="${xOf(75)}" y2="${padT + innerH}" stroke="#ff1493" stroke-width="1" stroke-dasharray="4,4" opacity="0.5" style="filter: drop-shadow(0 0 4px #ff1493)"/>
  `;

  // Collision-resolving jitter: sort by score, walk through and offset any
  // dot whose base position is within `minDist` of the previous one.
  // Deterministic so the layout is stable across builds.
  const minDist = 18;
  const placed = [];
  const positioned = valid
    .slice()
    .sort((a, b) => (b.score - a.score) || (a.rsi - b.rsi))
    .map(t => {
      const x = xOf(t.rsi);
      let y = yOfBase(t.score);
      // Find an open vertical slot if another dot is too close in (x,y) space
      let attempt = 0;
      while (attempt < 12 && placed.some(p => Math.hypot(p.x - x, p.y - y) < minDist)) {
        // Alternate above / below
        y = yOfBase(t.score) + (attempt % 2 === 0 ? 1 : -1) * (minDist * Math.ceil((attempt + 1) / 2));
        attempt++;
      }
      placed.push({ x, y });
      return { ...t, x, y };
    });

  const dots = positioned.map(t => {
    const { x, y } = t;
    const color = tierColor(t.symbol);
    const isSignal = (t.status || '').startsWith('SIGNAL');
    const r = isSignal ? 12 : 7;  // Smaller non-signal dots reduce overlap
    const isExcluded = excludedSet.has(t.symbol);
    const tierLabel = classification?.tickers?.find(c => c.symbol === t.symbol)?.tier || 'UNCLASSIFIED';
    return `<g class="heatmap-dot" data-tier="${tierLabel}">
      <circle cx="${x}" cy="${y}" r="${r}" fill="${color}" fill-opacity="${isExcluded ? '0.2' : '0.4'}" stroke="${color}" stroke-width="1.5" style="filter: drop-shadow(0 0 ${isExcluded ? '4' : '8'}px ${color})">
        <title>${t.symbol} · ${t.status} · ${tierLabel} · RSI ${t.rsi.toFixed(1)} · Score ${t.score}</title>
      </circle>
      <text x="${x}" y="${y + 3}" text-anchor="middle" fill="#fff" font-size="${isSignal ? 8 : 7}" font-family="Share Tech Mono, monospace" font-weight="700" pointer-events="none">${t.symbol}</text>
    </g>`;
  }).join('');

  const axesLabels = `
    <text x="${padL + innerW / 2}" y="${H - 12}" text-anchor="middle" fill="#00ffff" font-size="11" font-family="Orbitron, monospace" style="filter: drop-shadow(0 0 4px #00ffff)">RSI(14)</text>
    <text x="18" y="${padT + innerH/2}" text-anchor="middle" fill="#00ffff" font-size="11" font-family="Orbitron, monospace" transform="rotate(-90 18 ${padT + innerH/2})" style="filter: drop-shadow(0 0 4px #00ffff)">TRADABILITY SCORE</text>
    <text x="${xOf(15)}" y="${padT + 18}" text-anchor="middle" fill="#39ff14" font-size="10" font-family="Orbitron, monospace" style="filter: drop-shadow(0 0 4px #39ff14)">OVERSOLD ◀</text>
    <text x="${xOf(85)}" y="${padT + 18}" text-anchor="middle" fill="#ff1493" font-size="10" font-family="Orbitron, monospace" style="filter: drop-shadow(0 0 4px #ff1493)">▶ OVERBOUGHT</text>
  `;

  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;background:#000;border:1px solid #1a4040;border-radius:4px">
    ${grid}
    ${refLines}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + innerH}" stroke="#00ffff" stroke-width="1" opacity="0.6"/>
    <line x1="${padL}" y1="${padT + innerH}" x2="${padL + innerW}" y2="${padT + innerH}" stroke="#00ffff" stroke-width="1" opacity="0.6"/>
    ${axesLabels}
    ${dots}
  </svg>`;
}

// ── Stat tiles ──────────────────────────────────────────────────────────
function statTile(label, value, color, subtitle = '') {
  return `<div class="stat-tile" style="--accent:${color}">
    <div class="stat-label">${label}</div>
    <div class="stat-value">${value}</div>
    ${subtitle ? `<div class="stat-sub">${subtitle}</div>` : ''}
  </div>`;
}

// ── Pie segments (two views: BACKTEST + LIVE) ───────────────────────────
// Both segment sets are rendered into the HTML so a client-side toggle can
// switch between them without a workflow rebuild. The active view is chosen
// in JS based on (a) localStorage user preference, (b) LIVE_TRADE_THRESHOLD
// auto-switch when liveStats.total >= 10.

const backtestSegments = [
  { value: HEADLINE_BACKTEST_WINS,   color: '#39ff14', label: 'BACKTEST WINS' },
  { value: HEADLINE_BACKTEST_LOSSES, color: '#ff0044', label: 'BACKTEST LOSSES' },
];

const liveSegments = liveStats.total > 0
  ? [
      { value: liveStats.wins,   color: '#39ff14', label: 'LIVE WINS' },
      { value: liveStats.losses, color: '#ff0044', label: 'LIVE LOSSES' },
    ]
  : [{ value: 1, color: '#1a4040', label: 'NO LIVE TRADES YET' }];

// Default view: backtest until live closed-trade count >= LIVE_TRADE_THRESHOLD.
// The client-side toggle JS reads this initial setting and may override based
// on localStorage.
const DEFAULT_PERF_VIEW = liveStats.total >= LIVE_TRADE_THRESHOLD ? 'live' : 'backtest';

// ── Generated timestamp ─────────────────────────────────────────────────
const generated = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
const scanDate = scanner?.scanDate ? new Date(scanner.scanDate).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : 'no scan data';

// ── HTML ────────────────────────────────────────────────────────────────
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SID // v${STRATEGY_VERSION} TERMINAL</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;900&family=Share+Tech+Mono&family=Rajdhani:wght@400;600&display=swap" rel="stylesheet">
<style>
  :root {
    --bg: #000;
    --bg-panel: #050818;
    --cyan: #00ffff;
    --magenta: #ff00ff;
    --green: #39ff14;
    --pink: #ff1493;
    --red: #ff0044;
    --amber: #ffaa00;
    --border: #1a4040;
    --border-glow: #00ffff33;
    --text: #c8e8ff;
    --text-dim: #6080a0;
    --text-data: #e0f8ff;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }

  html, body {
    background: var(--bg);
    color: var(--text);
    font-family: 'Rajdhani', -apple-system, sans-serif;
    font-size: 14px;
    min-height: 100vh;
    overflow-x: hidden;
  }

  /* animated grid background */
  body::before {
    content: '';
    position: fixed;
    inset: 0;
    background:
      linear-gradient(rgba(0, 255, 255, 0.02) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0, 255, 255, 0.02) 1px, transparent 1px),
      radial-gradient(ellipse at 50% 0%, rgba(255, 0, 255, 0.08), transparent 60%),
      radial-gradient(ellipse at 100% 100%, rgba(0, 255, 255, 0.06), transparent 50%);
    background-size: 40px 40px, 40px 40px, auto, auto;
    pointer-events: none;
    z-index: 0;
  }

  /* scan lines */
  body::after {
    content: '';
    position: fixed;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      transparent 0px,
      transparent 2px,
      rgba(0, 255, 255, 0.015) 2px,
      rgba(0, 255, 255, 0.015) 4px
    );
    pointer-events: none;
    z-index: 1;
  }

  .container {
    position: relative;
    z-index: 2;
    max-width: 1400px;
    margin: 0 auto;
    padding: 24px 32px 48px;
  }

  /* ── HEADER ──────────────────────────────────────────── */
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 24px 28px;
    background: linear-gradient(180deg, rgba(0,255,255,0.04), transparent);
    border: 1px solid var(--border);
    border-radius: 4px;
    margin-bottom: 24px;
    position: relative;
  }
  header::before, header::after {
    content: '';
    position: absolute;
    width: 24px;
    height: 24px;
    border: 2px solid var(--cyan);
    box-shadow: 0 0 8px var(--cyan);
  }
  header::before { top: -1px; left: -1px; border-right: none; border-bottom: none; }
  header::after  { bottom: -1px; right: -1px; border-left: none; border-top: none; }

  .brand {
    font-family: 'Orbitron', sans-serif;
    font-size: 28px;
    font-weight: 900;
    letter-spacing: 4px;
    color: var(--cyan);
    text-shadow: 0 0 12px var(--cyan), 0 0 24px rgba(0,255,255,0.4);
  }
  .brand-sub {
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--magenta);
    letter-spacing: 2px;
    margin-top: 4px;
    text-shadow: 0 0 6px var(--magenta);
  }

  .live-status {
    display: flex;
    align-items: center;
    gap: 14px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 12px;
    color: var(--text-dim);
  }
  .live-dot {
    width: 10px; height: 10px;
    background: var(--green);
    border-radius: 50%;
    box-shadow: 0 0 10px var(--green), 0 0 20px var(--green);
    animation: pulse 1.6s ease-in-out infinite;
  }
  @keyframes pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.5; transform: scale(0.85); }
  }

  /* ── TABS ─────────────────────────────────────────────── */
  nav.tabs {
    display: flex;
    gap: 4px;
    margin-bottom: 20px;
    border-bottom: 1px solid var(--border);
  }
  .tab-btn {
    background: transparent;
    border: none;
    color: var(--text-dim);
    font-family: 'Orbitron', sans-serif;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 2px;
    padding: 14px 24px;
    cursor: pointer;
    position: relative;
    transition: color 0.2s;
  }
  .tab-btn:hover { color: var(--text); }
  .tab-btn.active {
    color: var(--cyan);
    text-shadow: 0 0 8px var(--cyan);
  }
  .tab-btn.active::after {
    content: '';
    position: absolute;
    bottom: -1px; left: 0; right: 0;
    height: 2px;
    background: var(--cyan);
    box-shadow: 0 0 12px var(--cyan), 0 0 20px var(--cyan);
  }
  .tab-pane { display: none; animation: fadein 0.3s ease; }
  .tab-pane.active { display: block; }
  @keyframes fadein { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

  /* ── PANELS ───────────────────────────────────────────── */
  .panel {
    background: var(--bg-panel);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 20px;
    margin-bottom: 20px;
    position: relative;
  }
  .panel::before, .panel::after {
    content: '';
    position: absolute;
    width: 14px;
    height: 14px;
    border: 1.5px solid var(--cyan);
    opacity: 0.6;
  }
  .panel::before { top: -1px; left: -1px; border-right: none; border-bottom: none; }
  .panel::after  { bottom: -1px; right: -1px; border-left: none; border-top: none; }

  .panel-title {
    font-family: 'Orbitron', sans-serif;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 3px;
    color: var(--cyan);
    margin-bottom: 14px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
    text-shadow: 0 0 6px rgba(0,255,255,0.4);
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .panel-title::before {
    content: '▸';
    color: var(--magenta);
    text-shadow: 0 0 6px var(--magenta);
  }

  /* ── STAT TILES ───────────────────────────────────────── */
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 14px;
    margin-bottom: 20px;
  }
  .stat-tile {
    background: var(--bg-panel);
    border: 1px solid var(--border);
    padding: 16px 18px;
    border-radius: 4px;
    position: relative;
    overflow: hidden;
  }
  .stat-tile::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(135deg, transparent 60%, var(--accent) 200%);
    opacity: 0.08;
    pointer-events: none;
  }
  .stat-label {
    font-family: 'Share Tech Mono', monospace;
    font-size: 10px;
    color: var(--text-dim);
    letter-spacing: 2px;
    margin-bottom: 6px;
  }
  .stat-value {
    font-family: 'Orbitron', sans-serif;
    font-size: 26px;
    font-weight: 700;
    color: var(--accent);
    text-shadow: 0 0 8px var(--accent);
    letter-spacing: 1px;
  }
  .stat-sub {
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--text-dim);
    margin-top: 4px;
  }

  /* ── TWO-COLUMN ───────────────────────────────────────── */
  .two-col {
    display: grid;
    grid-template-columns: 1fr 320px;
    gap: 20px;
  }
  @media (max-width: 900px) { .two-col { grid-template-columns: 1fr; } }

  /* ── TABLES ───────────────────────────────────────────── */
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: 'Share Tech Mono', monospace;
    font-size: 13px;
  }
  th {
    text-align: left;
    padding: 10px 12px;
    color: var(--text-dim);
    font-weight: 400;
    font-size: 10px;
    letter-spacing: 2px;
    border-bottom: 1px solid var(--border);
  }
  td {
    padding: 12px;
    border-bottom: 1px solid rgba(26, 64, 64, 0.4);
    color: var(--text-data);
  }
  tr.signal-row:hover, tr:hover td {
    background: rgba(0, 255, 255, 0.04);
  }
  .sig-arrow { font-size: 18px; width: 30px; }
  .sig-symbol { font-weight: 700; color: var(--cyan); letter-spacing: 1px; }
  .sig-state { font-size: 12px; letter-spacing: 1px; }
  .sig-rsi, .sig-price { font-variant-numeric: tabular-nums; }
  .sig-tier { font-size: 11px; letter-spacing: 1px; font-weight: 700; }

  .hud-empty {
    padding: 28px;
    text-align: center;
    color: var(--text-dim);
    font-family: 'Share Tech Mono', monospace;
    font-size: 12px;
    letter-spacing: 2px;
    border: 1px dashed var(--border);
    border-radius: 4px;
  }

  /* ── PERFORMANCE TOGGLE (BACKTEST / LIVE) ─────────────── */
  /* Lives in its OWN row below the panel title so it always has room
     on narrow mobile columns. Previously it sat inline in .panel-title
     which clipped on the right edge — see lessons in SID/CLAUDE.md. */
  .perf-toggle-wrap {
    display: flex;
    justify-content: center;
    margin-bottom: 14px;
  }
  .perf-toggle-group {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: 999px;      /* pill shape */
    overflow: hidden;
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    letter-spacing: 1.5px;
    background: rgba(0, 0, 0, 0.4);
  }
  .perf-toggle-group button {
    background: transparent;
    color: var(--text-dim);
    border: none;
    padding: 6px 18px;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
    letter-spacing: inherit;
    transition: background 0.15s, color 0.15s, box-shadow 0.15s;
    min-width: 80px;
    text-align: center;
  }
  .perf-toggle-group button:hover {
    color: var(--text);
    background: rgba(0, 255, 255, 0.06);
  }
  .perf-toggle-group button.active {
    background: var(--cyan);
    color: #000;
    font-weight: 700;
    text-shadow: none;
    box-shadow: 0 0 12px rgba(0, 255, 255, 0.45);
  }
  .perf-toggle-group button + button {
    border-left: 1px solid var(--border);
  }
  .perf-note {
    font-family: 'Share Tech Mono', monospace;
    font-size: 10px;
    color: var(--text-dim);
    letter-spacing: 1px;
    margin-top: 10px;
    text-align: center;
    line-height: 1.5;
  }

  /* Swap visibility based on body[data-perf-view] */
  body[data-perf-view="backtest"] .perf-only-live    { display: none !important; }
  body[data-perf-view="live"]     .perf-only-backtest { display: none !important; }

  /* ── DONUT ────────────────────────────────────────────── */
  .donut-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .donut-legend {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }
  .legend-item {
    display: flex;
    justify-content: space-between;
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--text);
  }
  .legend-swatch {
    display: inline-block;
    width: 10px; height: 10px;
    margin-right: 8px;
    vertical-align: middle;
    box-shadow: 0 0 6px currentColor;
  }

  /* ── DISCLAIMER ───────────────────────────────────────── */
  .disclaimer {
    margin-top: 32px;
    padding: 16px 20px;
    background: rgba(255, 0, 68, 0.04);
    border: 1px solid rgba(255, 0, 68, 0.2);
    border-radius: 4px;
    color: var(--text-dim);
    font-size: 11px;
    line-height: 1.7;
    font-family: 'Share Tech Mono', monospace;
  }
  .disclaimer strong {
    color: var(--red);
    text-shadow: 0 0 6px var(--red);
    letter-spacing: 2px;
  }

  footer {
    margin-top: 24px;
    text-align: center;
    color: var(--text-dim);
    font-family: 'Share Tech Mono', monospace;
    font-size: 10px;
    letter-spacing: 2px;
  }

  /* ── BETA BANNER ───────────────────────────────────── */
  .beta-banner {
    background: linear-gradient(90deg, rgba(255,170,0,0.08), rgba(255,0,255,0.06), rgba(255,170,0,0.08));
    border: 1px solid var(--amber);
    border-left: 4px solid var(--amber);
    border-radius: 4px;
    padding: 12px 20px;
    margin-bottom: 20px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--text);
    letter-spacing: 1px;
    line-height: 1.6;
    box-shadow: 0 0 14px rgba(255, 170, 0, 0.15);
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .beta-banner .badge {
    flex-shrink: 0;
    padding: 4px 10px;
    background: var(--amber);
    color: #000;
    font-family: 'Orbitron', sans-serif;
    font-weight: 900;
    font-size: 10px;
    letter-spacing: 3px;
    text-shadow: none;
    border-radius: 2px;
    box-shadow: 0 0 12px var(--amber);
  }
  .beta-banner .msg strong { color: var(--amber); }

  /* ── HEATMAP TOGGLE ───────────────────────────────── */
  .heatmap-controls {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 12px;
    gap: 10px;
  }
  .toggle-btn {
    background: transparent;
    border: 1px solid var(--border);
    color: var(--text-dim);
    padding: 8px 16px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    letter-spacing: 2px;
    cursor: pointer;
    border-radius: 2px;
    transition: all 0.2s;
  }
  .toggle-btn:hover {
    border-color: var(--cyan);
    color: var(--cyan);
    box-shadow: 0 0 8px rgba(0,255,255,0.3);
  }
  .toggle-btn.active {
    background: rgba(0,255,255,0.1);
    border-color: var(--cyan);
    color: var(--cyan);
    text-shadow: 0 0 6px var(--cyan);
    box-shadow: 0 0 10px rgba(0,255,255,0.4);
  }
  .toggle-btn .state-on  { display: none; color: var(--green); }
  .toggle-btn .state-off { display: inline; color: var(--text-dim); }
  .toggle-btn.active .state-on  { display: inline; }
  .toggle-btn.active .state-off { display: none; }

  /* by default, hide EXCLUDED tier dots from heatmap — toggle reveals them */
  body:not(.show-excluded) .heatmap-dot[data-tier="EXCLUDED"] { display: none; }

  /* ── HEATMAP DOT HOVER ────────────────────────────────────
     Magnify + brighten + larger label on hover. Uses fill-box
     transform-origin so each dot scales around its own centre,
     not the SVG origin. */
  .heatmap-dot { cursor: pointer; }
  .heatmap-dot circle,
  .heatmap-dot text {
    transition:
      transform 150ms cubic-bezier(0.34, 1.4, 0.64, 1),
      fill-opacity 150ms ease,
      stroke-width 150ms ease,
      font-size 150ms ease;
    transform-box: fill-box;
    transform-origin: center center;
  }
  .heatmap-dot:hover circle {
    transform: scale(1.7);
    fill-opacity: 0.9 !important;
    stroke-width: 3 !important;
    animation: dot-pulse 1.4s ease-in-out infinite;
  }
  .heatmap-dot:hover text {
    transform: scale(1.4);
    fill: #ffffff !important;
    font-weight: 900 !important;
  }
  /* Dim non-hovered dots when something is hovered — pulls eye to active one */
  .heatmap-dot:has(~ .heatmap-dot:hover) circle,
  .heatmap-dot:hover ~ .heatmap-dot circle {
    fill-opacity: 0.15;
    transition: fill-opacity 200ms ease;
  }
  @keyframes dot-pulse {
    0%, 100% { stroke-opacity: 1; }
    50%      { stroke-opacity: 0.4; }
  }

  /* ── POSITION CARDS ─────────────────────────────────── */
  .position-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 14px;
  }
  .position-card {
    background: rgba(0, 255, 255, 0.02);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 14px 16px;
    position: relative;
  }
  .position-card::before {
    content: '';
    position: absolute;
    top: -1px; left: -1px;
    width: 12px; height: 12px;
    border-top: 1.5px solid var(--cyan);
    border-left: 1.5px solid var(--cyan);
    opacity: 0.7;
  }
  .pos-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 6px;
  }
  .pos-symbol {
    font-family: 'Orbitron', sans-serif;
    font-size: 18px;
    font-weight: 700;
    color: var(--cyan);
    letter-spacing: 2px;
    text-shadow: 0 0 6px var(--cyan);
    margin-right: 12px;
  }
  .pos-side {
    font-family: 'Share Tech Mono', monospace;
    font-size: 12px;
    letter-spacing: 2px;
    font-weight: 700;
  }
  .pos-pnl {
    font-family: 'Orbitron', sans-serif;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 1px;
  }
  .position-chart {
    width: 100%;
    height: auto;
    margin: 8px 0 6px;
  }
  .pos-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 10px;
    color: var(--text-dim);
    letter-spacing: 1px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed var(--border);
  }
  .pos-meta strong {
    color: var(--text);
    font-weight: 400;
    margin-left: 4px;
  }

  /* ── EXIT TARGETS readout (v2.2.5) ─────────────────── */
  .pos-exits {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed var(--border);
    font-family: 'Share Tech Mono', monospace;
    font-size: 10px;
    letter-spacing: 0.5px;
  }
  .pos-exit-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 2px 0;
  }
  .pos-exit-k {
    color: var(--text-dim);
    text-transform: uppercase;
  }
  .pos-exit-v {
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }

  /* ── HEADER RIGHT (clock + toggle + status) ────────── */
  .header-right {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .market-clock {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    background: rgba(0,255,255,0.05);
    border: 1px solid var(--border);
    border-radius: 2px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--text);
    letter-spacing: 1px;
  }
  .market-state-dot {
    width: 8px; height: 8px;
    background: var(--text-dim);
    border-radius: 50%;
    transition: all 0.3s;
  }
  .market-clock.open .market-state-dot {
    background: var(--green);
    box-shadow: 0 0 8px var(--green);
    animation: pulse 1.6s ease-in-out infinite;
  }
  .market-clock.closed .market-state-dot {
    background: var(--amber);
    box-shadow: 0 0 8px var(--amber);
  }
  .market-clock.open .market-state-label { color: var(--green); }
  .market-clock.closed .market-state-label { color: var(--amber); }

  .theme-toggle {
    background: transparent;
    border: 1px solid var(--border);
    color: var(--text-dim);
    padding: 8px 10px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 14px;
    cursor: pointer;
    border-radius: 2px;
    transition: all 0.2s;
    line-height: 1;
  }
  .theme-toggle:hover {
    border-color: var(--cyan);
    color: var(--cyan);
    box-shadow: 0 0 6px rgba(0,255,255,0.3);
  }
  body:not(.light-mode) .theme-icon-light { display: none; }
  body.light-mode       .theme-icon-dark  { display: none; }

  /* ── LIGHT MODE ───────────────────────────────────── */
  body.light-mode {
    --bg: #f5f3ee;
    --bg-panel: #ffffff;
    --cyan: #00838f;
    --magenta: #c2185b;
    --green: #2e7d32;
    --pink: #d81b60;
    --red: #d32f2f;
    --amber: #ed6c02;
    --border: #b0bec5;
    --border-glow: #00838f33;
    --text: #1a1a1a;
    --text-dim: #5a6e7c;
    --text-data: #0d2c40;
  }
  body.light-mode::before {
    background:
      linear-gradient(rgba(0, 131, 143, 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0, 131, 143, 0.04) 1px, transparent 1px),
      radial-gradient(ellipse at 50% 0%, rgba(194, 24, 91, 0.05), transparent 60%);
  }
  body.light-mode::after {
    background: repeating-linear-gradient(0deg, transparent 0px, transparent 2px, rgba(0,0,0,0.015) 2px, rgba(0,0,0,0.015) 4px);
  }
  body.light-mode .brand,
  body.light-mode .pos-symbol,
  body.light-mode .panel-title {
    text-shadow: 0 0 1px var(--cyan);  /* lighter glow in light mode */
  }

  /* ── MANUAL TRADE BADGE on position cards ───────────────── */
  .pos-tag-manual {
    display: inline-block;
    margin-left: 10px;
    padding: 2px 8px;
    background: rgba(255,170,0,0.08);
    border: 1px solid #ffaa00;
    color: #ffaa00;
    font-family: 'Share Tech Mono', monospace;
    font-size: 9px;
    letter-spacing: 1px;
    border-radius: 2px;
    vertical-align: middle;
    text-shadow: 0 0 4px #ffaa0066;
  }
  .position-card-manual {
    border-left: 2px solid #ffaa00;
  }
  body.light-mode .pos-tag-manual {
    background: rgba(237,108,2,0.08);
    border-color: #ed6c02;
    color: #ed6c02;
    text-shadow: none;
  }
  body.light-mode .position-card-manual {
    border-left-color: #ed6c02;
  }

  /* ── MANUAL-WATCH BADGE — short on long-term-bullish asset ── */
  .pos-tag-watch {
    display: inline-block;
    margin-left: 8px;
    padding: 2px 8px;
    background: rgba(0,255,255,0.08);
    border: 1px solid #00ffff;
    color: #00ffff;
    font-family: 'Share Tech Mono', monospace;
    font-size: 9px;
    letter-spacing: 1px;
    border-radius: 2px;
    vertical-align: middle;
    text-shadow: 0 0 4px #00ffff66;
    cursor: help;
    animation: watch-pulse 2.2s ease-in-out infinite;
  }
  @keyframes watch-pulse {
    0%, 100% { box-shadow: 0 0 3px #00ffff33; }
    50%      { box-shadow: 0 0 9px #00ffff88; }
  }
  body.light-mode .pos-tag-watch {
    background: rgba(2,136,209,0.08);
    border-color: #0288d1;
    color: #0288d1;
    text-shadow: none;
  }

  /* ── UPDATES TAB — scrolling list of strategy changes ────── */
  .update-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 640px;
    overflow-y: auto;
    border: 1px solid var(--border);
    background: rgba(0,0,0,0.25);
  }
  body.light-mode .update-list {
    background: rgba(255,255,255,0.6);
  }
  .update-list::-webkit-scrollbar { width: 8px; }
  .update-list::-webkit-scrollbar-track { background: rgba(0,0,0,0.2); }
  .update-list::-webkit-scrollbar-thumb {
    background: linear-gradient(180deg, var(--cyan), var(--magenta));
    border-radius: 4px;
  }
  .update-item {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    transition: background 0.15s;
  }
  .update-item:hover {
    background: rgba(0,255,255,0.04);
  }
  body.light-mode .update-item:hover {
    background: rgba(0,131,143,0.06);
  }
  .update-item:last-child { border-bottom: none; }
  .update-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }
  .update-date {
    font-family: 'Share Tech Mono', monospace;
    font-size: 11px;
    color: var(--text-dim);
    letter-spacing: 1px;
  }
  .update-cat {
    display: inline-block;
    padding: 1px 7px;
    border: 1px solid #888;
    border-radius: 2px;
    font-family: 'Share Tech Mono', monospace;
    font-size: 9px;
    letter-spacing: 1.5px;
    text-shadow: 0 0 4px currentColor;
  }
  body.light-mode .update-cat { text-shadow: none; }
  .update-title {
    font-family: 'Share Tech Mono', monospace;
    font-size: 13px;
    font-weight: 700;
    color: var(--text);
    margin-bottom: 4px;
  }
  .update-summary {
    font-size: 12px;
    color: var(--text-dim);
    line-height: 1.5;
  }
</style>
</head>
<body data-perf-view="${DEFAULT_PERF_VIEW}" data-live-trades="${liveStats.total}" data-live-threshold="${LIVE_TRADE_THRESHOLD}">
${PAPER_TRADING_MODE ? `
<!-- PAPER TRADING BANNER -->
<div style="background:linear-gradient(90deg,#00ffff 0%,#ff1493 100%);color:#000;padding:10px 16px;font-family:'Courier New',monospace;font-weight:bold;font-size:13px;text-align:center;letter-spacing:2px;border-bottom:2px solid #00ffff;text-shadow:0 0 4px rgba(255,255,255,0.5);">
  ⚠ PAPER TRADING · V2.6.2 TP1 ON A POSITION TOO SMALL TO HALVE 2026-12-20 · WHEN A POSITION IS TOO SMALL TO SELL HALF OF, THE BOT NOW SELLS NOTHING AND MOVES THE STOP TO BREAK-EVEN INSTEAD · ENTRY IS STILL JUDGED ~3 MINUTES BEFORE THE BELL (V2.6.1) · NO REAL MONEY AT RISK ⚠
</div>` : ''}
<div class="container">

  <!-- HEADER -->
  <header>
    <div>
      <div class="brand">SID // v${STRATEGY_VERSION}${PAPER_TRADING_MODE ? ' <span style="color:#ff1493;font-size:0.55em;">[PAPER]</span>' : ''}</div>
      <div class="brand-sub">V2.6.2 UNHALVABLE TP1 = DE-RISK, NEVER A FORCED SALE · ENTRY = THE CLOSING BAR, NOT A MID-SESSION GUESS · NO EXIT CAN SLIP PAST THE CLOSE · HEADLINE = REAL ALPACA PAPER EQUITY (REFRESHED EVERY RUN) · DUAL MODE PDT / PDT-SAFE · ${HEADLINE_BACKTEST_WR}% BACKTEST WR · PF 3.19</div>
    </div>
    <div class="header-right">
      <div id="market-clock" class="market-clock">
        <span class="market-state-dot"></span>
        <span class="market-state-label">— · —</span>
      </div>
      <button id="theme-toggle" class="theme-toggle" title="Toggle light/dark mode">
        <span class="theme-icon-dark">◐</span>
        <span class="theme-icon-light">◑</span>
      </button>
      <div class="live-status">
        <span class="live-dot"></span>
        <span>SYS · ${esc(generated.slice(11, 19))}</span>
      </div>
    </div>
  </header>

  <!-- BETA BANNER -->
  <div class="beta-banner">
    <span class="badge">BETA</span>
    <div class="msg">
      <strong>SID v${STRATEGY_VERSION} is under active development.</strong> Currently in paper-trading validation phase.
      Features in progress: Telegram alerts · sentiment integration · Alpaca live trading.
The ${HEADLINE_BACKTEST_WR}% WR / ${HEADLINE_BACKTEST_TRADES}-trade AUTO-tier 5y backtest comes from a simulated run; live performance will differ. Note (v2.2.4): the backtest still fires bullish-asset shorts mechanically, but LIVE now GATES them for manual approval (a discipline overlay, not a rule change) — so live results deliberately diverge from the pure backtest on that subset.
      Performance pie defaults to BACKTEST data until ${LIVE_TRADE_THRESHOLD} live paper trades close — then auto-flips to LIVE. Manual toggle available below.
      <strong>Not financial advice.</strong>
    </div>
  </div>

  <!-- STAT TILES — WIN RATE, NET P&L, and TRADES show backtest/live based on toggle -->
  <div class="stat-grid">
    ${statTile('OPEN POSITIONS', String(open.length || 0), 'var(--cyan)', 'live')}

    <div class="stat-tile" style="--accent:var(--magenta)">
      <div class="stat-label">TRADES</div>
      <div class="stat-value">
        <span class="perf-only-backtest">${HEADLINE_BACKTEST_TRADES}</span>
        <span class="perf-only-live">${liveStats.total}</span>
      </div>
      <div class="stat-sub">
        <span class="perf-only-backtest">5y backtest</span>
        <span class="perf-only-live">live closed</span>
      </div>
    </div>

    <div class="stat-tile" style="--accent:var(--green)">
      <div class="stat-label">WIN RATE</div>
      <div class="stat-value">
        <span class="perf-only-backtest">${fmtPct(HEADLINE_BACKTEST_WR)}</span>
        <span class="perf-only-live">${liveStats.total ? fmtPct(liveStats.winRate) : '—'}</span>
      </div>
      <div class="stat-sub">
        <span class="perf-only-backtest">5y backtest</span>
        <span class="perf-only-live">${liveStats.total ? 'live' : 'awaiting trades'}</span>
      </div>
    </div>

    <div class="stat-tile" style="--accent:var(--green)">
      <div class="stat-label">NET P&L</div>
      <div class="stat-value">
        <span class="perf-only-backtest">+$${HEADLINE_BACKTEST_PNL.toLocaleString()}</span>
        <span class="perf-only-live">${(hasAlpacaSnap || liveStats.total) ? fmtUSD(liveHeadlineNetPnl) : '$0.00'}</span>
      </div>
      <div class="stat-sub">
        <span class="perf-only-backtest">5y @ $200 risk</span>
        <span class="perf-only-live">${hasAlpacaSnap
          ? (snapStale
              ? `<span style="color:var(--amber);font-weight:700;">⚠ STALE SNAPSHOT</span> · ${snapModeLabel} as of ${esc(snapAsOfLabel)} (${esc(snapAgeLabel)}) — not current`
              : `${snapModeLabel} · $${Number(liveHeadlineEquity).toLocaleString()} on $${Number(liveHeadlineBase).toLocaleString()} base · as of ${esc(snapAsOfLabel)}`)
          : (liveStats.total ? 'realized (records)' : 'no trades yet')}</span>
      </div>
    </div>

    ${statTile('AUTO_TRADE', String(byTier.AUTO_TRADE?.length || 0), 'var(--green)', 'auto-executing')}
    ${statTile('MONITOR', String(byTier.MONITOR?.length || 0), 'var(--amber)', 'manual review')}
  </div>

  <!-- TABS -->
  <nav class="tabs">
    <button class="tab-btn active" data-tab="signals">▰ LIVE SIGNALS</button>
    <button class="tab-btn"        data-tab="history">▰ TRADE HISTORY</button>
    <button class="tab-btn"        data-tab="heatmap">▰ HEATMAP</button>
    <button class="tab-btn"        data-tab="updates">▰ UPDATES${strategyUpdates.length ? ` <span style="color:var(--magenta);font-size:9px;">(${strategyUpdates.length})</span>` : ''}</button>
  </nav>

  <!-- TAB: SIGNALS -->
  <div id="tab-signals" class="tab-pane active">
    <!-- Live positions (bot + manual) full-width at the top -->
    <div class="panel">
      <div class="panel-title">LIVE TRADES // ${allLivePositions.length} OPEN <span style="color:var(--text-dim);font-size:11px;font-weight:400;letter-spacing:1px;">· SNAPSHOT AS OF ${esc(generated)}</span></div>
      ${renderOpenPositionsCards(allLivePositions)}
    </div>

    <div class="two-col">
      <div>
        <div class="panel">
          <div class="panel-title">ACTIVE SIGNALS // READY TO ARM OR ENTER</div>
          ${renderSignalsTable(liveSignals, 'Active', '// NO ACTIVE SIGNALS // SCANNER LAST RAN: ' + scanDate + ' //')}
        </div>
        <div class="panel">
          <div class="panel-title">APPROACHING ZONE // WITHIN 5 PTS OF TRIGGER</div>
          ${renderSignalsTable(approaching, 'Approaching', '// NO TICKERS APPROACHING THRESHOLD //')}
        </div>
      </div>
      <div>
        <div class="panel">
          <div class="panel-title">PERFORMANCE</div>
          <div class="perf-toggle-wrap">
            <div class="perf-toggle-group" role="group" aria-label="Performance view">
              <button type="button" data-perf-target="backtest">BACKTEST</button>
              <button type="button" data-perf-target="live">LIVE</button>
            </div>
          </div>
          <div class="perf-only-backtest">
            <div class="donut-wrap">
              ${donutChart(backtestSegments, fmtPct(HEADLINE_BACKTEST_WR), 'BACKTEST WR')}
              <div class="donut-legend">
                ${backtestSegments.map(s => `<div class="legend-item"><span><span class="legend-swatch" style="background:${s.color};color:${s.color}"></span>${s.label}</span><span style="color:${s.color}">${s.value}</span></div>`).join('')}
              </div>
            </div>
            <div class="perf-note">V2.6.2 · LIVE HEADLINE = REAL ALPACA PAPER EQUITY (REFRESHED EVERY RUN, FLAGGED IF STALE) · REALISED P&L RECONCILED TO ALPACA FILLS · BACKTEST TAKES EVERY SIGNAL WITH NO CAPS (LIVE ADDS A 5-CONCURRENT CAP + GATES BULLISH-ASSET SHORTS) · 5Y · AUTO TIER (80 TICKERS) · FIXED $200 RISK</div>
          </div>
          <div class="perf-only-live">
            <div class="donut-wrap">
              ${donutChart(liveSegments, liveStats.total ? fmtPct(liveStats.winRate) : '—', 'LIVE WR')}
              <div class="donut-legend">
                ${liveSegments.map(s => `<div class="legend-item"><span><span class="legend-swatch" style="background:${s.color};color:${s.color}"></span>${s.label}</span><span style="color:${s.color}">${s.value}</span></div>`).join('')}
              </div>
            </div>
            <div class="perf-note" id="perf-live-note">
              ${liveStats.total >= LIVE_TRADE_THRESHOLD
                ? `LIVE PAPER · ${liveStats.total} CLOSED TRADES`
                : `LIVE PAPER · ${liveStats.total}/${LIVE_TRADE_THRESHOLD} TRADES BEFORE AUTO-SWITCH`}
            </div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-title">CLASSIFICATION</div>
          <div style="display:flex;flex-direction:column;gap:10px;font-family:'Share Tech Mono', monospace;font-size:12px">
            <div style="display:flex;justify-content:space-between"><span style="color:var(--green)">▰ AUTO_TRADE</span><span>${byTier.AUTO_TRADE?.length || 0}</span></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--amber)">▰ MONITOR</span><span>${byTier.MONITOR?.length || 0}</span></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--text-dim)">▰ INSUFFICIENT</span><span>${byTier.INSUFFICIENT_DATA?.length || 0}</span></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--red)">▰ EXCLUDED</span><span>${byTier.EXCLUDED?.length || 0}</span></div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- TAB: HISTORY -->
  <div id="tab-history" class="tab-pane">
    <div class="panel">
      <div class="panel-title">CLOSED TRADES // CHRONOLOGICAL</div>
      ${renderHistoryTable(closedArr)}
    </div>
  </div>

  <!-- TAB: HEATMAP -->
  <div id="tab-heatmap" class="tab-pane">
    <div class="panel">
      <div class="panel-title">RSI × TRADABILITY SCATTER // APPROVED ASSETS</div>
      <div class="heatmap-controls">
        <button id="toggle-excluded" class="toggle-btn">
          <span class="state-off">▢ SHOW EXCLUDED</span>
          <span class="state-on">▣ EXCLUDED VISIBLE</span>
        </button>
      </div>
      ${renderHeatmap()}
      <div style="margin-top:14px;display:flex;gap:20px;font-family:'Share Tech Mono', monospace;font-size:11px;flex-wrap:wrap;color:var(--text-dim)">
        <span><span style="display:inline-block;width:10px;height:10px;background:var(--green);box-shadow:0 0 6px var(--green);margin-right:6px"></span>AUTO_TRADE</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:var(--amber);box-shadow:0 0 6px var(--amber);margin-right:6px"></span>MONITOR</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:var(--cyan);box-shadow:0 0 6px var(--cyan);margin-right:6px"></span>INSUFFICIENT_DATA · pending</span>
        <span><span style="display:inline-block;width:10px;height:10px;background:var(--red);box-shadow:0 0 6px var(--red);margin-right:6px"></span>EXCLUDED · hidden by default</span>
      </div>
    </div>
  </div>

  <!-- TAB: UPDATES — strategy change log, most recent first -->
  <div id="tab-updates" class="tab-pane">
    <div class="panel">
      <div class="panel-title">STRATEGY UPDATES // CHANGE LOG (${strategyUpdates.length})</div>
      <div style="margin-bottom:12px;font-family:'Share Tech Mono', monospace;font-size:11px;color:var(--text-dim);display:flex;gap:14px;flex-wrap:wrap;">
        <span><span style="display:inline-block;width:8px;height:8px;background:#39ff14;margin-right:4px"></span>FIX · bug/rule correction</span>
        <span><span style="display:inline-block;width:8px;height:8px;background:#00ffff;margin-right:4px"></span>INFRA · workflows/tooling</span>
        <span><span style="display:inline-block;width:8px;height:8px;background:#ff1493;margin-right:4px"></span>TRADE · execution event</span>
        <span><span style="display:inline-block;width:8px;height:8px;background:#ffaa00;margin-right:4px"></span>RELEASE · version launch</span>
      </div>
      ${renderStrategyUpdates(strategyUpdates)}
    </div>
  </div>

  <!-- DISCLAIMER -->
  <div class="disclaimer">
    <strong>// CAUTION:</strong> SID is a private swing-trading strategy. Backtest performance is not a guarantee of future results. The ${HEADLINE_BACKTEST_WR}% win rate is from a 5-year simulated backtest (${HEADLINE_BACKTEST_TRADES} trades, AUTO-tier 80 tickers, $200 fixed risk); live performance typically lags backtests by 5-10 percentage points due to slippage and next-day open fills. All trades carry risk of total loss. Position sizing is at 1% of account per trade — never exceed without recalculating drawdown impact. Earnings within 14 days, weekly trend reversals, and macro events can invalidate signals. This dashboard is not financial advice. Trade only what you can afford to lose.
  </div>

  <footer>SID v${STRATEGY_VERSION} // PRIVATE TERMINAL // GENERATED ${esc(generated)}</footer>

</div>

<script>
  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  // Toggle EXCLUDED visibility on heatmap
  const toggleBtn = document.getElementById('toggle-excluded');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('show-excluded');
      toggleBtn.classList.toggle('active');
    });
  }

  // Theme toggle (dark <-> light)
  const themeBtn = document.getElementById('theme-toggle');
  function applyTheme(t) {
    if (t === 'light') document.body.classList.add('light-mode');
    else document.body.classList.remove('light-mode');
  }
  applyTheme(localStorage.getItem('sid-theme') || 'dark');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const isLight = document.body.classList.toggle('light-mode');
      localStorage.setItem('sid-theme', isLight ? 'light' : 'dark');
    });
  }

  // PERFORMANCE view toggle (BACKTEST <-> LIVE)
  // Server picks the initial value via data-perf-view on <body>. User clicks
  // override it and persist to localStorage. When live trades < threshold the
  // server defaults to backtest; once it crosses the threshold the default
  // flips to live. The user's manual choice always wins.
  (function setupPerfToggle() {
    const body         = document.body;
    const liveTrades   = parseInt(body.dataset.liveTrades || '0', 10);
    const threshold    = parseInt(body.dataset.liveThreshold || '10', 10);
    const serverDefault = body.dataset.perfView || 'backtest';
    const stored        = localStorage.getItem('sid-perf-view');
    // Stored value wins; otherwise use the server's default (which already
    // reflects the threshold). Validate it's one of the two known values.
    const initial = (stored === 'backtest' || stored === 'live') ? stored : serverDefault;
    setPerfView(initial);

    document.querySelectorAll('[data-perf-target]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.perfTarget;
        setPerfView(target);
        localStorage.setItem('sid-perf-view', target);
      });
    });

    function setPerfView(view) {
      body.dataset.perfView = view;
      document.querySelectorAll('[data-perf-target]').forEach(b => {
        b.classList.toggle('active', b.dataset.perfTarget === view);
      });
    }
  })();

  // Market hours clock (US Eastern, 09:30–16:00 ET, Mon–Fri)
  // Uses Intl.DateTimeFormat for reliable ET conversion regardless of viewer's TZ
  function getETParts() {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
    });
    const parts = {};
    for (const p of fmt.formatToParts(new Date())) {
      if (p.type !== 'literal') parts[p.type] = p.value;
    }
    return parts;
  }
  function fmtCountdown(ms) {
    if (ms <= 0) return '0s';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    if (h > 0) return h + 'h ' + m + 'm ' + s + 's';
    if (m > 0) return m + 'm ' + s + 's';
    return s + 's';
  }
  function updateMarketClock() {
    const el = document.getElementById('market-clock');
    if (!el) return;
    const p = getETParts();
    const weekday = p.weekday;
    const hour = parseInt(p.hour, 10);
    const minute = parseInt(p.minute, 10);
    const second = parseInt(p.second, 10);
    const isWeekday = ['Mon','Tue','Wed','Thu','Fri'].includes(weekday);
    const minutesIntoDay = hour * 60 + minute;
    const openMin = 9 * 60 + 30;
    const closeMin = 16 * 60;
    const label = el.querySelector('.market-state-label');

    if (isWeekday && minutesIntoDay >= openMin && minutesIntoDay < closeMin) {
      // Market OPEN — countdown to close
      const closeMs = ((closeMin - minutesIntoDay) * 60 - second) * 1000;
      el.classList.remove('closed'); el.classList.add('open');
      label.textContent = 'MARKET OPEN · CLOSES IN ' + fmtCountdown(closeMs);
    } else {
      // Market CLOSED — compute next open
      let daysAhead = 0;
      const dayOrder = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
      let dayIdx = dayOrder.indexOf(weekday);
      // If past close today AND it's a weekday, next day is +1 (unless Friday → +3)
      // If pre-market on weekday, daysAhead stays 0
      if (isWeekday && minutesIntoDay >= closeMin) {
        daysAhead = (weekday === 'Fri') ? 3 : 1;
      } else if (!isWeekday) {
        // Sat -> Mon (+2), Sun -> Mon (+1)
        daysAhead = (weekday === 'Sat') ? 2 : 1;
      }
      // Time remaining today (until midnight ET) + full days until next open (until 9:30 of target day)
      const minsLeftToday = (24 * 60) - minutesIntoDay;
      const totalMinsToOpen = (daysAhead > 0 ? minsLeftToday : 0) + (daysAhead > 0 ? (daysAhead - 1) * 24 * 60 : 0) + (daysAhead > 0 ? openMin : (openMin - minutesIntoDay));
      const totalMs = totalMinsToOpen * 60 * 1000 - second * 1000;
      el.classList.remove('open'); el.classList.add('closed');
      label.textContent = 'MARKET CLOSED · OPENS IN ' + fmtCountdown(totalMs);
    }
  }
  updateMarketClock();
  setInterval(updateMarketClock, 1000);
</script>

</body>
</html>`;

// ── Write output ─────────────────────────────────────────────────────────
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');
const sizeKB = (fs.statSync(OUT).size / 1024).toFixed(1);

console.log('━━ SID Dashboard Build ━━');
console.log(`  Strategy version: v${STRATEGY_VERSION}`);
console.log(`  Closed trades:    ${liveStats.total}`);
console.log(`  Open positions:   ${open.length}`);
console.log(`  Live signals:     ${liveSignals.length}`);
console.log(`  Approaching:      ${approaching.length}`);
console.log(`  Output:           ${path.relative(ROOT, OUT)} (${sizeKB} KB)`);
