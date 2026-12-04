const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeSmokeResult, isCompleteProviderResponse } = require('../scripts/smoke-test-providers');

test('smoke summary reports per-provider results and de-duplication', () => {
  const summary = summarizeSmokeResult({
    claim: 'A bounded smoke query',
    providers: {
      OpenAlex: { status: 'success', resultCount: 3 },
      Crossref: { status: 'success', resultCount: 2 },
      'Europe PMC': { status: 'success', resultCount: 1 }
    },
    records: [{ recordId: 'openalex:1' }, { recordId: 'crossref:2' }, { recordId: 'europepmc:3' }],
    assessment: 'pending'
  }, 125);
  assert.equal(summary.uniqueRecords, 3);
  assert.equal(summary.duplicateDoiMatchesRemoved, 3);
  assert.equal(summary.durationMs, 125);
  assert.equal(summary.assessment, 'pending');
});
test('smoke check fails closed if any provider is missing or failed', () => {
  assert.equal(isCompleteProviderResponse({
    OpenAlex: { status: 'success' }, Crossref: { status: 'success' }, 'Europe PMC': { status: 'success' }
  }), true);
  assert.equal(isCompleteProviderResponse({
    OpenAlex: { status: 'success' }, Crossref: { status: 'error' }, 'Europe PMC': { status: 'success' }
  }), false);
  assert.equal(isCompleteProviderResponse({
    OpenAlex: { status: 'success' }, Crossref: { status: 'success' }
  }), false);
});
