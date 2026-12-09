const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildEvidenceQuery, normalizeOpenAlex, buildClaimEvidence
} = require('../scripts/verify-claims');

test('normalizes a claim into a bounded search query', () => {
  assert.equal(buildEvidenceQuery('  Evidence for a new treatment  '), 'Evidence for a new treatment');
  assert.equal(buildEvidenceQuery('x'.repeat(700)).length, 500);
});

test('normalizes OpenAlex records while preserving traceable identifiers', () => {
  const record = normalizeOpenAlex({
    id: 'https://openalex.org/W123',
    doi: 'https://doi.org/10.1234/example',
    title: 'A study of evidence',
    publication_date: '2026-11-20',
    type: 'article',
    authorships: [{ author: { display_name: 'Ada Lovelace' } }],
    abstract_inverted_index: { Evidence: [0], matters: [1] },
    cited_by_count: 7,
    primary_location: { source: { display_name: 'Journal of Examples' } },
    primary_topic: { field: { display_name: 'Medicine' } }
  });
  assert.equal(record.openAlexId, 'https://openalex.org/W123');
  assert.equal(record.authors[0], 'Ada Lovelace');
  assert.equal(record.abstract, 'Evidence matters');
  assert.equal(record.source, 'Journal of Examples');
});

test('records discovery without claiming a claim is verified', () => {
  const result = buildClaimEvidence('The intervention improves outcomes.', [
    { recordId: 'openalex:W1', openAlexId: 'https://openalex.org/W1', title: 'Intervention outcomes', citedByCount: 2, provider: 'OpenAlex' }
  ], '2026-12-04T00:00:00.000Z');
  assert.equal(result.resultCount, 1);
  assert.equal(result.assessment, 'pending');
  assert.match(result.interpretation, /no demuestra ni refuta/);
});


test('balances evidence discovery across underrepresented categories', () => {
  const { selectCandidatesForEvidence } = require('../scripts/verify-claims');
  const candidates = [
    { id: 'ai-1', category: 'inteligencia-artificial', priorityScore: 100, aiResearch: { research: { claims_to_verify: ['claim'] } } },
    { id: 'science-1', category: 'ciencia', priorityScore: 50, aiResearch: { research: { claims_to_verify: ['claim'] } } },
    { id: 'nature-1', category: 'naturaleza', priorityScore: 40, aiResearch: { research: { claims_to_verify: ['claim'] } } },
    { id: 'humanity-1', category: 'humanidad', priorityScore: 30, aiResearch: { research: { claims_to_verify: ['claim'] } } }
  ];
  const articles = [
    { status: 'published', category: 'inteligencia-artificial' },
    { status: 'published', category: 'inteligencia-artificial' },
    { status: 'published', category: 'tecnologia' }
  ];
  const selected = selectCandidatesForEvidence(candidates, articles, [], 3);
  assert.deepEqual(selected.map(item => item.id), ['science-1', 'nature-1', 'humanity-1']);
});
