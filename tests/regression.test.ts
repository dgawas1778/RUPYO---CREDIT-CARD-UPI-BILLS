import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';

function runTsxSnippet(code: string, envOverrides: Record<string, string | undefined>): string {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(envOverrides)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code], {
    cwd: process.cwd(),
    env,
    encoding: 'utf8',
    timeout: 25_000,
  });
}

test('1. Redis rate limiter allows within window and returns 429 + Retry-After when exceeded', () => {
  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { createApiApp } from './server/app.ts';

    let rlCount = 0;
    const mockRedis = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '[]');
      res.setHeader('content-type', 'application/json');
      if (req.url === '/pipeline') {
        res.end(JSON.stringify([{ result: null }, { result: null }]));
        return;
      }
      if (parsed[0] === 'EVAL' && String(parsed[3] || '').startsWith('rupyo:rl:')) {
        rlCount += 1;
        res.end(JSON.stringify({ result: [rlCount, 42000] }));
        return;
      }
      res.end(JSON.stringify({ result: 'OK' }));
    });
    await new Promise((r) => mockRedis.listen(0, '127.0.0.1', r));
    const redisPort = mockRedis.address().port;
    process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:' + redisPort;
    process.env.UPSTASH_REDIS_REST_TOKEN = 'unit-token';

    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const appPort = server.address().port;

    try {
      // /api/auth/webauthn/login has rateLimit(20, 60_000) and returns 403 immediately
      for (let i = 0; i < 20; i++) {
        const res = await fetch('http://127.0.0.1:' + appPort + '/api/auth/webauthn/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
        assert.equal(res.status, 403, 'request ' + (i + 1) + ' should pass RL and hit 403');
      }
      const blocked = await fetch('http://127.0.0.1:' + appPort + '/api/auth/webauthn/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      assert.equal(blocked.status, 429);
      const retryAfter = Number(blocked.headers.get('retry-after') || '0');
      assert.ok(retryAfter >= 1, 'Expected Retry-After header');
      console.log('RL_FIXED_WINDOW_OK');
    } finally {
      server.close();
      mockRedis.close();
    }
    `,
    { NODE_ENV: 'production', VERCEL: undefined, VERCEL_ENV: undefined, DEMO_MODE: 'true' }
  );
  assert.match(out, /RL_FIXED_WINDOW_OK/);
});

test('2a. Non-serverless production (NODE_ENV=production) fails closed with 503 when Redis is unconfigured', () => {
  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { createApiApp } from './server/app.ts';

    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;

    try {
      for (const route of ['/api/auth/otp/send', '/api/auth/login-mpin', '/api/auth/webauthn/login']) {
        const res = await fetch('http://127.0.0.1:' + port + route, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mobile: '9820451930', mpin: '2580', purpose: 'login' }),
        });
        const data = await res.json();
        assert.equal(res.status, 503, route + ' must return 503 when Redis missing in production');
        assert.equal(data.code, 'RATE_LIMIT_UNAVAILABLE');
      }
      console.log('PROD_UNCONFIGURED_REDIS_FAIL_CLOSED_OK');
    } finally {
      server.close();
    }
    `,
    {
      NODE_ENV: 'production',
      VERCEL: undefined,
      VERCEL_ENV: undefined,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
      KV_REST_API_URL: undefined,
      KV_REST_API_TOKEN: undefined,
    }
  );
  assert.match(out, /PROD_UNCONFIGURED_REDIS_FAIL_CLOSED_OK/);
});

test('2b. Production Redis outage returns 503 RATE_LIMIT_UNAVAILABLE and never calls next()', () => {
  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { createApiApp } from './server/app.ts';

    const mockRedis = http.createServer(async (req, res) => {
      for await (const _ of req) {}
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ error: 'redis outage' }));
    });
    await new Promise((r) => mockRedis.listen(0, '127.0.0.1', r));
    const redisPort = mockRedis.address().port;
    process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:' + redisPort;
    process.env.UPSTASH_REDIS_REST_TOKEN = 'unit-token';

    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const appPort = server.address().port;

    try {
      const res = await fetch('http://127.0.0.1:' + appPort + '/api/auth/otp/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mobile: '9820451930', purpose: 'login' }),
      });
      const data = await res.json();
      assert.equal(res.status, 503);
      assert.equal(data.code, 'RATE_LIMIT_UNAVAILABLE');

      const loginRes = await fetch('http://127.0.0.1:' + appPort + '/api/auth/login-mpin', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mobile: '9820451930', mpin: '2580' }),
      });
      const loginData = await loginRes.json();
      assert.equal(loginRes.status, 503);
      assert.equal(loginData.code, 'RATE_LIMIT_UNAVAILABLE');
      console.log('PROD_REDIS_OUTAGE_FAIL_CLOSED_OK');
    } finally {
      server.close();
      mockRedis.close();
    }
    `,
    { NODE_ENV: 'production', VERCEL: undefined, VERCEL_ENV: undefined }
  );
  assert.match(out, /PROD_REDIS_OUTAGE_FAIL_CLOSED_OK/);
});

test('3, 4 & 5. Serverless snapshot persistence: success, write outage (503), CAS conflict (503), and lock busy (503)', () => {
  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { createApiApp } from './server/app.ts';

    let storedVersion = null;
    let storedSnapshot = null;
    let lockHolder = null;
    let mode = 'normal'; // 'normal' | 'cas_conflict' | 'write_outage' | 'lock_busy'
    let casAttempts = 0;

    const mockRedis = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      res.setHeader('content-type', 'application/json');

      if (req.url === '/pipeline') {
        res.end(JSON.stringify([{ result: storedVersion }, { result: storedSnapshot }]));
        return;
      }

      const parsed = JSON.parse(bodyStr || '[]');
      const cmd = String(parsed[0] || '');
      const arg1 = String(parsed[1] || '');
      const arg3 = String(parsed[3] || '');

      if (cmd === 'EVAL' && arg3.startsWith('rupyo:rl:')) {
        res.end(JSON.stringify({ result: [1, 60000] }));
        return;
      }
      if (cmd === 'SET' && arg1 === 'rupyo:sqlite:lock') {
        if (mode === 'lock_busy') {
          res.end(JSON.stringify({ result: null }));
          return;
        }
        if (!lockHolder) {
          lockHolder = String(parsed[2] || '');
          res.end(JSON.stringify({ result: 'OK' }));
        } else {
          res.end(JSON.stringify({ result: null }));
        }
        return;
      }
      if (cmd === 'EVAL' && arg3 === 'rupyo:sqlite:lock') {
        if (lockHolder && lockHolder === String(parsed[4] || '')) {
          lockHolder = null;
          res.end(JSON.stringify({ result: 1 }));
        } else {
          res.end(JSON.stringify({ result: 0 }));
        }
        return;
      }
      if (cmd === 'EVAL' && arg3 === 'rupyo:sqlite:version') {
        casAttempts += 1;
        if (mode === 'write_outage') {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'redis write outage' }));
          return;
        }
        if (mode === 'cas_conflict') {
          res.end(JSON.stringify({ result: 0 }));
          return;
        }
        const expected = String(parsed[5] || '');
        if ((!storedVersion && expected === '') || storedVersion === expected) {
          storedSnapshot = String(parsed[6] || '');
          storedVersion = String(parsed[7] || '');
          res.end(JSON.stringify({ result: 1 }));
        } else {
          res.end(JSON.stringify({ result: 0 }));
        }
        return;
      }
      res.end(JSON.stringify({ result: 1 }));
    });

    await new Promise((r) => mockRedis.listen(0, '127.0.0.1', r));
    const redisPort = mockRedis.address().port;
    process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:' + redisPort;
    process.env.UPSTASH_REDIS_REST_TOKEN = 'unit-token';

    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const appPort = server.address().port;

    try {
      // 3. Normal cold-boot + mutation snapshot success
      const okRes = await fetch('http://127.0.0.1:' + appPort + '/api/auth/quick-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      assert.equal(okRes.status, 200);
      assert.ok(storedVersion && storedSnapshot, 'Snapshot must be saved to Redis');
      assert.equal(lockHolder, null, 'Distributed lock must be released after success');
      const savedVersionBeforeConflict = storedVersion;

      // 4. CAS conflict returns 503 PERSISTENCE_CONFLICT and NEVER retries stale data over newer snapshot
      mode = 'cas_conflict';
      const beforeConflictAttempts = casAttempts;
      const conflictRes = await fetch('http://127.0.0.1:' + appPort + '/api/auth/quick-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const conflictData = await conflictRes.json();
      assert.equal(conflictRes.status, 503);
      assert.equal(conflictData.code, 'PERSISTENCE_CONFLICT');
      assert.equal(casAttempts - beforeConflictAttempts, 1, 'CAS conflict must NOT blindly retry stale SQLite data');
      assert.equal(storedVersion, savedVersionBeforeConflict, 'Newer Redis snapshot must remain untouched');
      assert.equal(lockHolder, null, 'Distributed lock must be released after CAS conflict');

      // 5. Write outage returns 503 PERSISTENCE_UNAVAILABLE after single transient retry
      mode = 'write_outage';
      const beforeOutageAttempts = casAttempts;
      const outageRes = await fetch('http://127.0.0.1:' + appPort + '/api/auth/quick-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const outageData = await outageRes.json();
      assert.equal(outageRes.status, 503);
      assert.equal(outageData.code, 'PERSISTENCE_UNAVAILABLE');
      assert.equal(casAttempts - beforeOutageAttempts, 2, 'Transient outage retries once with unchanged CAS version');
      assert.equal(lockHolder, null, 'Distributed lock must be released after write outage');

      // 5b. Distributed lock busy returns 503 CONCURRENT_WRITE_BUSY
      mode = 'lock_busy';
      const busyRes = await fetch('http://127.0.0.1:' + appPort + '/api/auth/quick-access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      const busyData = await busyRes.json();
      assert.equal(busyRes.status, 503);
      assert.equal(busyData.code, 'CONCURRENT_WRITE_BUSY');

      console.log('SNAPSHOT_LIFECYCLE_ALL_OK');
    } finally {
      server.close();
      mockRedis.close();
    }
    `,
    { VERCEL: '1', DEMO_MODE: 'true', NODE_ENV: 'production' }
  );
  assert.match(out, /SNAPSHOT_LIFECYCLE_ALL_OK/);
});

test('6 & 7. Payment authorization, cross-kind blocking, idempotency, demo labels, pending check-status, and removed reconcile', async () => {
  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { createApiApp } from './server/app.ts';
    import { getDb, seedPersonalizedUserAccount } from './server/db.ts';

    const db = getDb();
    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const baseUrl = 'http://127.0.0.1:' + server.address().port;

    const userId = 'usr-regtest-' + Date.now();
    const mobile = '9777' + String(Math.floor(100000 + Math.random() * 899999));

    async function call(method, p, body, token) {
      const headers = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (token) headers['authorization'] = 'Bearer ' + token;
      const res = await fetch(baseUrl + p, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, data };
    }

    try {
      seedPersonalizedUserAccount(db, {
        userId,
        mobile,
        fullName: 'Regression Test User',
        email: userId + '@example.test',
        pan: 'ABCPK1234R',
        mpin: '2580',
        cibilScore: 760,
        profileSeed: 'reg-' + userId,
      });

      const login = await call('POST', '/api/auth/login-mpin', { mobile, mpin: '2580' });
      assert.equal(login.status, 200);
      const token = login.data.sessionToken || login.data.token;
      const initState = await call('GET', '/api/state', undefined, token);
      const bank = initState.data.state.bankAccounts[0];
      const card = initState.data.state.linkedCards.find((c) => c.currentDue > 0) || initState.data.state.linkedCards[0];

      // Missing authGrantId rejected
      const noGrant = await call('POST', '/api/payments/upi', {
        recipientName: 'Swiggy',
        recipientVpa: 'swiggy@rupyo',
        amount: 100,
        sourceBankId: bank.id,
        outcome: 'Success',
      }, token);
      assert.equal(noGrant.status, 403);

      // Manual reconcile removed
      const rec = await call('POST', '/api/payments/any/reconcile', { outcome: 'Success' }, token);
      assert.equal(rec.status, 404);

      // UPI > 1L rejected at authorization
      const overUpi = await call('POST', '/api/auth/authorize-payment', {
        method: 'mpin', mpin: '2580', paymentKind: 'upi', amount: 150000, purpose: 'UPI',
      }, token);
      assert.equal(overUpi.status, 400);

      // Bill grant > 1L allowed up to 10L, rejected on UPI transfer (400 by UPI cap)
      const billGrantHigh = await call('POST', '/api/auth/authorize-payment', {
        method: 'mpin', mpin: '2580', paymentKind: 'bill', amount: 150000, purpose: 'Credit Card',
      }, token);
      assert.equal(billGrantHigh.status, 200);
      const overCapUpi = await call('POST', '/api/payments/upi', {
        recipientName: 'Swiggy',
        recipientVpa: 'swiggy@rupyo',
        amount: 150000,
        sourceBankId: bank.id,
        authGrantId: billGrantHigh.data.authGrantId,
        idempotencyKey: 'idem-cap-' + Date.now(),
      }, token);
      assert.equal(overCapUpi.status, 400);

      // Valid ₹500 bill grant MUST still be rejected on UPI transfer with 403 (cross-kind grant protection)
      const billGrant500 = await call('POST', '/api/auth/authorize-payment', {
        method: 'mpin', mpin: '2580', paymentKind: 'bill', amount: 500, purpose: 'Credit Card',
      }, token);
      assert.equal(billGrant500.status, 200);
      const crossUse = await call('POST', '/api/payments/upi', {
        recipientName: 'Swiggy',
        recipientVpa: 'swiggy@rupyo',
        amount: 500,
        sourceBankId: bank.id,
        authGrantId: billGrant500.data.authGrantId,
        idempotencyKey: 'idem-cross-' + Date.now(),
      }, token);
      assert.equal(crossUse.status, 403);

      // Valid UPI transfer + duplicate idempotency replay + demoTransaction label
      const upiGrant = await call('POST', '/api/auth/authorize-payment', {
        method: 'mpin', mpin: '2580', paymentKind: 'upi', amount: 120, purpose: 'UPI',
      }, token);
      assert.equal(upiGrant.status, 200);
      const upiKey = 'idem-upi-' + Date.now();
      const bal0 = bank.balance;
      const p1 = await call('POST', '/api/payments/upi', {
        recipientName: 'Blue Tokai',
        recipientVpa: 'bluetokai@rupyo',
        amount: 120,
        sourceBankId: bank.id,
        authGrantId: upiGrant.data.authGrantId,
        idempotencyKey: upiKey,
        status: 'Success',
      }, token);
      assert.equal(p1.status, 200);
      assert.equal(p1.data.simulated, true);
      assert.equal(p1.data.demoTransaction, true);
      assert.match(String(p1.data.demoLabel || ''), /Demo transaction/i);

      const p2 = await call('POST', '/api/payments/upi', {
        recipientName: 'Blue Tokai',
        recipientVpa: 'bluetokai@rupyo',
        amount: 120,
        sourceBankId: bank.id,
        authGrantId: upiGrant.data.authGrantId,
        idempotencyKey: upiKey,
      }, token);
      assert.equal(p2.status, 200);
      assert.equal(p2.data.transactionId, p1.data.transactionId);

      // Pending transaction cannot flip prematurely via check-status
      if (p1.data.status === 'Pending') {
        const check = await call('POST', '/api/payments/' + p1.data.transactionId + '/check-status', {}, token);
        assert.equal(check.status, 200);
        assert.equal(check.data.simulated, true);
        assert.equal(check.data.demoTransaction, true);
        assert.equal(check.data.status, 'Pending');
      }

      // Check history recorded & no double debit
      const afterUpi = await call('GET', '/api/state', undefined, token);
      const bankAfter = afterUpi.data.state.bankAccounts.find((b) => b.id === bank.id);
      if (p1.data.status === 'Success') {
        assert.equal(Math.round((bal0 - bankAfter.balance) * 100), 12000);
      } else if (p1.data.status === 'Failed') {
        assert.equal(Math.round((bal0 - bankAfter.balance) * 100), 0);
      }

      // Credit card bill payment + idempotency + demo flag
      if (card && card.currentDue >= 100) {
        const payAmt = Math.min(100, card.currentDue);
        const billGrant = await call('POST', '/api/auth/authorize-payment', {
          method: 'mpin', mpin: '2580', paymentKind: 'bill', amount: payAmt, purpose: 'Credit Card',
        }, token);
        assert.equal(billGrant.status, 200);
        const billKey = 'idem-bill-' + Date.now();
        const b1 = await call('POST', '/api/payments/bill', {
          category: 'Credit Card',
          billerName: card.bankName,
          consumerNumber: card.lastFour,
          cardId: card.id,
          amount: payAmt,
          sourceBankId: bank.id,
          authGrantId: billGrant.data.authGrantId,
          idempotencyKey: billKey,
        }, token);
        assert.equal(b1.status, 200);
        assert.equal(b1.data.simulated, true);
        assert.equal(b1.data.demoTransaction, true);
        const b2 = await call('POST', '/api/payments/bill', {
          category: 'Credit Card',
          billerName: card.bankName,
          consumerNumber: card.lastFour,
          cardId: card.id,
          amount: payAmt,
          sourceBankId: bank.id,
          authGrantId: billGrant.data.authGrantId,
          idempotencyKey: billKey,
        }, token);
        assert.equal(b2.status, 200);
        assert.equal(b2.data.transactionId, b1.data.transactionId);
      }

      console.log('PAYMENT_INTEGRITY_ALL_OK');
    } finally {
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      server.close();
    }
    `,
    { NODE_ENV: 'development', DEMO_MODE: 'true' }
  );
  assert.match(out, /PAYMENT_INTEGRITY_ALL_OK/);
});

test('8. Vercel routing adapter forwards paths, query params, headers, bodies, and JSON 404/400 status codes', () => {
  const vercelConfig = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'));
  const apiRewrite = vercelConfig.rewrites.find((r: { source: string }) => r.source === '/api/(.*)');
  assert.ok(apiRewrite, 'vercel.json must rewrite /api/(.*)');
  assert.equal(apiRewrite.destination, '/api/index?__path=$1');

  const out = runTsxSnippet(
    `
    import http from 'node:http';
    import assert from 'node:assert/strict';
    import { runExpressHandler } from './api/_vercelExpress.ts';

    const server = http.createServer((req, res) => {
      if (req.url?.startsWith('/forced-otp')) {
        void runExpressHandler(req, res, '/api/auth/otp/send');
        return;
      }
      void runExpressHandler(req, res);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;

    try {
      const h = await fetch(base + '/api/index?__path=health&probe=1');
      assert.equal(h.status, 200);
      const hj = await h.json();
      assert.equal(hj.ok, true);

      const cards = await fetch(base + '/api/index?__path=cards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(cards.status, 401);

      const upi = await fetch(base + '/api/index?__path=payments/upi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(upi.status, 401);

      const missingRoute = await fetch(base + '/api/index?__path=auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      assert.equal(missingRoute.status, 404);
      const missingJson = await missingRoute.json();
      assert.equal(missingJson.error, 'API endpoint not found.');

      const forcedOtp = await fetch(base + '/forced-otp?ref=abc', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mobile: '123', purpose: 'login' }),
      });
      assert.equal(forcedOtp.status, 400);

      const badJson = await fetch(base + '/api/index?__path=auth/login-mpin', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJson.status, 400);

      console.log('VERCEL_ROUTING_ALL_OK');
    } finally {
      server.close();
    }
    `,
    { NODE_ENV: 'development', DEMO_MODE: 'true' }
  );
  assert.match(out, /VERCEL_ROUTING_ALL_OK/);
});
