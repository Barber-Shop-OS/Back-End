// Simulador da AbacatePay v2 só para a homologação local (docker-compose.staging.yml): produtos, cliente,
// checkout com página de pagamento e webhook assinado como o provedor real.
const http = require('http');
const crypto = require('crypto');

const { WEBHOOK_URL, WEBHOOK_SECRET, WEBHOOK_PUBLIC_KEY, PUBLIC_URL } = process.env;
const products = [];
const customers = new Map();
const checkouts = new Map();
const id = (prefix) => `${prefix}_${crypto.randomUUID().slice(0, 12)}`;

const sendWebhook = async (event, data) => {
  const body = JSON.stringify({ id: id('evt'), event, apiVersion: 2, devMode: true, data });
  const signature = crypto.createHmac('sha256', WEBHOOK_PUBLIC_KEY).update(body).digest('base64');
  const res = await fetch(`${WEBHOOK_URL}?webhookSecret=${encodeURIComponent(WEBHOOK_SECRET)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': signature },
    body,
  });
  if (!res.ok) throw new Error(`webhook ${event}: HTTP ${res.status}`);
};

const api = {
  'POST /products/create': (body) => {
    if (products.some((p) => p.externalId === body.externalId)) throw new Error('Product already exists');
    const product = { id: id('prod'), ...body };
    products.push(product);
    return product;
  },
  'GET /products/list': () => products,
  'POST /customers/create': (body) => {
    const customer = { id: id('cust'), ...body };
    customers.set(customer.id, customer);
    return customer;
  },
  'POST /subscriptions/create': (body) => {
    const product = products.find((p) => p.id === body.items[0].id);
    if (!product || !customers.has(body.customerId)) throw new Error('Product or customer not found');
    const checkout = { id: id('bill'), amount: product.price, status: 'PENDING', ...body };
    checkout.url = `${PUBLIC_URL}/pay/${checkout.id}`;
    checkouts.set(checkout.id, checkout);
    return checkout;
  },
  'POST /subscriptions/change-plan': (body) => ({ id: body.id }),
  'POST /subscriptions/cancel': (body) => ({ id: body.id, status: 'CANCELLED' }),
  'POST /customer-portal/create': (body) => ({ id: id('cpl'), url: `${PUBLIC_URL}/portal/${body.customerId}` }),
};

const handle = async (req, res, raw) => {
  const url = new URL(req.url, PUBLIC_URL);
  const pay = /^\/pay\/([\w-]+)$/.exec(url.pathname);
  if (pay) {
    const checkout = checkouts.get(pay[1]);
    if (!checkout) return res.writeHead(404).end();
    if (req.method === 'POST') {
      await sendWebhook('subscription.completed', {
        subscription: { id: id('subs'), amount: checkout.amount, status: 'ACTIVE' },
        customer: { id: checkout.customerId },
        checkout: { id: checkout.id, externalId: checkout.externalId, items: checkout.items, customerId: checkout.customerId, paidAmount: checkout.amount },
      });
      return res.writeHead(303, { Location: checkout.completionUrl }).end();
    }
    return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<form method="post"><button>Pagar (simulado)</button></form>');
  }
  const reply = (status, payload) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
  if (req.headers.authorization !== 'Bearer abc_dev_staging') return reply(401, { success: false, error: 'Unauthorized', data: null });
  const route = api[`${req.method} ${url.pathname.replace(/^\/v2/, '')}`];
  if (!route) return reply(404, { success: false, error: 'Not found', data: null });
  try {
    return reply(200, { success: true, error: null, data: route(raw ? JSON.parse(raw) : {}) });
  } catch (error) {
    return reply(400, { success: false, error: error.message, data: null });
  }
};

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => handle(req, res, raw).catch((error) => res.writeHead(500).end(error.message)));
  })
  .listen(4400);
