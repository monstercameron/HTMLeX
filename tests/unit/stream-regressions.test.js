import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test, { afterEach, beforeEach } from 'node:test';
import { handleAction, processResponse } from '../../src/public/src/actions.js';
import { Logger } from '../../src/public/src/logger.js';

let originalDocument;
let originalRequestAnimationFrame;
let originalFetch;
let originalWindow;
let originalLoggerEnabled;

beforeEach(() => {
  originalDocument = globalThis.document;
  originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  originalFetch = globalThis.fetch;
  originalWindow = globalThis.window;
  originalLoggerEnabled = Logger.enabled;
  Logger.enabled = false;
  globalThis.requestAnimationFrame = callback => { callback(); return 1; };
  globalThis.document = {
    body: { contains: () => true },
    querySelectorAll(selector) {
      return this.targets[selector] || [];
    },
    targets: {},
    createElement() {
      return {
        content: {},
        set innerHTML(html) {
          const target = html.match(/\starget="([^"]+)"/i)?.[1] || null;
          const status = html.match(/\sstatus="([^"]+)"/i)?.[1] || null;
          this.content.firstElementChild = { getAttribute: name => name === 'target' ? target : name === 'status' ? status : null };
        },
      };
    },
  };
});

afterEach(() => {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
  if (originalRequestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
  else globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  if (originalFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
  Logger.enabled = originalLoggerEnabled;
});

class Target {
  constructor() {
    this.innerHTML = '';
    this.appended = [];
  }

  hasAttribute() { return false; }
  getAttribute() { return null; }
  matches() { return false; }
  querySelectorAll() { return []; }
  insertAdjacentHTML(position, html) {
    this.appended.push({ position, html });
    if (position === 'beforeend') this.innerHTML += html;
  }
}

class Trigger extends Target {
  constructor(attributes = {}) {
    super();
    this.attributes = attributes;
  }

  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  getAttribute(name) { return this.attributes[name] ?? null; }
}

function streamedResponse(chunks) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }));
}

test('sequential fragment order is independent of response chunk boundaries', async () => {
  for (const { chunks, expected } of [
    { chunks: ['<fragment target="#out(append)">A</fragment><fragment target="#out(append)">B</fragment>'], expected: 'AB' },
    { chunks: ['<fragment target="#out(append)">A</fragment>', '<fragment target="#out(append)">B</fragment>'], expected: 'AB' },
    { chunks: ['<frag', 'ment target="#out(append)">A</frag', 'ment><fragment target="#out(append)">B</fragment>'], expected: 'AB' },
    { chunks: ['<fragment target="#out(innerHTML)">A</fragment><fragment target="#out(innerHTML)">B</fragment>'], expected: 'B' },
    { chunks: ['<fragment target="#out(innerHTML)">A</fragment>', '<fragment target="#out(innerHTML)">B</fragment>'], expected: 'B' },
  ]) {
    const output = new Target();
    document.targets['#out'] = [output];
    const trigger = new Trigger({ sequential: '' });
    trigger._htmlexSequentialMode = true;
    const entry = { updates: [] };

    await processResponse(streamedResponse(chunks), trigger, entry);
    for (const update of entry.updates) update();
    assert.equal(output.innerHTML, expected);
  }
});

test('fragment followed by trailing markup applies the fallback once', async () => {
  const output = new Target();
  const tail = new Target();
  document.targets['#out'] = [output];
  document.targets['#tail'] = [tail];
  const trigger = new Trigger({ target: '#tail(innerHTML)' });

  await processResponse(streamedResponse([
    '<fragment target="#out(innerHTML)">row</fragment>', '<p>trailing status</p>',
  ]), trigger);

  assert.equal(output.innerHTML, 'row');
  assert.equal(tail.innerHTML, '<p>trailing status</p>');
});

test('plain HTML remains fallback content and whitespace does not replace it', async () => {
  const output = new Target();
  output.innerHTML = 'keep';
  document.targets['#out'] = [output];
  const trigger = new Trigger({ target: '#out(innerHTML)' });

  await processResponse(streamedResponse(['  \n']), trigger);
  assert.equal(output.innerHTML, 'keep');

  await processResponse(streamedResponse(['plain']), trigger);
  assert.equal(output.innerHTML, 'plain');
});

test('plain HTML without a fallback target is ignored', async () => {
  const trigger = new Trigger();
  await processResponse(streamedResponse(['unclaimed HTML']), trigger);
  assert.equal(trigger.innerHTML, '');
});

test('cached replay applies trailing fallback HTML after a fragment', async () => {
  const output = new Target();
  const tail = new Target();
  document.targets['#out'] = [output];
  document.targets['#tail'] = [tail];
  globalThis.window = { location: { href: 'https://example.test/' } };
  const trigger = new Trigger({ cache: '1000', target: '#tail(innerHTML)' });
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response('<fragment target="#out(innerHTML)">row</fragment><p>cached tail</p>');
  };

  await handleAction(trigger, 'GET', '/stream-cache-tail');
  await handleAction(trigger, 'GET', '/stream-cache-tail');
  assert.equal(calls, 1);
  assert.equal(output.innerHTML, 'row');
  assert.equal(tail.innerHTML, '<p>cached tail</p>');
});

test('an unfinished fragment at EOF rejects without sending its envelope to fallback', async () => {
  const output = new Target();
  document.targets['#out'] = [output];
  const trigger = new Trigger({ target: '#out(innerHTML)' });

  await assert.rejects(
    processResponse(streamedResponse(['<fragment target="#out(append)">half']),
      trigger),
    { name: 'IncompleteFragmentError' }
  );
  assert.deepEqual(output.appended, []);
});

test('aborting after headers cancels the pending body read and blocks later fragments', async () => {
  const output = new Target();
  document.targets['#out'] = [output];
  const trigger = new Trigger();
  trigger._htmlexRequestId = 7;
  const controller = new AbortController();
  let readerCancelled = false;
  const response = {
    body: new ReadableStream({
      start(streamController) {
        streamController.enqueue(new TextEncoder().encode('<fragment target="#out(append)">first</fragment>'));
      },
      cancel() { readerCancelled = true; },
    }),
  };
  const processing = processResponse(response, trigger, null, null, null, 7, controller.signal);
  await delay(0);
  trigger._htmlexRequestId = 8;
  controller.abort();

  await assert.rejects(processing, { name: 'AbortError' });
  assert.equal(readerCancelled, true);
  assert.equal(output.innerHTML, 'first');
});

test('retry stops after a visible fragment and retries a failure before any fragment once', async () => {
  const output = new Target();
  document.targets['#out'] = [output];
  globalThis.window = { location: { href: 'https://example.test/' } };
  const trigger = new Trigger({ retry: '2', target: '#out(append)' });
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('<fragment target="#out(append)">once</fragment>'));
          setTimeout(() => controller.error(new Error('stream interrupted')), 0);
        },
      }));
    }
    return new Response('done');
  };

  await handleAction(trigger, 'GET', '/stream-retry');
  assert.equal(calls, 1);
  assert.equal(output.innerHTML, 'once');

  const beforeFirstChunk = new Trigger({ retry: '1' });
  calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary connection failure');
    return new Response('ok');
  };
  await handleAction(beforeFirstChunk, 'GET', '/stream-retry-before-fragment');
  assert.equal(calls, 2);
});

test('validation reads honor cancellation before any completed fragment', async () => {
  globalThis.window = { location: { href: 'https://example.test/' } };
  const trigger = new Trigger({ validation: '422', retry: '2' });
  const controller = new AbortController();
  let reads = 0;
  let cancelled = false;
  globalThis.fetch = async () => {
    reads += 1;
    return new Response(new ReadableStream({
      pull() { queueMicrotask(() => controller.abort()); },
      cancel() { cancelled = true; },
    }), { status: 422, headers: { 'content-type': 'text/html' } });
  };
  await handleAction(trigger, 'POST', '/stream-validation', { signal: controller.signal });
  assert.equal(cancelled, true);
  assert.equal(reads, 1);
});

test('422 opt-in rejects generic and mixed HTML documents without displaying them', async () => {
  globalThis.window = { location: { href: 'https://example.test/' } };
  const output = new Target();
  document.targets['#out'] = [output];
  const trigger = new Trigger({ validation: '422', target: '#out(innerHTML)' });
  for (const body of [
    '<html><body>Login required</body></html>',
    '<fragment target="#out(innerHTML)">Invalid</fragment><html>server error</html>',
  ]) {
    globalThis.fetch = async () => new Response(body, {
      status: 422,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    await handleAction(trigger, 'POST', '/stream-validation');
    assert.equal(output.innerHTML, '');
  }
});
