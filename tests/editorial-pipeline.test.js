const test = require('node:test');
const assert = require('node:assert/strict');
const { eligibleEvidence, validateDraft } = require('../scripts/draft-article');
const { slugify, estimateReadingMinutes, serializeJson, isDuplicatePrimarySource } = require('../scripts/create-editorial-proposals');

function candidate(overrides = {}) {
  return {
    title: 'Intervention outcomes in clinical trials',
    aiResearch: { research: { summary: 'Clinical intervention studies and patient outcomes.' } },
    publishedAt: new Date().toISOString(),
    evidenceDiscovery: {
      status: 'discovery_only',
      checks: [{
        providers: {
          OpenAlex: { status: 'success' },
          Crossref: { status: 'success' },
          'Europe PMC': { status: 'success' }
        },
        records: [
          { recordId: 'openalex:1', provider: 'OpenAlex', title: 'Intervention outcomes', abstract: 'Clinical intervention studies improve patient outcomes.', url: 'https://example.org/a' },
          { recordId: 'crossref:2', provider: 'Crossref', title: 'Clinical intervention trial outcomes', abstract: 'Patient outcomes after clinical intervention.', url: 'https://example.org/b' }
        ]
      }]
    },
    ...overrides
  };
}

test('eligibleEvidence accepts recent discovery with two independent providers', () => {
  assert.equal(eligibleEvidence(candidate()).length, 2);
});

test('eligibleEvidence rejects future-dated and stale candidates', () => {
  assert.equal(eligibleEvidence(candidate({ publishedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() })).length, 0);
  assert.equal(eligibleEvidence(candidate({ publishedAt: new Date(Date.now() + 2 * 86400000).toISOString() })).length, 0);
  assert.equal(eligibleEvidence(candidate({ publishedAt: new Date(Date.now() - 9 * 86400000).toISOString() })).length, 0);
});

test('eligibleEvidence tolerates one failed provider but rejects fewer than two independent providers', () => {
  const degraded = candidate();
  degraded.evidenceDiscovery.checks[0].providers.Crossref.status = 'error';
  assert.equal(eligibleEvidence(degraded).length, 2);

  const failed = candidate();
  failed.evidenceDiscovery.checks[0].providers.Crossref.status = 'error';
  failed.evidenceDiscovery.checks[0].providers['Europe PMC'].status = 'error';
  assert.equal(eligibleEvidence(failed).length, 0);

  const singleProvider = candidate();
  singleProvider.evidenceDiscovery.checks[0].records[1].provider = 'OpenAlex';
  assert.equal(eligibleEvidence(singleProvider).length, 0);
});

test('validateDraft requires three sourced sections and two distinct references', () => {
  const draft = {
    title: 'A title',
    dek: 'A dek',
    summary: 'A summary',
    category: 'ciencia',
    sections: [
      { heading: 'One', paragraph: 'A'.repeat(360), source_ids: ['openalex:1'] },
      { heading: 'Two', paragraph: 'B'.repeat(360), source_ids: ['crossref:2'] },
      { heading: 'Three', paragraph: 'C'.repeat(360), source_ids: ['openalex:1', 'crossref:2'] }
    ],
    conclusion: 'A conclusion'
  };
  const allowed = new Set(['openalex:1', 'crossref:2']);
  assert.deepEqual(validateDraft(draft, allowed), []);
  assert.ok(validateDraft({ ...draft, sections: draft.sections.slice(0, 2) }, allowed).length > 0);
});

test('proposal helpers produce stable slugs and sensible reading estimates', () => {
  assert.equal(slugify('Ciencia y Tecnología: ¿Qué viene?'), 'ciencia-y-tecnologia-que-viene');
  assert.equal(estimateReadingMinutes([{ heading: 'H', paragraphs: ['palabra '.repeat(250)] }]), 2);
});


test('proposal serialization writes valid JSON with a real trailing newline', () => {
  const serialized = serializeJson({ drafts: [{ id: 'draft-1' }] });
  assert.equal(serialized.endsWith('\n'), true);
  assert.doesNotThrow(() => JSON.parse(serialized));
  assert.equal(serialized.endsWith('\\n'), false);
});


test('does not count a duplicate of the primary source as supporting evidence', () => {
  assert.equal(isDuplicatePrimarySource(
    { title: 'The Impossibility of Universal Alignment', url: 'https://arxiv.org/abs/2601.00001' },
    { title: 'The Impossibility of Universal Alignment', url: 'https://openalex.org/W123' }
  ), true);
  assert.equal(isDuplicatePrimarySource(
    { title: 'Primary article', url: 'https://example.org/paper' },
    { title: 'Independent supporting paper', url: 'https://example.org/ref' }
  ), false);
});
