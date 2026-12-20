import assert from 'node:assert/strict';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import https from 'node:https';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { compressionMiddleware } from '../../src/compression.js';

test('only complete public text above the configured threshold is encoded', async () => {
  for (const [extra, expected] of [
    [{}, 'gzip'],
    [{ 'Cache-Control': 'private, max-age=60' }, undefined],
    [{ 'Cache-Control': 'no-store' }, undefined],
    [{ 'Set-Cookie': 'example=1' }, undefined],
    [{ 'Content-Encoding': 'br' }, 'br'],
    [{ 'Content-Type': 'text/event-stream' }, undefined]
  ]) {
    const headers = new Map(Object.entries({
      'Content-Type': 'text/html', 'Content-Length': '512', 'Vary': 'Origin', ...extra
    }));
    const res = {
      statusCode: 200,
      getHeader(name) { return headers.get(name); },
      setHeader(name, value) { headers.set(name, value); },
      removeHeader(name) { headers.delete(name); },
      end(body, callback) { this.body = body; callback(); },
    };
    const req = { method: 'GET', headers: { 'accept-encoding': 'gzip, br;q=0.5, identity;q=0' } };
    compressionMiddleware({ enabled: true, thresholdBytes: 256 })(req, res, () => {});
    const original = Buffer.alloc(512, 65);
    await new Promise(resolve => res.end(original, resolve));
    assert.equal(headers.get('Content-Encoding'), expected);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(expected === 'gzip' ? gunzipSync(res.body) : res.body, original);
    if (expected === 'gzip') assert.equal(headers.get('Vary'), 'Origin, Accept-Encoding');
  }
});

test('a dynamic stream with a known length retains native backpressure', () => {
  const calls = [];
  const res = {
    statusCode: 200,
    getHeader(name) { return name === 'Content-Length' ? 2048 : 'text/html'; },
    write(body) { calls.push(body); return false; },
    end(body) { calls.push(body); },
  };
  compressionMiddleware({ enabled: true })({ method: 'GET', headers: {} }, res, () => {});
  assert.equal(res.write('a'), false);
  res.end('b');
  assert.deepEqual(calls, ['a', 'b']);
});

process.env.HTMLEX_LOG_LEVEL = 'silent';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

function request(port, pathname, { headers = {}, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'localhost',
      port,
      path: pathname,
      method,
      rejectUnauthorized: false,
      headers,
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({
        statusCode: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withCompressedServer(run) {
  const appUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/app.js'));
  const { createApp, createHttpsServer } = await import(`${appUrl.href}?compression=${Date.now()}`);
  const { server } = await createHttpsServer({
    app: createApp({ compression: { enabled: true, thresholdBytes: 256 } }),
  });
  await listen(server);
  try {
    await run(server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('compression negotiates Brotli and gzip with quality weights and round trips', async () => {
  await withCompressedServer(async port => {
    for (const [acceptEncoding, encoding, decode] of [
      ['br, gzip;q=0.5', 'br', brotliDecompressSync],
      ['br;q=0.2, gzip;q=0.9', 'gzip', gunzipSync],
      ['gzip;q=0, *;q=0.7', 'br', brotliDecompressSync],
    ]) {
      const response = await request(port, '/src/actions.js', {
        headers: { 'accept-encoding': acceptEncoding },
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['content-encoding'], encoding);
      assert.match(response.headers.vary, /Accept-Encoding/i);
      const body = decode(response.body).toString('utf8');
      assert.match(body, /export/);
      assert.equal(Number(response.headers['content-length']), response.body.length);
      assert.match(response.headers.etag, /^(?:W\/)?"/);
    }
  });
});

test('identity, forbidden encodings and existing Vary values are handled', async () => {
  await withCompressedServer(async port => {
    const identity = await request(port, '/src/actions.js', {
      headers: { 'accept-encoding': 'br;q=0, gzip;q=0, identity;q=1' },
    });
    assert.equal(identity.statusCode, 200);
    assert.equal(identity.headers['content-encoding'], undefined);
    assert.match(identity.headers.vary, /Accept-Encoding/i);

    const qualityWinner = await request(port, '/src/actions.js', {
      headers: { 'accept-encoding': 'br;q=0.5, identity;q=0.8' },
    });
    assert.equal(qualityWinner.statusCode, 200);
    assert.equal(qualityWinner.headers['content-encoding'], undefined);

    const forbidden = await request(port, '/src/actions.js', {
      headers: { 'accept-encoding': 'br;q=0, gzip;q=0, identity;q=0' },
    });
    assert.equal(forbidden.statusCode, 406);
    assert.equal(forbidden.body.length, 0);

    const preEncoded = await request(port, '/src/actions.js', {
      headers: { 'accept-encoding': 'br', cookie: 'session=private' },
    });
    assert.equal(preEncoded.statusCode, 200);
    assert.equal(preEncoded.headers['content-encoding'], undefined);
  });
});

test('static-like bodies over one MiB are buffered without a false write backpressure signal', async () => {
  const appUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/compression.js'));
  const { compressionMiddleware, markStaticAsset } = await import(`${appUrl.href}?large-body=${Date.now()}`);
  const headers = new Map([
    ['Content-Type', 'text/javascript; charset=utf-8'],
    ['Content-Length', String(2 * 1024 * 1024)],
  ]);
  const req = { method: 'GET', headers: { 'accept-encoding': 'gzip' } };
  const res = {
    statusCode: 200,
    getHeader(name) { return headers.get(name); },
    setHeader(name, value) { headers.set(name, value); },
    removeHeader(name) { headers.delete(name); },
    write() { throw new Error('buffered response should not write directly'); },
    end(body, callback) {
      this.body = body;
      callback?.();
      return this;
    },
    destroy(error) { throw error; },
  };
  compressionMiddleware({ enabled: true, thresholdBytes: 256 })(req, res, () => {});
  markStaticAsset(res);
  assert.equal(res.write(Buffer.alloc(2 * 1024 * 1024, 97)), true);
  await new Promise(resolve => res.end(undefined, resolve));
  assert.equal(headers.get('Content-Encoding'), 'gzip');
  assert.equal(Number(headers.get('Content-Length')), res.body.length);
  assert.equal(gunzipSync(res.body).length, 2 * 1024 * 1024);
});

test('no-transform preserves identity and merges Accept-Encoding into Vary', async () => {
  const moduleUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/compression.js'));
  const { compressionMiddleware } = await import(`${moduleUrl.href}?no-transform=${Date.now()}`);
  const headers = new Map([
    ['Content-Type', 'text/html; charset=utf-8'],
    ['Content-Length', '2048'],
    ['Cache-Control', 'public, no-transform'],
    ['Vary', 'Origin'],
  ]);
  const res = {
    statusCode: 200,
    getHeader(name) { return headers.get(name); },
    setHeader(name, value) { headers.set(name, value); },
    removeHeader(name) { headers.delete(name); },
    write() { return true; },
    end(body, callback) {
      this.body = body;
      callback?.();
      return this;
    },
    destroy(error) { throw error; },
  };
  const req = { method: 'GET', headers: { 'accept-encoding': 'gzip' } };
  compressionMiddleware({ enabled: true, thresholdBytes: 256 })(req, res, () => {});
  await new Promise(resolve => res.end(Buffer.alloc(2048, 98), resolve));
  assert.equal(headers.get('Content-Encoding'), undefined);
  assert.match(headers.get('Vary'), /Origin/);
  assert.match(headers.get('Vary'), /Accept-Encoding/);
  assert.equal(res.body.length, 2048);
});

test('compressed static representations retain media type and support HEAD and conditional requests', async () => {
  await withCompressedServer(async port => {
    const get = await request(port, '/src/actions.js', { headers: { 'accept-encoding': 'gzip' } });
    assert.match(get.headers['content-type'], /javascript/);
    const head = await request(port, '/src/actions.js', {
      method: 'HEAD',
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(head.statusCode, 200);
    assert.equal(head.body.length, 0);
    assert.equal(head.headers['content-encoding'], 'gzip');
    assert.equal(head.headers['content-length'], undefined);
    assert.equal(head.headers.etag, get.headers.etag);
    assert.match(head.headers.vary, /Accept-Encoding/i);
    const notModified = await request(port, '/src/actions.js', {
      headers: { 'accept-encoding': 'gzip', 'if-none-match': get.headers.etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body.length, 0);
    assert.match(notModified.headers.vary, /Accept-Encoding/i);
    const partial = await request(port, '/src/actions.js', {
      headers: { range: 'bytes=0-15', 'accept-encoding': 'gzip' },
    });
    assert.equal(partial.statusCode, 206);
    assert.equal(partial.headers['content-encoding'], undefined);
    assert.equal(partial.body.length, 16);
  });
});

test('live progressive fragments remain uncompressed and arrive before completion', async () => {
  const appUrl = pathToFileURL(path.resolve(import.meta.dirname, '../../src/app.js'));
  const { createApp, createHttpsServer } = await import(`${appUrl.href}?compression-stream=${Date.now()}`);
  const { server } = await createHttpsServer({
    app: createApp({ compression: { enabled: true, thresholdBytes: 1 } }),
  });
  await listen(server);
  try {
    const startedAt = Date.now();
    const firstChunk = await new Promise((resolve, reject) => {
      const req = https.get({
        hostname: 'localhost',
        port: server.address().port,
        path: '/demo/loading',
        rejectUnauthorized: false,
        headers: { 'accept-encoding': 'br, gzip' },
      }, response => {
        response.once('data', chunk => resolve({
          encoding: response.headers['content-encoding'],
          chunk: chunk.toString('utf8'),
          elapsedMs: Date.now() - startedAt,
        }));
      });
      req.once('error', reject);
    });
    assert.equal(firstChunk.encoding, undefined);
    assert.match(firstChunk.chunk, /Loading, wait 5000ms/);
    assert.ok(firstChunk.elapsedMs < 1000);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
