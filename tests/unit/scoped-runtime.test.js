import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { processResponse, snapshotRequestData } from '../../src/public/src/actions.js';
import { updateTarget } from '../../src/public/src/dom.js';

const originalDocument = globalThis.document;
const originalFormData = globalThis.FormData;

class FakeFormData {
  entriesList = [];
  append(key, value) { this.entriesList.push([key, value]); }
  *entries() { yield* this.entriesList; }
}

afterEach(() => {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
  if (originalFormData === undefined) delete globalThis.FormData;
  else globalThis.FormData = originalFormData;
});

test('scoped swaps stay inside their owner and ignore nested-root matches', () => {
  const outerRoot = { querySelectorAll: () => [outerTarget, nestedTarget] };
  const nestedRoot = { querySelectorAll: () => [nestedTarget] };
  const outerTarget = { _htmlexScopeRoot: outerRoot, updates: [], insertAdjacentHTML(position, html) { this.updates.push([position, html]); } };
  const nestedTarget = { _htmlexScopeRoot: nestedRoot, updates: [], insertAdjacentHTML(position, html) { this.updates.push([position, html]); } };
  const outsideTarget = { updates: [], insertAdjacentHTML(position, html) { this.updates.push([position, html]); } };
  globalThis.document = {
    querySelectorAll: () => [outsideTarget],
    dispatchEvent() {}
  };

  updateTarget({ selector: '.result', strategy: 'append' }, 'owned', null, { root: outerRoot });
  assert.deepEqual(outerTarget.updates, [['beforeend', 'owned']]);
  assert.deepEqual(nestedTarget.updates, []);
  assert.deepEqual(outsideTarget.updates, []);

  updateTarget({ selector: '.result', strategy: 'append' }, 'nested', null, { root: nestedRoot });
  assert.deepEqual(nestedTarget.updates, [['beforeend', 'nested']]);
});

test('source selectors ignore outside and nested owners', () => {
  globalThis.FormData = FakeFormData;
  const innerSource = { tagName: 'input', name: 'value', value: 'inside', _htmlexScopeRoot: null, matches: selector => selector.includes('input') };
  const nestedSource = { tagName: 'input', name: 'value', value: 'nested', _htmlexScopeRoot: null, matches: selector => selector.includes('input') };
  const outerRoot = { querySelectorAll: () => [innerSource, nestedSource] };
  const nestedRoot = { querySelectorAll: () => [nestedSource] };
  innerSource._htmlexScopeRoot = outerRoot;
  nestedSource._htmlexScopeRoot = nestedRoot;
  const trigger = {
    tagName: 'button',
    attributes: { source: '.source' },
    _htmlexScopeRoot: outerRoot,
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    matches: () => false,
    querySelectorAll: () => []
  };
  globalThis.document = {
    querySelectorAll: () => [{ tagName: 'input', name: 'value', value: 'outside', matches: selector => selector === 'input' }],
    dispatchEvent() {}
  };

  const values = [...snapshotRequestData(trigger).entries()];
  assert.deepEqual(values, [['value', 'inside']]);

});

test('late response chunks after scoped disposal do not update document matches', async () => {
  let releaseChunk;
  const outsideTarget = { updates: [], insertAdjacentHTML(position, html) { this.updates.push([position, html]); } };
  globalThis.document = {
    querySelectorAll: () => [outsideTarget],
    dispatchEvent() {}
  };
  const scopeRoot = { querySelectorAll: () => [] };
  const element = {
    attributes: { target: '.result' },
    _htmlexScopeRoot: scopeRoot,
    _htmlexRequestId: 17,
    hasAttribute(name) { return Object.hasOwn(this.attributes, name); },
    getAttribute(name) { return this.attributes[name] ?? null; }
  };
  const reader = {
    read: () => new Promise(resolve => { releaseChunk = resolve; }),
    cancel() {}
  };
  const processing = processResponse({ body: { getReader: () => reader } }, element, null, null, null, 17);
  element._htmlexScopeRoot = null;
  releaseChunk({ done: false, value: new TextEncoder().encode('late response') });

  await assert.rejects(processing, { name: 'AbortError' });
  assert.deepEqual(outsideTarget.updates, []);
});
