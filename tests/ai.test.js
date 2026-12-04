const test = require('node:test');
const assert = require('node:assert/strict');
const { extractResponse } = require('../scripts/enrich-with-ai');

test('extracts Workers AI text response', () => {
  assert.equal(extractResponse({ result: { response: '{\"confidence\":\"high\"}' } }), '{\"confidence\":\"high\"}');
});
test('extracts chat-completion response shape', () => {
  assert.equal(extractResponse({ result: { choices: [{ message: { content: 'research brief' } }] } }), 'research brief');
});
test('returns empty string for missing model output', () => {
  assert.equal(extractResponse({ result: {} }), '');
});
