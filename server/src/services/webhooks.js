import crypto from 'node:crypto';
import { db, now, json } from '../db.js';

export const EVENTS = ['user.created', 'user.approved', 'user.limit_reached', 'group.changed', 'upload.checked', 'invite.used'];
const MAX_ATTEMPTS = 6;

export function emit(event, data) {
  const hooks = db.prepare('SELECT * FROM webhooks WHERE active = 1').all().filter((h) => json(h.events, []).includes(event));
  const payload = JSON.stringify({ event, at: new Date().toISOString(), data });
  const ins = db.prepare('INSERT INTO webhook_deliveries (webhook_id, event, payload, next_attempt, created_at) VALUES (?, ?, ?, ?, ?)');
  for (const h of hooks) ins.run(h.id, event, payload, now(), now());
  if (hooks.length) setImmediate(processQueue);
}

export function sign(secret, timestamp, body) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export async function deliver(d) {
  const h = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(d.webhook_id);
  if (!h) return;
  const ts = Math.floor(now() / 1000).toString();
  let code = null; let ok = false;
  try {
    const res = await fetch(h.url, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'content-type': 'application/json', 'x-openholybible-event': d.event, 'x-openholybible-timestamp': ts, 'x-openholybible-signature': sign(h.secret, ts, d.payload) },
      body: d.payload,
    });
    code = res.status; ok = res.ok;
  } catch { code = null; }
  const attempts = d.attempts + 1;
  const status = ok ? 'delivered' : attempts >= MAX_ATTEMPTS ? 'failed' : 'retrying';
  const next = now() + Math.min(3600e3, 30e3 * 2 ** attempts);
  db.prepare('UPDATE webhook_deliveries SET status = ?, response_code = ?, attempts = ?, next_attempt = ? WHERE id = ?').run(status, code, attempts, next, d.id);
}

let running = false;
export async function processQueue() {
  if (running) return;
  running = true;
  try {
    const due = db.prepare("SELECT * FROM webhook_deliveries WHERE status IN ('pending', 'retrying') AND next_attempt <= ? ORDER BY id LIMIT 20").all(now());
    for (const d of due) await deliver(d);
    db.prepare('DELETE FROM webhook_deliveries WHERE created_at < ?').run(now() - 30 * 86400e3);
  } finally { running = false; }
}

export function startWebhookWorker() { setInterval(processQueue, 15000).unref(); }
