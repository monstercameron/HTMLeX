import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { handleAction, snapshotRequestData } from '../../src/public/src/actions.js';
import { Logger } from '../../src/public/src/logger.js';

const originalFetch = globalThis.fetch;
const originalFormData = globalThis.FormData;
const originalLocation = globalThis.location;
const originalLoggerEnabled = Logger.enabled;

class RequestFormData {
  constructor(form = null, submitter = null) {
    this.values = form?._values ? form._values.map(entry => [...entry]) : [];
    if (submitter?.name && !submitter.disabled) this.append(submitter.name, submitter.value);
  }

  append(name, value) {
    this.values.push([name, value]);
  }

  entries() {
    return this.values[Symbol.iterator]();
  }

  [Symbol.iterator]() {
    return this.entries();
  }
}

function element(attributes = {}, values = []) {
  return {
    tagName: 'FORM',
    _values: values,
    _htmlexRequestId: 0,
    hasAttribute(name) { return Object.hasOwn(attributes, name); },
    getAttribute(name) { return attributes[name] ?? null; },
    querySelectorAll() { return []; }
  };
}

beforeEach(() => {
  Logger.enabled = false;
  globalThis.FormData = RequestFormData;
  globalThis.location = { href: 'https://example.test/current' };
});

afterEach(() => {
  Logger.enabled = originalLoggerEnabled;
  if (originalFetch === undefined) delete globalThis.fetch;
  else globalThis.fetch = originalFetch;
  if (originalFormData === undefined) delete globalThis.FormData;
  else globalThis.FormData = originalFormData;
  if (originalLocation === undefined) delete globalThis.location;
  else globalThis.location = originalLocation;
});

test('request snapshot keeps successful submitter and repeated form entries', () => {
  const form = element({}, [['tag', 'one'], ['tag', 'two']]);
  const submitter = { name: 'intent', value: 'publish', disabled: false };
  const snapshot = snapshotRequestData(form, { submitter });

  assert.deepEqual([...snapshot], [
    ['tag', 'one'], ['tag', 'two'], ['intent', 'publish']
  ]);
});

test('GET query parameters precede literal fragments and opt-in marker preserves headers', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response('ok');
  };
  const form = element({ 'request-marker': '', target: '#unused' }, [['q', 'a b']]);

  await handleAction(form, 'GET', '/search?tab=posts#section', {
    htmlexFormData: snapshotRequestData(form),
    headers: { 'X-Caller': 'kept', 'htmlex-request': 'caller-value' }
  });

  assert.equal(requests[0].url, '/search?tab=posts&q=a+b#section');
  assert.equal(requests[0].options.headers.get('x-caller'), 'kept');
  assert.equal(requests[0].options.headers.get('htmlex-request'), 'true');
});

test('runtime cache separates marked representations and ignores URL fragments', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(options.headers?.get('HTMLeX-Request'));
    return new Response('ok');
  };
  const plain = element({ cache: '60000' });
  const enhanced = element({ cache: '60000', 'request-marker': '' });
  await handleAction(plain, 'GET', '/variants#first');
  await handleAction(enhanced, 'GET', '/variants#first');
  await handleAction(enhanced, 'GET', '/variants#second');
  await handleAction(plain, 'GET', '/variants#second');
  assert.deepEqual(calls, [undefined, 'true']);
});

test('request marker is omitted for cross-origin actions and by default', async () => {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response('ok');
  };
  await handleAction(element({ 'request-marker': '' }), 'GET', 'https://other.test/data');
  await handleAction(element(), 'GET', '/plain');

  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.headers, undefined);
  assert.equal(requests[1].options.headers, undefined);
});
