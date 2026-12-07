/**
 * The exact-match origin check (api/_origin.js). Before 2026-12-06 the vendored
 * checker used startsWith, so https://www.sjiboating.com.evil.example passed,
 * and any *.vercel.app site counted as a preview.
 *
 * Run: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.GOOGLE_PLACES_API_KEY = 'test-key';

const { isAllowedOrigin, toOrigin, createStrictOriginChecker } = await import('../api/_origin.js');
const { default: placesSearch } = await import('../api/places-search.js');
const { default: placePhoto } = await import('../api/place-photo.js');

const PROD = { NODE_ENV: 'production', VERCEL_ENV: 'production' };
const DEV = { NODE_ENV: 'development' };

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: undefined };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => { res.body = data; return res; };
  res.send = (data) => { res.body = data; return res; };
  res.end = () => res;
  return res;
}

test('production origins pass by exact match', () => {
  for (const o of ['https://www.sjiboating.com', 'https://sjiboating.com', 'https://sanjuan.vercel.app']) {
    assert.equal(isAllowedOrigin(o, { env: PROD }), true, o);
  }
});

test('lookalike hosts and other vercel.app sites fail', () => {
  for (const o of [
    'https://www.sjiboating.com.evil.example',
    'https://www.sjiboating.comevil.example',
    'https://sanjuan.vercel.app.evil.example',
    'https://evil.vercel.app',
    'https://sanjuan-abc-attacker.vercel.app',
    'http://www.sjiboating.com',
    'https://sub.www.sjiboating.com',
  ]) {
    assert.equal(isAllowedOrigin(toOrigin(o), { env: PROD }), false, o);
  }
});

test('this project\'s previews pass; localhost only outside production', () => {
  assert.equal(isAllowedOrigin('https://sanjuan-r5x3eezno-charliekoch-gmailcoms-projects.vercel.app', { env: PROD }), true);
  assert.equal(isAllowedOrigin('http://localhost:8080', { env: DEV }), true);
  assert.equal(isAllowedOrigin('http://localhost:8080', { env: PROD }), false);
});

test('a Referer is reduced to its origin', () => {
  assert.equal(toOrigin('https://www.sjiboating.com/islands/orcas?x=1'), 'https://www.sjiboating.com');
  assert.equal(toOrigin('null'), null);
});

test('missing Origin: GET passes the loose check, POST and strict GET are refused', () => {
  const loose = createStrictOriginChecker();
  const strict = createStrictOriginChecker({ requireOrigin: true });
  assert.equal(loose({ method: 'GET', headers: {} }, makeRes()), true);
  const r1 = makeRes();
  assert.equal(loose({ method: 'POST', headers: {} }, r1), false);
  assert.equal(r1.statusCode, 403);
  const r2 = makeRes();
  assert.equal(strict({ method: 'GET', headers: {} }, r2), false);
  assert.equal(r2.statusCode, 403);
});

test('the Places proxies refuse no Origin and lookalike origins before calling Google', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('{}'); };
  try {
    for (const headers of [{}, { origin: 'https://www.sjiboating.com.evil.example' }, { referer: 'https://evil.vercel.app/' }]) {
      for (const handler of [placesSearch, placePhoto]) {
        const res = makeRes();
        await handler({ method: 'GET', url: '/api/x?query=Roche&ref=abc', headers, socket: { remoteAddress: '127.0.0.2' } }, res);
        assert.equal(res.statusCode, 403, JSON.stringify(headers));
      }
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});
