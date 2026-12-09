// Browser regression checks against a running production frontend. API/auth
// responses are intercepted; no database records or real sessions are changed.
// Usage: node scripts/verify-context.mjs [http://localhost:3100]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const origin = process.argv[2] || 'http://localhost:3100';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = await mkdtemp(join(tmpdir(), 'wedplan-context-'));
const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--no-sandbox', '--disable-gpu-sandbox', '--disable-software-rasterizer',
  '--remote-debugging-port=9223', `--user-data-dir=${profile}`, 'about:blank'],
{ stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
chrome.stderr.on('data', (data) => {
  if (process.env.DEBUG_CONTEXT) process.stderr.write(data);
});
let socket;
const keepAlive = setInterval(() => {}, 1000);
try {
  let tab;
  for (let i = 0; i < 40; i++) {
    try { tab = (await (await fetch('http://127.0.0.1:9223/json/list')).json()).find((t) => t.type === 'page'); } catch {}
    if (tab) break;
    await delay(250);
  }
  assert.ok(tab, 'Chrome debugging endpoint must start');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject); });
  let sequence = 0;
  const pending = new Map();
  const handlers = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiter?.reject(new Error(message.error.message));
      else waiter?.resolve(message.result);
    } else handlers.get(message.method)?.(message.params);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => reject(new Error(`Timed out: ${method}`)), 20000);
    pending.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async (expression, message) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return;
      await delay(100);
    }
    throw new Error(message);
  };
  const user = { _id: 'vendor-verified', name: 'Verified Vendor', email: 'vendor@example.test',
    role: 'vendor', subscriptionPlan: 'free', isBlocked: false, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
  const service = { _id: 'live-service', vendorId: user._id, vendorName: user.name,
    serviceName: 'Database wedding service', category: 'Wedding Venues', description: 'A real API record',
    location: 'Dhaka', price: 1200, images: [], status: 'approved', isActive: true,
    createdAt: '2026-01-01', updatedAt: '2026-01-01' };
  let mode = 'vendor';
  const requests = [];
  const errors = [];
  handlers.set('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.push(JSON.stringify(exceptionDetails)));
  handlers.set('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map((a) => a.value || a.description || '').join(' '));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('wedplan_user_session', JSON.stringify({name:'Stale Administrator',role:'admin'}));
    localStorage.setItem('wedplan_api_token','stale-token');
  ` });
  await send('Fetch.enable', { patterns: [
    { urlPattern: '*://localhost:8000/*' }, { urlPattern: `${origin}/api/auth/*` },
  ] });
  handlers.set('Fetch.requestPaused', async ({ requestId, request }) => {
    const url = new URL(request.url);
    const path = url.pathname;
    requests.push({ path, method: request.method, headers: request.headers });
    let status = 200;
    let body;
    if (request.method === 'OPTIONS') body = {};
    else if (path.endsWith('/get-session')) {
      if (mode === 'auth-failure') { status = 500; body = { message: 'Session unavailable' }; }
      else if (mode === 'guest') body = null;
      else body = { user: { id: user._id, email: user.email, name: user.name },
        session: { token: 'verified-cookie-session', userId: user._id, expiresAt: '2027-01-01' } };
    } else if (path === '/users/token') {
      assert.equal(JSON.parse(request.postData).sessionToken, 'verified-cookie-session');
      body = { token: 'verified-api-token', user };
    } else if (path.endsWith('/sign-out')) { mode = 'guest'; body = { success: true }; }
    else if (path === '/services' && request.method === 'POST') { status = 503; body = { message: 'Database unavailable' }; }
    else if (mode === 'database-failure') { status = 503; body = { message: 'Database unavailable' }; }
    else if (path === '/services') body = [service];
    else if (path === '/bookings' || path === '/transactions') body = [];
    else if (path === '/connect/status') body = { connected: false, status: 'not_started' };
    else body = {};
    await send('Fetch.fulfillRequest', { requestId, responseCode: status,
      responseHeaders: [
        { name: 'Content-Type', value: 'application/json' },
        { name: 'Access-Control-Allow-Origin', value: origin },
        { name: 'Access-Control-Allow-Headers', value: 'Authorization,Content-Type' },
        { name: 'Access-Control-Allow-Methods', value: 'GET,POST,PATCH,DELETE,OPTIONS' },
      ], body: Buffer.from(JSON.stringify(body)).toString('base64') });
  });
  const navigate = async (path) => { await send('Page.navigate', { url: origin + path }); };
  await navigate('/services');
  await until("document.body.innerText.includes('Database wedding service') && document.querySelector('header').innerText.includes('Verified Vendor')", 'Verified session and live services must render');
  assert.equal(await evaluate("document.body.innerText.includes('Stale Administrator')"), false);
  assert.equal(await evaluate("localStorage.getItem('wedplan_user_session')"), null);
  const serviceRequests = requests.filter((r) => r.path === '/services' && r.method === 'GET');
  assert.equal(serviceRequests.filter((r) => !r.headers.Authorization).length, 1, 'One public catalogue request');
  assert.ok(serviceRequests.some((r) => r.headers.Authorization === 'Bearer verified-api-token'));
  assert.equal(requests.some((r) => r.path === '/users' && r.method === 'GET'), false, 'Vendors must not request admin users');
  console.log('PASS: cached identity ignored; verified navbar hydrates; catalogue fetched once; protected requests use verified token');

  await navigate('/dashboard/vendor?tab=add');
  await until("Boolean(document.querySelector('form input[type=number]'))", 'Vendor add-service form must load');
  await evaluate(`(() => {
    const form=document.querySelector('form');
    for(const input of form.querySelectorAll('input, textarea')) {
      if(input.type==='number') continue;
      const value=input.type==='url'?'https://example.test/image.jpg':'Failed write must not appear';
      const proto=input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
  })()`);
  await delay(100);
  await evaluate("document.querySelector('form button[type=submit]').click()");
  await until("document.body.innerText.includes('The service database is unavailable')", 'Failed write must show an error');
  assert.ok((await evaluate('location.search')).includes('tab=add'), 'Failed write must keep the form open');
  assert.equal(await evaluate("document.body.innerText.includes('Service submitted for admin approval.')"), false);
  console.log('PASS: failed service creation shows an error and does not fabricate a successful record');

  const beforeGuest = requests.length;
  mode = 'guest';
  await navigate('/services');
  await until("document.body.innerText.includes('Database wedding service') && document.querySelector('header').innerText.includes('Sign In')", 'Guest catalogue must load');
  assert.equal(requests.slice(beforeGuest).some((r) => ['/bookings','/users','/transactions','/users/token'].includes(r.path)), false);
  console.log('PASS: guests fetch public services without protected data');

  mode = 'auth-failure';
  await navigate('/services');
  await until("document.body.innerText.includes('Database wedding service') && document.querySelector('header').innerText.includes('Sign In')", 'Public services must load even when session restoration fails');
  console.log('PASS: auth failure does not block public catalogue');

  mode = 'database-failure';
  await navigate('/services');
  await until("document.body.innerText.includes('Could Not Load Services')", 'Unavailable database must show error, not empty results');
  mode = 'guest';
  await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.innerText==='Retry Loading Services').click()");
  await until("document.body.innerText.includes('Database wedding service')", 'Retry must recover services');
  assert.deepEqual(errors, [], 'No hydration errors or uncaught browser errors');
  console.log('PASS: database failure and retry recover; no hydration errors or uncaught browser errors');
} finally {
  clearInterval(keepAlive);
  socket?.close();
  chrome.kill();
  await delay(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
