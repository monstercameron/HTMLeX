import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { getHTMLeXAttribute, hasHTMLeXAttribute } from '../../src/public/src/attributes.js';
import { clearLifecycleHooksForTests, registerLifecycleHook, runLifecycleHook } from '../../src/public/src/hooks.js';

class HookElement {
  constructor(attributes = {}, parentElement = null) {
    this.attributes = attributes;
    this.parentElement = parentElement;
    this.events = [];
  }
  hasAttribute(name) { return Object.hasOwn(this.attributes, name); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  dispatchEvent(event) { this.events.push(event.type); return true; }
}

afterEach(() => clearLifecycleHooksForTests());

test('data aliases override compact HTMLeX values while native target remains separate', () => {
  const form = new HookElement({
    target: '_blank',
    'data-htmlex-target': '#results(innerHTML)',
    onerror: '#native-error',
    'data-htmlex-error-target': '#errors',
  });
  assert.equal(getHTMLeXAttribute(form, 'target'), '#results(innerHTML)');
  assert.equal(getHTMLeXAttribute(form, 'onerror'), '#errors');
  assert.equal(hasHTMLeXAttribute(form, 'target'), true);
});

test('data lifecycle hook aliases dispatch only registered names and retain compact support', () => {
  const calls = [];
  registerLifecycleHook('save:result', ({ hookAttributeName }) => calls.push(hookAttributeName));
  const aliased = new HookElement({ 'data-htmlex-onafter': 'save:result' });
  runLifecycleHook(aliased, 'onafter');
  const compact = new HookElement({ onafter: 'save:result' });
  runLifecycleHook(compact, 'onafter');
  assert.deepEqual(calls, ['onafter', 'onafter']);
  assert.deepEqual(aliased.events, ['htmlex:hook', 'htmlex:onafter']);
  runLifecycleHook(new HookElement({ 'data-htmlex-onafter': 'window.alert(1)' }), 'onafter');
  assert.deepEqual(calls, ['onafter', 'onafter']);
});
