const test = require('node:test');
const assert = require('node:assert/strict');
const { approvedEvidence, validateDraft, extractResponse } = require('../scripts/draft-article');
function approvedCandidate() {
  return {
    editorialApproval: true,
    evidenceDiscovery: { status: 'reviewed', checks: [{
      assessment: 'supported', reviewedAt: '2026-12-04T00:00:00.000Z',
      records: [
        { openAlexId: 'W1', title: 'Study one', url: 'https://example.org/1' },
        { openAlexId: 'W2', title: 'Study two', url: 'https://example.org/2' }
      ]
    }] }
  };
}
test('draft gate requires explicit editorial approval and reviewed evidence', () => {
  const candidate = approvedCandidate();
  assert.equal(approvedEvidence(candidate).length, 2);
  candidate.editorialApproval = false;
  assert.deepEqual(approvedEvidence(candidate), []);
  candidate.editorialApproval = true;
  candidate.evidenceDiscovery.status = 'discovery_only';
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('draft gate rejects evidence checks without review timestamps', () => {
  const candidate = approvedCandidate();
  delete candidate.evidenceDiscovery.checks[0].reviewedAt;
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('validates article structure and approved source identifiers', () => {
  const draft = {
    title: 'Una investigación sobre evidencia', dek: 'Qué muestran los estudios y cuáles son sus límites.',
    summary: 'Resumen informativo.', category: 'ciencia',
    sections: [
      { heading: 'Contexto', paragraph: 'A'.repeat(90), source_ids: ['W1'] },
      { heading: 'Resultados', paragraph: 'B'.repeat(90), source_ids: ['W2'] },
      { heading: 'Limitaciones', paragraph: 'C'.repeat(90), source_ids: ['W1', 'W2'] }
    ],
    conclusion: 'Conclusión prudente.'
  };
  assert.deepEqual(validateDraft(draft, new Set(['W1', 'W2'])), []);
  assert.ok(validateDraft(draft, new Set(['W1'])).some(error => error.includes('no fue aprobado')));
});
test('rejects malformed article drafts and unsupported categories', () => {
  assert.ok(validateDraft({ title: 'Incomplete', category: 'unknown' }, new Set()).length >= 4);
});
test('extracts Workers AI response content', () => {
  assert.equal(extractResponse({ result: { response: '{"title":"CHINT"}' } }), '{"title":"CHINT"}');
});
