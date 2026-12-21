/**
 * Telegram alert integration for SID bot.
 *
 * Sends one of three notification types via Telegram Bot API:
 *
 *   - signal_armed     — daily RSI extreme + RSI(3) confirmation (signal day)
 *   - entry_fired      — bot opened a position (paper or live)
 *   - exit_fired       — bot closed a position (RSI 50 or stop)
 *   - bot_status       — summary of every bot run (positions, P&L, errors)
 *
 * SETUP (one-time, ~2 minutes):
 *   1. On your phone, open Telegram and search @BotFather. Start a chat.
 *   2. Send /newbot. Pick a name (e.g. "SID Trading Bot") and a username
 *      ending in 'bot' (e.g. sid_trading_bot). BotFather replies with a
 *      TOKEN — save it.
 *   3. Search for your new bot in Telegram, start a chat, send any message.
 *   4. Open https://api.telegram.org/bot<TOKEN>/getUpdates in a browser.
 *      Find `"chat":{"id":NUMBER` — that's your chat ID.
 *   5. Add these two repo secrets in GitHub:
 *        TELEGRAM_BOT_TOKEN = <token from step 2>
 *        TELEGRAM_CHAT_ID   = <number from step 4>
 *   6. The next bot run will start sending alerts. To disable temporarily,
 *      set TELEGRAM_ALERTS_ENABLED=false in repo secrets.
 *
 * DESIGN NOTES:
 *   - All sends are best-effort. Telegram failures NEVER block trading.
 *   - Each alert is one POST to api.telegram.org. No external SDK.
 *   - HTML formatting is used for bold/italic. URLs are clickable.
 *   - Messages include a "[PAPER]" or "[LIVE]" tag so you can tell at a
 *     glance which Alpaca account just fired an order.
 */

import fetch from 'node-fetch';

const TG_API_BASE     = 'https://api.telegram.org';
const TG_BOT_TOKEN    = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT_ID      = process.env.TELEGRAM_CHAT_ID   || '';
const TG_ENABLED      = process.env.TELEGRAM_ALERTS_ENABLED !== 'false';
const TG_MAX_RETRIES  = 2;

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Send a "trade armed" alert when a signal arms but hasn't entered yet.
 * Useful for getting eyes on a chart before the entry fires.
 */
export async function alertSignalArmed({ symbol, side, rsi, rsi3, signalDate, mode }) {
  const emoji = side === 'long' ? '🟢' : '🔴';
  const modeTag = formatModeTag(mode);
  const msg = [
    `${emoji} <b>SID SIGNAL ARMED</b> ${modeTag}`,
    ``,
    `<b>${symbol}</b> — ${side.toUpperCase()}`,
    `RSI(14): ${rsi?.toFixed(1)}   RSI(3): ${rsi3?.toFixed(1)}`,
    `Signal day: ${signalDate}`,
    ``,
    `<i>Waiting for daily RSI + MACD direction-align to enter.</i>`,
    `<a href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}">View ${symbol} chart</a>`,
  ].join('\n');
  return sendMessage(msg);
}

/**
 * Send an "entry fired" alert immediately after the bot opens a position.
 * In dry_run mode this still fires so the user can compare to live data.
 */
export async function alertEntryFired({ symbol, side, entryPrice, stopLoss, shares, riskUsd, orderId, mode }) {
  const emoji = side === 'long' ? '🟢' : '🔴';
  const modeTag = formatModeTag(mode);
  const total = (entryPrice * shares).toFixed(2);
  const msg = [
    `${emoji} <b>SID ENTRY FIRED</b> ${modeTag}`,
    ``,
    `<b>${symbol}</b> — ${side.toUpperCase()}  ${shares} sh`,
    `Entry:    $${entryPrice.toFixed(2)}`,
    `Stop:     $${stopLoss.toFixed(2)}`,
    `Position: $${total}   Risk: $${riskUsd?.toFixed(2)}`,
    `Target:   RSI(14) reaches 50`,
    ``,
    `Order ID: <code>${orderId}</code>`,
  ].join('\n');
  return sendMessage(msg);
}

/**
 * Send an "exit fired" alert when a position closes (RSI 50 or stop).
 * Includes realized P&L and updated account balance.
 */
export async function alertExitFired({ symbol, side, exitPrice, exitReason, realizedPnl, accountAfter, mode }) {
  const win    = realizedPnl >= 0;
  const emoji  = win ? '✅' : '❌';
  const modeTag = formatModeTag(mode);
  const sign   = realizedPnl >= 0 ? '+' : '';
  const reasonText = exitReason === 'rsi50' ? 'RSI 50 reached' : 'Stop loss hit';
  const msg = [
    `${emoji} <b>SID EXIT — ${win ? 'WIN' : 'LOSS'}</b> ${modeTag}`,
    ``,
    `<b>${symbol}</b> — ${side.toUpperCase()} closed @ $${exitPrice?.toFixed(2)}`,
    `Reason:    ${reasonText}`,
    `Realized:  ${sign}$${realizedPnl?.toFixed(2)}`,
    accountAfter ? `Account:   $${accountAfter.toFixed(2)}` : '',
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * Send a daily run summary. Called at the end of every bot run, win or lose.
 */
export async function alertBotStatus({ openCount, newEntries, closedToday, accountUsd, mode, errors = [] }) {
  const modeTag = formatModeTag(mode);
  const errBlock = errors.length
    ? `\n⚠️  <b>${errors.length} error(s)</b>:\n${errors.slice(0, 3).map(e => `  • ${escape(e)}`).join('\n')}`
    : '';
  const msg = [
    `📊 <b>SID Run Complete</b> ${modeTag}`,
    ``,
    `Open positions:    ${openCount}`,
    `New entries:       ${newEntries}`,
    `Closed today:      ${closedToday}`,
    `Account balance:   $${accountUsd?.toFixed(2)}`,
    errBlock,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * MANUAL-WATCH reminder. Fired when one or more open SHORT positions are on a
 * long-term-bullish asset — the subset where the mechanical TP2 has a blind
 * spot (RSI rarely reaches oversold before the bounce, and the SMA exit can
 * round-trip to BE). Nudges the trader to eyeball support for a discretionary
 * runner exit. `positions` = [{ symbol, entry, tp1_hit, reason }].
 */
export async function alertManualWatch({ positions = [], mode } = {}) {
  if (!positions.length) return { sent: false, reason: 'no watch positions' };
  const modeTag = formatModeTag(mode);
  const lines = positions.map(p => {
    const phase = p.tp1_hit ? 'RUNNER (post-TP1)' : 'pre-TP1';
    return `  • <b>${escape(p.symbol)}</b> SHORT @ $${Number(p.entry)?.toFixed(2)} — ${phase}`;
  });
  const msg = [
    `👁️ <b>SID MANUAL-WATCH</b> ${modeTag}`,
    ``,
    `Short${positions.length > 1 ? 's' : ''} on long-term-bullish asset${positions.length > 1 ? 's' : ''} — monitor support for a discretionary runner exit. RSI may never reach oversold before the bounce:`,
    ``,
    ...lines,
    ``,
    `<i>TP1 still banks mechanically; it's the runner half that needs your eye.</i>`,
  ].join('\n');
  return sendMessage(msg);
}

/**
 * SHORT APPROVAL GATE alert (v2.2.4). Fired when a mechanical SHORT signal on a
 * long-term-bullish asset is DETECTED but NOT auto-executed — Alan approves it
 * manually (firing it into the right supply zone) via the manual one-shot flow.
 *
 * This is a live execution-discipline overlay, NOT a change to the signal logic
 * (RSI 30/70, MACD alignment, RSI-50 exit are all untouched). The v2.2.x
 * backtests still fire these shorts mechanically; the gate only affects what the
 * LIVE bot auto-executes.
 *
 * v2.3.0: this alert now carries an inline keyboard — [✅ Approve] / [❌ Skip].
 * Tapping Approve triggers the Cloudflare Worker → sid-approve-trade.yml →
 * approve-trade.js, which enters the trade as a PROPERLY TRACKED bot position
 * (full TP1/TP2 management). The callback_data references the pending record's
 * stable id (`${symbol}-${signalDate}-${side}`), kept ≤64 bytes as Telegram
 * requires. If `id` is omitted (e.g. a caller that hasn't queued the approval),
 * the buttons are suppressed and the message falls back to the manual runbook.
 *
 * @param {Object} p
 * @param {string} [p.id]         — the pending-approval id (for the buttons)
 * @param {string} p.symbol
 * @param {string} p.signalDate  — the arm/signal date (YYYY-MM-DD)
 * @param {number} p.currentPrice — proposed mechanical entry (today's close)
 * @param {number} p.proposedEntry — same as the bot's would-be entry
 * @param {number} p.proposedStop  — the bot's computed stop (ceil of arm high)
 * @param {number} [p.shares]      — the size the bot WOULD have taken (informational)
 * @param {string} [p.reason]      — the detector's reason string
 * @param {string} [p.mode]
 */
export async function alertShortApprovalNeeded({ id, symbol, signalDate, currentPrice, proposedEntry, proposedStop, shares, reason, mode }) {
  const modeTag = formatModeTag(mode);
  const hasButtons = typeof id === 'string' && id.length > 0 && id.length <= 60;
  const bodyLines = [
    `⏸️ <b>SID SHORT — APPROVAL REQUIRED</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> SHORT on a long-term-bullish asset was <b>NOT auto-fired</b>.`,
    `Bullish-asset shorts need your approval — approve when price is at your level (e.g. into the supply zone above), not mechanically below it.`,
    ``,
    `Signal date:  ${escape(signalDate || '—')}`,
    `Current price: $${Number(currentPrice)?.toFixed(2)}`,
    `Proposed entry: $${Number(proposedEntry)?.toFixed(2)}   Stop: $${Number(proposedStop)?.toFixed(2)}`,
    shares != null ? `Would-be size: ${shares} sh` : '',
    reason ? `\n<i>${escape(reason)}</i>` : '',
    ``,
  ];
  if (hasButtons) {
    bodyLines.push(
      `Tap <b>Approve</b> to enter this as a <b>tracked bot position</b> at the CURRENT market price (stop + 1% sizing recomputed live). Tap <b>Skip</b> to dismiss.`,
    );
  } else {
    bodyLines.push(
      `Approve by firing it yourself via the manual one-shot:`,
      `<code>gh workflow run sid-manual-trade.yml -f ticker=${escape(symbol)} -f side=short -f shares=N -f tp1_price=RSI50_TARGET -f sl_price=STOP</code>`,
    );
  }
  const msg = bodyLines.filter(Boolean).join('\n');

  // v2.3.0 inline keyboard. callback_data ≤64 bytes → `approve:<id>` / `skip:<id>`.
  const replyMarkup = hasButtons
    ? {
        inline_keyboard: [[
          { text: '✅ Approve', callback_data: `approve:${id}` },
          { text: '❌ Skip',    callback_data: `skip:${id}` },
        ]],
      }
    : undefined;

  return sendMessage(msg, { replyMarkup });
}

/**
 * TP1 FAILURE alarm (v2.2.5). Fired LOUDLY whenever a TP1 partial close cannot
 * be completed — the exact class of failure that silently ran for 5 days on
 * PYPL (2026-06-26 → 2026-07-01) because a full-size GTC stop held all shares
 * so the DELETE-by-qty partial close got `insufficient qty available`. This
 * alert makes any recurrence impossible to miss.
 *
 * @param {Object} p
 * @param {string} p.symbol
 * @param {string} p.side
 * @param {number} [p.tp1Shares]   — the qty the bot tried to close
 * @param {number} [p.sharesTotal]
 * @param {string} p.error         — the underlying error message
 * @param {boolean} [p.reprotected]— was the full remaining qty re-protected with a stop?
 * @param {string} [p.mode]
 */
export async function alertTp1CloseFailed({ symbol, side, tp1Shares, sharesTotal, error, reprotected, mode }) {
  const modeTag = formatModeTag(mode);
  const protLine = reprotected === true
    ? '🛡️ Full remaining qty RE-PROTECTED with a stop — position is NOT naked.'
    : reprotected === false
      ? '🚨 <b>RE-PROTECT ALSO FAILED — position may be UNPROTECTED. CHECK ALPACA NOW.</b>'
      : '';
  const msg = [
    `🆘 <b>SID TP1 CLOSE FAILED</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}`,
    tp1Shares != null ? `Tried to close: ${tp1Shares}${sharesTotal != null ? `/${sharesTotal}` : ''} sh (TP1 50%)` : '',
    ``,
    `<b>Error:</b> ${escape(error)}`,
    protLine,
    ``,
    `<i>TP1 profit did NOT bank this run. The bot will retry next run. If this repeats, a resting order is likely holding the shares — cancel it on Alpaca so the partial close can fill.</i>`,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * v2.2.6 — LOUD alarm when the TP2 runner-close fails or its fill can't be
 * confirmed. Twin of alertTp1CloseFailed but for the TP2 full-runner close in
 * checkPositions Branch B. Root cause is the same class of bug: a resting BE
 * broker stop reserves the runner shares, so DELETE /v2/positions/SYM (full
 * close) hits `insufficient qty available (available: 0)`. The fix cancels the
 * stop first; this alarm ensures any residual failure can't fail silently for
 * days like the pre-fix version did.
 */
export async function alertTp2CloseFailed({ symbol, side, runnerShares, reason, error, reprotected, mode }) {
  const modeTag = formatModeTag(mode);
  const protLine = reprotected === true
    ? '🛡️ Runner qty RE-PROTECTED with a stop — position is NOT naked. Will retry TP2 next run.'
    : reprotected === false
      ? '🚨 <b>RE-PROTECT ALSO FAILED — runner may be UNPROTECTED. CHECK ALPACA NOW.</b>'
      : '';
  const msg = [
    `🆘 <b>SID TP2 CLOSE FAILED</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()} runner`,
    runnerShares != null ? `Tried to close: ${runnerShares} sh (TP2 full runner)` : '',
    reason ? `TP2 trigger: ${escape(reason)}` : '',
    ``,
    `<b>Error:</b> ${escape(error)}`,
    protLine,
    ``,
    `<i>TP2 did NOT close this run. The bot will retry next run. If this repeats, a resting BE stop is likely holding the runner shares — cancel it on Alpaca so the close can fill.</i>`,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * v2.6.2 — TP1 fired on a position too small to halve, so NOTHING was sold and the
 * stop was moved to break-even instead. Informational on the success path (it is
 * the designed behaviour, not an alarm) and loud only when the stop placement
 * failed. Fires ONCE per position: the caller stamps a single-fire flag on success
 * and only alerts on the FIRST failure, so this can never become per-cycle spam —
 * which is the whole point, the live CAT bug alerted every single cycle.
 *
 * @param {Object} p
 * @param {string} p.symbol
 * @param {string} p.side
 * @param {number} p.sharesTotal   — the whole position (1 for the CAT case)
 * @param {number} p.entry
 * @param {number} p.bePrice       — the break-even stop that was placed
 * @param {number} [p.rsi]         — RSI(14) at the trigger bar
 * @param {string} [p.triggerDate]
 * @param {number} [p.origStop]    — the stop it moved FROM
 * @param {boolean} p.stopPlaced   — false = the BE placement failed
 * @param {string} [p.error]
 * @param {boolean} [p.reprotected]
 * @param {string} [p.mode]
 */
export async function alertTp1Unhalvable({
  symbol, side, sharesTotal, entry, bePrice, rsi, triggerDate,
  origStop, stopPlaced, error, reprotected, mode,
}) {
  const modeTag = formatModeTag(mode);
  const dirWord = String(side || '').toLowerCase() === 'short' ? 'below' : 'above';
  if (stopPlaced === false) {
    const protLine = reprotected === true
      ? `🛡️ Re-protected at the ORIGINAL stop${origStop != null ? ` $${Number(origStop).toFixed(2)}` : ''} — the position is NOT naked. The bot retries the break-even move next run.`
      : '🚨 <b>RE-PROTECT ALSO FAILED — the position may be UNPROTECTED. CHECK ALPACA NOW.</b>';
    return sendMessage([
      `⚠️ <b>SID COULD NOT MOVE A STOP TO BREAK-EVEN</b> ${modeTag}`,
      ``,
      `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}${sharesTotal != null ? ` ${sharesTotal} sh` : ''}`,
      `TP1 could not be halved (the position is too small to split), so the plan was to move the stop to break-even instead of selling.`,
      ``,
      `<b>Error:</b> ${escape(error)}`,
      protLine,
    ].filter(Boolean).join('\n'));
  }
  return sendMessage([
    `🔒 <b>SID TP1 NOT HALVABLE — STOP MOVED TO BREAK-EVEN</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}${sharesTotal != null ? ` ${sharesTotal} sh` : ''}`,
    rsi != null ? `RSI(14) reached ${Number(rsi).toFixed(1)}${triggerDate ? ` on ${escape(triggerDate)}` : ''} — the TP1 trigger.` : '',
    ``,
    `<b>Nothing was sold.</b> A ${sharesTotal === 1 ? 'single-share' : 'position this size'} cannot be halved, so there is no 50% to bank.`,
    origStop != null
      ? `Stop moved <b>$${Number(origStop).toFixed(2)} → $${Number(bePrice).toFixed(2)}</b> (break-even, 1c ${dirWord} the $${Number(entry).toFixed(2)} entry) on the FULL position.`
      : `Stop moved to <b>$${Number(bePrice).toFixed(2)}</b> (break-even) on the FULL position.`,
    `The trade now runs on to TP2 (50-day / 200-day SMA) or exits at break-even.`,
    ``,
    `<i>TP1 does two jobs — bank half and de-risk. With one share only the de-risk is possible, so that is what the bot does. No P&amp;L was booked and no trade-log row was written, because there was no fill.</i>`,
  ].filter(Boolean).join('\n'));
}

// ── v2.6.0 QUEUE-FOR-OPEN EXITS ─────────────────────────────────────────

/**
 * An exit ripened while the market was CLOSED, so the bot handed it to the
 * broker to execute at the next open (the IBM 2026-09-09 case). Informational —
 * this is the SUCCESS path, not an alarm.
 */
export async function alertExitQueuedForOpen({ symbol, side, shares, reason, timeInForce, orderId, mode }) {
  const modeTag = formatModeTag(mode);
  const msg = [
    `⏭ <b>SID EXIT QUEUED FOR THE OPEN</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}`,
    shares != null ? `Shares: ${shares}` : '',
    reason ? `Trigger: ${escape(reason)}` : '',
    ``,
    `The market was closed, so the exit was submitted to Alpaca as a market order (<code>${escape(timeInForce)}</code>) that the broker executes at the <b>next market open</b>.`,
    orderId ? `Order: <code>${escape(orderId)}</code>` : '',
    ``,
    `<i>No resting stop until it fills — by design, a stop would hold the shares and block this order. The exposure is the overnight gap on a position we are exiting anyway.</i>`,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * The queue-for-open SUBMISSION was rejected by the broker. The bot has fallen
 * back to the pre-v2.6.0 behaviour (re-protect with a stop, retry next run), so
 * the position is NOT naked — but it is also not exiting yet.
 */
export async function alertExitQueueFailed({ symbol, side, shares, reason, timeInForce, error, reprotected, pdtSafe, mode }) {
  const modeTag = formatModeTag(mode);
  const protLine = pdtSafe
    ? 'ℹ️ PDT-safe position — no broker stop by design; the daily poll is the protection and will retry the queue.'
    : reprotected === true
      ? '🛡️ Position RE-PROTECTED with a stop — it is NOT naked. The bot retries the queue next run.'
      : '🚨 <b>RE-PROTECT ALSO FAILED — the position may be UNPROTECTED. CHECK ALPACA NOW.</b>';
  const msg = [
    `⚠️ <b>SID COULD NOT QUEUE AN EXIT FOR THE OPEN</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}`,
    shares != null ? `Shares: ${shares}` : '',
    reason ? `Trigger: ${escape(reason)}` : '',
    timeInForce ? `Tried time-in-force: <code>${escape(timeInForce)}</code>` : '',
    ``,
    `<b>Error:</b> ${escape(error)}`,
    protLine,
    ``,
    `<i>Alpaca rejects an OPG order submitted between 09:28 and 19:00 ET; the bot alternates to a plain queued market order on the next attempt. If this repeats for more than a day, check Alpaca for a resting order still holding the shares.</i>`,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

/**
 * A queued exit was CANCELLED / REJECTED / EXPIRED at the broker before it
 * filled. This is the one genuinely dangerous state in the queue-for-open
 * design (an exit that is neither resting nor protected), so it is loud.
 */
export async function alertPendingExitDropped({ symbol, side, shares, reason, brokerStatus, reprotected, pdtSafe, mode }) {
  const modeTag = formatModeTag(mode);
  const protLine = pdtSafe
    ? 'ℹ️ PDT-safe position — no broker stop by design; the daily poll protects it and re-queues the exit.'
    : reprotected === true
      ? '🛡️ Position IMMEDIATELY RE-PROTECTED with a stop. The bot re-queues the exit next run.'
      : '🚨 <b>RE-PROTECT FAILED — the position may be UNPROTECTED with no exit resting. CHECK ALPACA NOW.</b>';
  const msg = [
    `🆘 <b>SID QUEUED EXIT WAS DROPPED</b> ${modeTag}`,
    ``,
    `<b>${escape(symbol)}</b> — ${String(side || '').toUpperCase()}`,
    shares != null ? `Shares: ${shares}` : '',
    reason ? `Trigger: ${escape(reason)}` : '',
    `Broker status: <code>${escape(brokerStatus)}</code>`,
    ``,
    protLine,
    ``,
    `<i>An on-open order that goes unfilled in the opening auction is cancelled by the exchange. The bot re-queues the exit on its next cycle.</i>`,
  ].filter(Boolean).join('\n');
  return sendMessage(msg);
}

// ── Internals ───────────────────────────────────────────────────────────

function formatModeTag(mode) {
  if (!mode || mode === 'dry_run') return '<i>[DRY RUN]</i>';
  if (mode === 'paper')            return '<i>[PAPER]</i>';
  if (mode === 'live')             return '<b>[LIVE]</b>';
  return `<i>[${mode}]</i>`;
}

function escape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Best-effort send. Returns { sent: boolean, reason?: string } — never throws.
 * Logs to console on failure but never blocks the caller.
 *
 * @param {string} text
 * @param {Object} [opts]
 * @param {Object} [opts.replyMarkup] — Telegram reply_markup (e.g. an inline
 *   keyboard). Added v2.3.0 for the Yes/No approval buttons. Omit for plain msgs.
 */
export async function sendMessage(text, opts = {}) {
  if (!TG_ENABLED) return { sent: false, reason: 'TELEGRAM_ALERTS_ENABLED=false' };
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) {
    return { sent: false, reason: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set' };
  }

  const url = `${TG_API_BASE}/bot${TG_BOT_TOKEN}/sendMessage`;
  const body = {
    chat_id: TG_CHAT_ID,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: false,
  };
  if (opts && opts.replyMarkup) body.reply_markup = opts.replyMarkup;

  let attempt = 0;
  while (attempt <= TG_MAX_RETRIES) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) return { sent: true };
      const text = await res.text();
      console.warn(`[Telegram] HTTP ${res.status} attempt ${attempt + 1}: ${text.slice(0, 200)}`);
      if (res.status === 429 || res.status >= 500) {
        // backoff + retry
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        attempt++;
        continue;
      }
      return { sent: false, reason: `HTTP ${res.status}` };
    } catch (err) {
      console.warn(`[Telegram] Send failed attempt ${attempt + 1}: ${err.message}`);
      attempt++;
      if (attempt > TG_MAX_RETRIES) return { sent: false, reason: err.message };
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  return { sent: false, reason: 'max retries exceeded' };
}

// ── CLI quick test ──────────────────────────────────────────────────────
// Run `node telegram-alerts.js test` to send a test message and verify
// your setup. The bot run does NOT do this — it's a manual sanity check.

if (process.argv[1] && process.argv[1].endsWith('telegram-alerts.js') && process.argv[2] === 'test') {
  (async () => {
    console.log('Sending Telegram test message...');
    console.log(`Bot token set:  ${TG_BOT_TOKEN ? 'yes' : 'NO — set TELEGRAM_BOT_TOKEN'}`);
    console.log(`Chat ID set:    ${TG_CHAT_ID ? 'yes' : 'NO — set TELEGRAM_CHAT_ID'}`);
    console.log(`Alerts enabled: ${TG_ENABLED}`);
    const result = await sendMessage(
      '✅ <b>SID Telegram test</b>\n\nIf you see this, your bot/chat config is working.\n\nNo trades have been placed.'
    );
    console.log(result.sent ? 'OK — check Telegram' : `FAIL — ${result.reason}`);
    process.exit(result.sent ? 0 : 1);
  })();
}
