const test = require('node:test');
const assert = require('node:assert/strict');
const { extractResponse, parseJsonResponse } = require('../scripts/enrich-with-ai');

test('extracts Workers AI text response', () => {
  assert.equal(extractResponse({ result: { response: '{\"confidence\":\"high\"}' } }), '{\"confidence\":\"high\"}');
});
test('extracts chat-completion response shape', () => {
  assert.equal(extractResponse({ result: { choices: [{ message: { content: 'research brief' } }] } }), 'research brief');
});
test('returns empty string for missing model output', () => {
  assert.equal(extractResponse({ result: {} }), '');
});

test('accepts a complete research brief with the required schema', () => {
  const { validateResearchBrief } = require('../scripts/enrich-with-ai');
  assert.deepEqual(validateResearchBrief({
    summary: 'A concise evidence-based summary.',
    research_questions: ['What is the sample size?'],
    claims_to_verify: ['The intervention improved outcomes.'],
    limitations: ['The abstract omits methodology details.'],
    suggested_angle: 'Explain the evidence and its limits.',
    confidence: 'medium'
  }), []);
});
test('rejects incomplete or malformed research briefs', () => {
  const { validateResearchBrief } = require('../scripts/enrich-with-ai');
  assert.ok(validateResearchBrief({ summary: '', confidence: 'certain' }).length >= 4);
});

test('parses JSON when the model adds explanatory text around it', () => {
  assert.deepEqual(parseJsonResponse('Resultado:\\n{"confidence":"high","summary":"ok"}\\nFin.'), {
    confidence: 'high', summary: 'ok'
  });
});
test('parses JSON wrapped in a Markdown code fence', () => {
  assert.deepEqual(parseJsonResponse('```json\\n{"confidence":"medium"}\\n```'), { confidence: 'medium' });
});
test('respects braces inside JSON strings while extracting the object', () => {
  assert.deepEqual(parseJsonResponse('Output: {"summary":"A {nested-looking} phrase","confidence":"low"}'), {
    summary: 'A {nested-looking} phrase', confidence: 'low'
  });
});
test('rejects model output that does not contain a valid JSON object', () => {
  assert.throws(() => parseJsonResponse('I cannot provide JSON.'), /no contiene un objeto JSON válido/);
});
