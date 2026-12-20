import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { initHTMLeX } from '../../src/public/src/registration.js';
import { Logger } from '../../src/public/src/logger.js';

const saved = {};
let savedLoggerEnabled;

class FakeMutationObserver {
  static instances = [];
  constructor(callback) {
    this.callback = callback;
    this.disconnected = false;
    FakeMutationObserver.instances.push(this);
  }
  observe(target, options) { this.target = target; this.options = options; }
  disconnect() { this.disconnected = true; }
}

class FakeElement {
  constructor(tagName = 'section', attributes = {}, children = []) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.attributes = { ...attributes };
    this.children = children;
    this.listeners = new Map();
    this.connected = true;
    for (const child of children) child.parentElement = this;
  }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  matches(selector) { return selector.split(',').some(part => part.trim().slice(1, -1) in this.attributes); }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  addEventListener(name, callback) { this.listeners.set(name, callback); }
  removeEventListener(name, callback) { if (this.listeners.get(name) === callback) this.listeners.delete(name); }
}

beforeEach(() => {
  savedLoggerEnabled = Logger.enabled;
  for (const key of ['document', 'window', 'MutationObserver', 'Node', 'Element', 'CustomEvent']) saved[key] = globalThis[key];
  Logger.enabled = false;
  FakeMutationObserver.instances = [];
  globalThis.Node = { ELEMENT_NODE: 1 };
  globalThis.Element = FakeElement;
  globalThis.MutationObserver = FakeMutationObserver;
  globalThis.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
  globalThis.document = { body: { contains: element => element.connected !== false } };
  globalThis.window = {};
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
  Logger.enabled = savedLoggerEnabled;
});

test('scoped initialization owns separate roots, discovers inserted controls, and disposes idempotently', () => {
  const firstControl = new FakeElement('button', { get: '/first' });
  const secondControl = new FakeElement('button', { get: '/second' });
  const outsideControl = new FakeElement('button', { get: '/outside' });
  const firstRoot = new FakeElement('main', {}, [firstControl]);
  const secondRoot = new FakeElement('main', {}, [secondControl]);

  const disposeFirst = initHTMLeX(firstRoot);
  const disposeSecond = initHTMLeX(secondRoot);
  assert.equal(typeof disposeFirst, 'function');
  assert.equal(firstControl.getAttribute('data-htmlex-registered'), 'true');
  assert.equal(secondControl.getAttribute('data-htmlex-registered'), 'true');
  assert.equal(outsideControl.getAttribute('data-htmlex-registered'), null);
  assert.equal(FakeMutationObserver.instances.length, 2);
  assert.equal(FakeMutationObserver.instances[0].target, firstRoot);
  assert.equal(FakeMutationObserver.instances[1].target, secondRoot);

  const inserted = new FakeElement('button', { get: '/inserted' });
  firstRoot.children.push(inserted);
  inserted.parentElement = firstRoot;
  FakeMutationObserver.instances[0].callback([{ type: 'childList', addedNodes: [inserted], removedNodes: [] }]);
  assert.equal(inserted.getAttribute('data-htmlex-registered'), 'true');

  disposeFirst();
  disposeFirst();
  assert.equal(FakeMutationObserver.instances[0].disconnected, true);
  assert.equal(firstControl.getAttribute('data-htmlex-registered'), null);
  assert.equal(inserted.getAttribute('data-htmlex-registered'), null);
  assert.equal(secondControl.getAttribute('data-htmlex-registered'), 'true');

  const remount = initHTMLeX(firstRoot);
  assert.equal(firstControl.getAttribute('data-htmlex-registered'), 'true');
  remount();
  disposeSecond();
  assert.equal(secondControl.getAttribute('data-htmlex-registered'), null);
});

test('nested roots take ownership of their subtree and outer disposal leaves them active', () => {
  const control = new FakeElement('button', { get: '/nested' });
  const nestedRoot = new FakeElement('aside', {}, [control]);
  const outerRoot = new FakeElement('main', {}, [nestedRoot]);
  const disposeOuter = initHTMLeX(outerRoot);
  const disposeNested = initHTMLeX(nestedRoot);

  disposeOuter();
  assert.equal(control.getAttribute('data-htmlex-registered'), 'true');
  disposeNested();
  assert.equal(control.getAttribute('data-htmlex-registered'), null);
});
