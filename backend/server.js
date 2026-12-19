import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const app = express();
const PORT = process.env.PORT || 10000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN;
const API_VERSION = '2025-01-01';
// Keep this deployment sandbox-only. Production payments require a separately reviewed adult-managed release.
const cashfreeBase = () => 'https://sandbox.cashfree.com/pg';

const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
for (const key of required) if (!process.env[key]) console.warn(`Missing environment variable: ${key}`);
const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

app.use(cors({ origin: (origin, cb) => {
  if (!origin || !FRONTEND_ORIGIN || origin === FRONTEND_ORIGIN) return cb(null, true);
  return cb(new Error('Origin not allowed'));
}, methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'] }));
app.use('/api/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json({ limit: '100kb' }));

const VALID_STATES = new Set(['Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal','Andaman and Nicobar Islands','Chandigarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu and Kashmir','Ladakh','Lakshadweep','Puducherry']);

const CATALOG = {
  '1': { name: "Boy's Crew Neck T-Shirt", price: 349, variants: [
    ['White','13Yrs','BRnHs-Wh-13Yrs'],['SkyBlue','13Yrs','BRnHs-Sb-13Yrs'],['Bottle Green','13Yrs','BRnHs-Gn-13Yrs'],['Royal Blue','13Yrs','BRnHs-Rb-13Yrs'],['Petrol Blue','13Yrs','BRnHs-pb-13Yrs'],['Mustard Yellow','13Yrs','BRnHs-MYl-13Yrs']] },
  '2': { name: 'Unisex Classic Crew T-Shirt — Chrome Crown', price: 599, variants: [['Black','XS','MRnHs-Bk-XS']] },
  '3': { name: "Unisex Classic Crew T-Shirt — Don't Forget to Smile", price: 649, variants: [['Black','XS','MRnHs-Bk-XS']] },
  '4': { name: 'Unisex Raglan T-Shirt', price: 849, variants: [
    ['Black Charcoal Melange','S','MRgFs-BkCm-S'],['Black Charcoal Melange','M','MRgFs-BkCm-M'],['Black Charcoal Melange','L','MRgFs-BkCm-L'],['Black Charcoal Melange','XL','MRgFs-BkCm-XL'],
    ['Black White','S','MRgFs-BkWh-S'],['Black White','M','MRgFs-BkWh-M'],['Black White','L','MRgFs-BkWh-L'],['Black White','XL','MRgFs-BkWh-XL']] },
  '5': { name: 'Unisex Acid Washed Oversized Tee', price: 899, variants: [
    ['Black','S','UAOsMrnhs-Bk-S'],['Black','M','UAOsMrnhs-Bk-M'],['Black','L','UAOsMrnhs-Bk-L'],['Black','XL','UAOsMrnhs-Bk-XL'],['Black','XXL','UAOsMrnhs-Bk-XXL']] }
};

async function requireUser(req, res, next) {
  try {
    if (!supabase) return res.status(503).json({ error: 'Backend database is not configured.' });
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Please sign in again.' });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Your session is invalid or expired. Please sign in again.' });
    req.user = data.user;
    next();
  } catch (e) { next(e); }
}

function cashfreeHeaders() {
  if (!process.env.CASHFREE_APP_ID || !process.env.CASHFREE_SECRET_KEY) throw new Error('Payment gateway is not configured yet.');
  return { 'x-client-id': process.env.CASHFREE_APP_ID, 'x-client-secret': process.env.CASHFREE_SECRET_KEY, 'x-api-version': API_VERSION, 'Content-Type': 'application/json', Accept: 'application/json' };
}
async function cashfreeRequest(path, options = {}) {
  const response = await fetch(`${cashfreeBase()}${path}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(15000),
    headers: { ...cashfreeHeaders(), ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.message || data.type || `Payment provider returned ${response.status}`);
    err.status = response.status >= 400 && response.status < 500 ? 502 : 503;
    throw err;
  }
  return data;
}
function money(n) { return Number(n).toFixed(2); }
function splitName(full) { const bits = String(full || '').trim().split(/\s+/); return { first_name: bits.shift() || '', last_name: bits.join(' ') || '-' }; }
function makeOrderId() { return `vx${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`.slice(0, 45); }

app.get('/health', (_req, res) => res.json({ ok: true, service: 'vrox-api' }));

app.post('/api/checkout/create', requireUser, async (req, res, next) => {
  try {
    if (!process.env.CASHFREE_APP_ID || !process.env.CASHFREE_SECRET_KEY) return res.status(503).json({ error: 'Secure payments are not activated yet.' });
    // Checkout can be tested with Cashfree sandbox while Qikink remains disabled. No order is sent to fulfilment unless QIKINK_ENABLED=true.
    const { items, customer } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 20) return res.status(400).json({ error: 'Your cart is empty or invalid.' });
    const c = customer || {};
    const phone = String(c.phone || '').replace(/\D/g, '');
    const pin = String(c.pin || '');
    if (!c.name || !/^[6-9]\d{9}$/.test(phone) || !/^\S+@\S+\.\S+$/.test(c.email || '') || !c.address1 || !c.city || !VALID_STATES.has(c.state) || !/^[1-9]\d{5}$/.test(pin)) return res.status(400).json({ error: 'Please complete all delivery details correctly.' });

    const normalized = [];
    for (const item of items) {
      const product = CATALOG[String(item.id)];
      const qty = Number(item.quantity);
      if (!product || !Number.isInteger(qty) || qty < 1 || qty > 10) return res.status(400).json({ error: 'One or more cart items are invalid.' });
      const variant = product.variants.find(v => v[0] === item.color && v[1] === item.size);
      if (!variant) return res.status(400).json({ error: `Invalid size or colour for ${product.name}.` });
      normalized.push({ product_id: String(item.id), name: product.name, color: variant[0], size: variant[1], qikink_sku: variant[2], quantity: qty, unit_price: product.price });
    }
    const subtotal = normalized.reduce((sum, x) => sum + x.unit_price * x.quantity, 0);
    const discount = req.body.discountCode === 'VROX10' ? Math.round(subtotal * 0.10) : 0;
    const shipping = subtotal - discount >= 999 ? 0 : 79;
    const amount = Number((subtotal - discount + shipping).toFixed(2));
    const orderId = makeOrderId();
    const orderNumber = `VX${crypto.randomBytes(6).toString('hex')}`.slice(0, 14).toUpperCase();
    const name = splitName(c.name);
    const shippingAddress = { ...name, address1: String(c.address1).slice(0, 90), address2: String(c.area || '').slice(0, 90), city: String(c.city), province: String(c.state), zip: pin, country_code: 'IN', phone, email: String(c.email).toLowerCase() };

    const { error: insertError } = await supabase.from('vrox_orders').insert({
      user_id: req.user.id, order_id: orderId, qikink_order_number: orderNumber,
      items: normalized, shipping_address: shippingAddress, subtotal, discount, shipping_fee: shipping,
      total_amount: amount, currency: 'INR', payment_status: 'PENDING', fulfillment_status: 'NOT_SUBMITTED'
    });
    if (insertError) throw insertError;

    try {
      const payment = await cashfreeRequest('/orders', { method: 'POST', body: JSON.stringify({
        order_id: orderId, order_amount: amount, order_currency: 'INR',
        customer_details: { customer_id: `vx_${req.user.id.slice(0, 32)}`, customer_name: String(c.name).slice(0, 100), customer_email: String(c.email).toLowerCase(), customer_phone: phone },
        order_meta: { return_url: `${process.env.FRONTEND_ORIGIN}/?payment_return=1&order_id=${encodeURIComponent(orderId)}`, notify_url: `${process.env.BACKEND_PUBLIC_URL}/api/payments/webhook` },
        order_note: 'VROX clothing order'
      }) });
      if (!payment.payment_session_id) throw new Error('Payment provider did not return a checkout session.');
      const { error: updateError } = await supabase.from('vrox_orders')
        .update({ cashfree_payment_session_id: payment.payment_session_id, updated_at: new Date().toISOString() })
        .eq('order_id', orderId);
      if (updateError) throw updateError;
      res.json({ orderId, paymentSessionId: payment.payment_session_id, paymentMode: 'sandbox' });
    } catch (paymentError) {
      await supabase.from('vrox_orders')
        .update({ payment_status: 'FAILED', updated_at: new Date().toISOString() })
        .eq('order_id', orderId).eq('payment_status', 'PENDING');
      throw paymentError;
    }
  } catch (e) { next(e); }
});

let qikinkTokenCache = null;
let qikinkTokenExpiry = 0;
function qikinkConfig() {
  const sandbox = process.env.QIKINK_SANDBOX_MODE === 'true';
  const clientId = process.env.QIKINK_CLIENT_ID;
  const secret = sandbox ? process.env.QIKINK_SANDBOX_SECRET : process.env.QIKINK_CLIENT_SECRET;
  const baseUrl = sandbox ? 'https://sandbox.qikink.com' : 'https://api.qikink.com';
  if (!clientId || !secret) throw new Error(sandbox ? 'Qikink sandbox credentials are not configured.' : 'Qikink live credentials are not configured.');
  return { sandbox, clientId, secret, baseUrl };
}
async function getQikinkToken(forceRefresh = false) {
  const config = qikinkConfig();
  if (!forceRefresh && qikinkTokenCache && Date.now() < qikinkTokenExpiry) return qikinkTokenCache;
  const form = new URLSearchParams({ ClientId: config.clientId, client_secret: config.secret });
  const r = await fetch(`${config.baseUrl}/api/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form, signal: AbortSignal.timeout(15000)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.Accesstoken) throw new Error(data.message || data.error || `Qikink authentication failed (${r.status}).`);
  qikinkTokenCache = data.Accesstoken;
  qikinkTokenExpiry = Date.now() + ((Number(data.expires_in) || 3600) - 300) * 1000;
  return qikinkTokenCache;
}
async function submitToQikink(order) {
  const sandbox = process.env.QIKINK_SANDBOX_MODE === 'true';
  if (sandbox ? process.env.QIKINK_SANDBOX_ENABLED !== 'true' : process.env.QIKINK_ENABLED !== 'true') {
    throw new Error(sandbox ? 'Qikink sandbox order submission is disabled.' : 'Qikink live order submission is disabled.');
  }
  const config = qikinkConfig();
  const token = await getQikinkToken();
  let lineItems;
  if (sandbox) {
    const designLink = process.env.QIKINK_SANDBOX_DESIGN_LINK;
    const mockupLink = process.env.QIKINK_SANDBOX_MOCKUP_LINK || designLink;
    const printTypeId = Number(process.env.QIKINK_SANDBOX_PRINT_TYPE_ID || '5');
    if (!designLink || !/^https:\/\//i.test(designLink) || !mockupLink || !/^https:\/\//i.test(mockupLink) || !Number.isInteger(printTypeId)) {
      throw new Error('Qikink sandbox design/mockup URLs and a valid print type ID must be configured before test orders.');
    }
    lineItems = order.items.map(x => ({
      search_from_my_products: 0, sku: x.qikink_sku, quantity: String(x.quantity), price: String(x.unit_price),
      print_type_id: printTypeId,
      designs: [{
        design_code: `VROXTEST${String(x.product_id).replace(/[^a-z0-9]/gi, '').slice(0, 8)}`,
        width_inches: process.env.QIKINK_SANDBOX_DESIGN_WIDTH || '10',
        height_inches: process.env.QIKINK_SANDBOX_DESIGN_HEIGHT || '10',
        placement_sku: process.env.QIKINK_SANDBOX_PLACEMENT_SKU || 'fr',
        design_link: designLink, mockup_link: mockupLink
      }]
    }));
  } else {
    lineItems = order.items.map(x => ({
      search_from_my_products: 1, sku: x.qikink_sku, quantity: String(x.quantity), price: String(x.unit_price)
    }));
  }
  const qikinkPayload = {
    order_number: String(order.qikink_order_number).slice(0, 15),
    qikink_shipping: '1', gateway: 'Prepaid',
    total_order_value: String(order.items.reduce((sum, x) => sum + x.unit_price * x.quantity, 0)),
    line_items: lineItems,
    shipping_address: order.shipping_address
  };
  const send = async accessToken => fetch(`${config.baseUrl}/api/order/create`, {
    method: 'POST',
    headers: { ClientId: config.clientId, Accesstoken: accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(qikinkPayload), signal: AbortSignal.timeout(20000)
  });
  let r = await send(token);
  let data = await r.json().catch(() => ({}));
  if (r.status === 401) {
    const refreshed = await getQikinkToken(true);
    r = await send(refreshed);
    data = await r.json().catch(() => ({}));
  }
  if (!r.ok || !(String(data.status_code) === '200' || data.order_id)) {
    throw new Error(data.message || data.error || `Qikink returned ${r.status}`);
  }
  return String(data.order_id);
}

function verifyCashfreeWebhook(req) {
  const signature = req.headers['x-webhook-signature'];
  const timestamp = req.headers['x-webhook-timestamp'];
  if (!signature || !timestamp || !process.env.CASHFREE_SECRET_KEY) return false;
  const expected = crypto.createHmac('sha256', process.env.CASHFREE_SECRET_KEY).update(String(timestamp) + req.body.toString('utf8')).digest('base64');
  const a = Buffer.from(signature); const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
app.post('/api/payments/webhook', async (req, res) => {
  try {
    if (!verifyCashfreeWebhook(req)) return res.status(400).send('Invalid webhook signature');
    const event = JSON.parse(req.body.toString('utf8'));
    const orderId = event?.data?.order?.order_id;
    if (!orderId) return res.status(200).send('Ignored');
    // Never fulfil from the browser or webhook payload alone: re-fetch the order from Cashfree.
    const verified = await cashfreeRequest(`/orders/${encodeURIComponent(orderId)}`);
    if (verified.order_status !== 'PAID') return res.status(200).send('Payment not paid');
    const { data: order, error } = await supabase.from('vrox_orders').select('*').eq('order_id', orderId).maybeSingle();
    if (error || !order) return res.status(404).send('Order not found');
    if (Number(verified.order_amount) !== Number(order.total_amount) || verified.order_currency !== 'INR') return res.status(400).send('Amount mismatch');
    if (order.payment_status === 'PAID' && order.fulfillment_status !== 'NOT_SUBMITTED') return res.status(200).send('Already processed');
    const { error: paidError } = await supabase.from('vrox_orders')
      .update({ payment_status: 'PAID', paid_at: order.paid_at || new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('order_id', orderId).neq('payment_status', 'PAID');
    if (paidError) throw paidError;
    // Use the mode-specific switch: sandbox orders must never depend on the live fulfilment flag.
    const qikinkSubmissionEnabled = process.env.QIKINK_SANDBOX_MODE === 'true'
      ? process.env.QIKINK_SANDBOX_ENABLED === 'true'
      : process.env.QIKINK_ENABLED === 'true';
    if (!qikinkSubmissionEnabled) return res.status(200).send('Payment verified; Qikink fulfilment is disabled.');
    // Claim the order before calling Qikink so duplicate webhooks cannot submit it twice.
    const { data: claimed, error: claimError } = await supabase.from('vrox_orders').update({ fulfillment_status: 'SUBMITTING' }).eq('order_id', orderId).eq('fulfillment_status', 'NOT_SUBMITTED').select('*').maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return res.status(200).send('Already claimed');
    try {
      const qikinkId = await submitToQikink(claimed);
      await supabase.from('vrox_orders').update({ qikink_order_id: qikinkId, fulfillment_status: 'SUBMITTED' }).eq('order_id', orderId);
    } catch (e) {
      await supabase.from('vrox_orders').update({ fulfillment_status: 'NEEDS_ATTENTION', fulfillment_error: String(e.message).slice(0, 500) }).eq('order_id', orderId);
      console.error('Paid order needs Qikink attention:', orderId, e.message);
    }
    return res.status(200).send('Processed');
  } catch (e) { console.error('Webhook processing error:', e.message); return res.status(500).send('Webhook processing failed'); }
});

app.get('/api/orders', requireUser, async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('vrox_orders')
      .select('order_id,items,total_amount,currency,payment_status,fulfillment_status,qikink_order_id,created_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json({ orders: data || [] });
  } catch (e) { next(e); }
});

app.get('/api/checkout/status/:orderId', requireUser, async (req, res, next) => {
  try {
    const { data: order, error } = await supabase.from('vrox_orders')
      .select('order_id,payment_status,fulfillment_status,qikink_order_id,total_amount,currency,created_at')
      .eq('order_id', req.params.orderId).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    // Reconcile against Cashfree's server-side order record; never trust the browser redirect.
    if (order.payment_status !== 'PAID') {
      const remote = await cashfreeRequest(`/orders/${encodeURIComponent(order.order_id)}`);
      if (remote.order_currency !== order.currency || Number(remote.order_amount) !== Number(order.total_amount)) {
        return res.status(409).json({ error: 'Payment amount verification failed. Please contact support.' });
      }
      if (remote.order_status === 'PAID') {
        const { error: updateError } = await supabase.from('vrox_orders')
          .update({ payment_status: 'PAID', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('order_id', order.order_id).neq('payment_status', 'PAID');
        if (updateError) throw updateError;
        order.payment_status = 'PAID';
      } else if (remote.order_status === 'EXPIRED') {
        const { error: updateError } = await supabase.from('vrox_orders')
          .update({ payment_status: 'FAILED', updated_at: new Date().toISOString() })
          .eq('order_id', order.order_id).eq('payment_status', 'PENDING');
        if (updateError) throw updateError;
        order.payment_status = 'FAILED';
      }
    }
    delete order.total_amount;
    delete order.currency;
    res.json(order);
  } catch (e) { next(e); }
});

app.get('/ready', async (_req, res) => {
  try {
    if (!supabase) return res.status(503).json({ ok: false, database: false });
    const { error } = await supabase.from('vrox_orders').select('order_id').limit(1);
    if (error) throw error;
    const cashfreeConfigured = Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
    const qikinkSandboxConfigured = Boolean(process.env.QIKINK_CLIENT_ID && process.env.QIKINK_SANDBOX_SECRET && process.env.QIKINK_SANDBOX_DESIGN_LINK && process.env.QIKINK_SANDBOX_MOCKUP_LINK);
    const qikinkLiveConfigured = Boolean(process.env.QIKINK_CLIENT_ID && process.env.QIKINK_CLIENT_SECRET);
    res.json({
      ok: true, database: true, cashfreeConfigured,
      qikinkSandboxConfigured,
      qikinkSandboxEnabled: process.env.QIKINK_SANDBOX_ENABLED === 'true',
      qikinkLiveConfigured,
      qikinkLiveEnabled: process.env.QIKINK_ENABLED === 'true',
      qikinkMode: process.env.QIKINK_SANDBOX_MODE === 'true' ? 'sandbox' : 'live'
    });
  } catch (e) {
    console.error('Readiness check failed:', e.message);
    res.status(503).json({ ok: false, database: false });
  }
});

app.use((err, _req, res, _next) => {
  console.error(err?.message || err);
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({ error: status === 500 ? 'Server error. Please try again.' : (err?.message || 'The request could not be completed.') });
});
app.listen(PORT, '0.0.0.0', () => console.log(`VROX API listening on ${PORT}`));
