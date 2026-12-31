'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getExtension, getExtensions } = require('../scripts/get_ext_skill');

test('getExtensions normalizes null/empty to an empty list', () => {
  for (const hook of ['pre-L1', 'post-L2', 'finally-L1']) {
    assert.deepEqual(getExtensions({ extensions: { [hook]: null } }, hook), []);
    assert.deepEqual(getExtensions({ extensions: { [hook]: '' } }, hook), []);
    assert.deepEqual(getExtensions({}, hook), []);
  }
});

test('getExtensions returns a single skill as a one-element list', () => {
  assert.deepEqual(getExtensions({ extensions: { 'pre-L1': 'team:prepare' } }, 'pre-L1'), ['team:prepare']);
  assert.deepEqual(
    getExtensions({ extensions: { 'finally-L2': 'cospowers-tdd-loop:cos-code-review' } }, 'finally-L2'),
    ['cospowers-tdd-loop:cos-code-review'],
  );
});

test('getExtensions returns arrays in declared order', () => {
  assert.deepEqual(getExtensions({ extensions: { 'pre-L2': ['team:a', 'team:b'] } }, 'pre-L2'), ['team:a', 'team:b']);
});

test('getExtensions treats an empty array as no extension', () => {
  assert.deepEqual(getExtensions({ extensions: { 'pre-L1': [] } }, 'pre-L1'), []);
});

test('getExtensions rejects malformed or duplicate skills', () => {
  assert.throws(() => getExtensions({ extensions: { 'pre-L1': ['../scan'] } }, 'pre-L1'), /skill name/);
  assert.throws(() => getExtensions({ extensions: { 'pre-L1': ['team:a', 42] } }, 'pre-L1'), /skill name/);
  assert.throws(() => getExtensions({ extensions: { 'pre-L1': ['team:a', 'team:a'] } }, 'pre-L1'), /duplicate/);
  assert.throws(() => getExtensions({ extensions: { arbitrary: 'x' } }, 'pre-L1'), /unknown extension/);
  assert.throws(() => getExtensions({ extensions: { 'pre-L1': 'x' } }, 'post-L9'), /unknown extension hook/);
});

test('test-L1 is hidden and not a supported extension hook', () => {
  assert.throws(() => getExtensions({ extensions: { 'test-L1': 'team:x' } }, 'test-L1'), /unknown extension hook/);
  assert.throws(() => getExtension({ extensions: { 'test-L1': 'team:x' } }, 'test-L1'), /unknown extension hook/);
});

test('getExtension keeps its single-skill contract', () => {
  const config = { extensions: { 'pre-L1': 'team:prepare', 'finally-L1': 'team:clean' } };
  assert.equal(getExtension(config, 'pre-L1'), 'team:prepare');
  assert.equal(getExtension(config, 'finally-L1'), 'team:clean');
  assert.equal(getExtension(config, 'post-L1'), null);
  assert.throws(() => getExtension({ extensions: { 'pre-L1': ['team:a'] } }, 'pre-L1'), /skill name or null/);
});
