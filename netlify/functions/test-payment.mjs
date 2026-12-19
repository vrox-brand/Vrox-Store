import { getStore } from '@netlify/blobs';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  const expected = process.env.VROX_TEST_ADMIN_CODE;
  if (!expected || expected.length < 16) return json(503, { error: 'Test backend is not configured. Set VROX_TEST_ADMIN_CODE in Netlify.' });
  let body;
  try { body = JSON.parse(req.body || '{}'); } catch { return json(400, { error: 'Invalid JSON.' }); }
  const supplied = typeof body.adminCode === 'string' ? body.adminCode : '';
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return json(403, { error: 'Admin test code is incorrect.' });
  if (body.currency !== 'INR' || !Number.isSafeInteger(body.amountPaise) || body.amountPaise < 100 || body.amountPaise > 100000000) {
    return json(400, { error: 'Invalid test amount.' });
  }
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 20) return json(400, { error: 'Invalid test items.' });

  // Test-only replay protection. This does not process or verify a real payment.
  const store = getStore('vrox-test-payment-uses');
  const codeHash = createHash('sha256').update(expected).digest('hex');
  const key = `used-${codeHash}`;
  const alreadyUsed = await store.get(key, { type: 'json' });
  if (alreadyUsed) return json(409, { error: 'This one-time admin test code has already been used.' });
  const reference = `VROX-TEST-${randomUUID()}`;
  await store.setJSON(key, { usedAt: new Date().toISOString(), reference });
  return json(200, {
    status: 'TEST_SIMULATED_SUCCESS',
    reference,
    amountPaise: body.amountPaise,
    note: 'No real payment was collected. Do not fulfil this order or send it to Qikink.'
  });
};
