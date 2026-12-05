const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildEvidenceQuery, normalizeOpenAlex, normalizeCrossref, normalizeEuropePmc,
  deduplicateRecords, buildClaimEvidence, reconstructAbstract, hasProviderFailures
} = require('../scripts/verify-claims');

test('bounds and cleans evidence search queries', () => {
  assert.equal(buildEvidenceQuery('  Evidence for a new treatment  '), 'Evidence for a new treatment');
  assert.equal(buildEvidenceQuery('x'.repeat(700)).length, 500);
});
test('normalizes OpenAlex bibliographic metadata and reconstructs abstracts', () => {
  const item = normalizeOpenAlex({
    id: 'https://openalex.org/W123', doi: 'https://doi.org/10.1234/example',
    title: 'A study of evidence', publication_date: '2026-11-20', type: 'article',
    authorships: [{ author: { display_name: 'Ada Lovelace' } }],
    abstract_inverted_index: { Evidence: [0], matters: [1] }, cited_by_count: 7,
    primary_location: { source: { display_name: 'Journal of Examples' } },
    primary_topic: { field: { display_name: 'Medicine' } }
  });
  assert.equal(item.openAlexId, 'https://openalex.org/W123');
  assert.equal(item.authors[0], 'Ada Lovelace');
  assert.equal(item.abstract, 'Evidence matters');
  assert.equal(item.source, 'Journal of Examples');
});
test('normalizes Crossref DOI, authors, journal and citation count', () => {
  const item = normalizeCrossref({
    DOI: '10.1234/crossref', title: ['Crossref record'],
    author: [{ given: 'Grace', family: 'Hopper' }],
    published: { 'date-parts': [[2026, 4, 3]] },
    'container-title': ['Journal of Systems'], 'is-referenced-by-count': 12
  });
  assert.equal(item.provider, 'Crossref');
  assert.equal(item.doi, 'https://doi.org/10.1234/crossref');
  assert.equal(item.authors[0], 'Grace Hopper');
  assert.equal(item.publicationDate, '2026-04-03');
  assert.equal(item.citedByCount, 12);
});
test('normalizes Europe PMC biomedical records and PubMed links', () => {
  const item = normalizeEuropePmc({
    id: '345', pmid: '987654', doi: '10.5555/biomed', title: 'Clinical evidence',
    authorList: { author: [{ fullName: 'Marie Curie' }] },
    journalTitle: 'Biomedical Reports', abstractText: 'A clinical abstract.',
    firstPublicationDate: '2026-02-01', citedByCount: 3
  });
  assert.equal(item.provider, 'Europe PMC');
  assert.equal(item.authors[0], 'Marie Curie');
  assert.equal(item.url, 'https://doi.org/10.5555/biomed');
  assert.equal(item.primaryField, 'Biomedicina');
});
test('deduplicates DOI matches while preserving provider provenance', () => {
  const records = [
    { recordId: 'openalex:W1', doi: 'https://doi.org/10.1234/x', title: 'Record', provider: 'OpenAlex' },
    { recordId: 'crossref:10.1234/x', doi: 'https://doi.org/10.1234/x', title: 'Record', provider: 'Crossref' },
    { recordId: 'europepmc:PM1', doi: null, title: 'Other', provider: 'Europe PMC' }
  ];
  const unique = deduplicateRecords(records);
  assert.equal(unique.length, 2);
  assert.equal(unique[0].provider, 'OpenAlex');
  assert.equal(unique[1].provider, 'Europe PMC');
});
test('discovery result remains pending and does not imply truth', () => {
  const result = buildClaimEvidence('The intervention improves outcomes.', [
    { recordId: 'openalex:W1', openAlexId: 'W1', title: 'Intervention outcomes', provider: 'OpenAlex' }
  ], '2026-12-04T00:00:00.000Z', { OpenAlex: { status: 'success', resultCount: 1 } });
  assert.equal(result.resultCount, 1);
  assert.equal(result.assessment, 'pending');
  assert.match(result.interpretation, /no demuestra ni refuta/);
  assert.equal(result.providers.OpenAlex.status, 'success');
});
test('provider failures are retryable only when fewer than two providers succeed', () => {
  assert.equal(hasProviderFailures([{ providers: {
    OpenAlex: { status: 'success' }, Crossref: { status: 'error' }, 'Europe PMC': { status: 'success' }
  } }]), false);
  assert.equal(hasProviderFailures([{ providers: {
    OpenAlex: { status: 'success' }, Crossref: { status: 'success' }
  } }]), false);
  assert.equal(hasProviderFailures([{ providers: {
    OpenAlex: { status: 'success' }, Crossref: { status: 'error' }, 'Europe PMC': { status: 'error' }
  } }]), true);
  assert.equal(hasProviderFailures([{ providers: {
    OpenAlex: { status: 'success' }, Crossref: { status: 'success' }, 'Europe PMC': { status: 'success' }
  } }]), false);
});
test('reconstructs abstract word positions', () => {
  assert.equal(reconstructAbstract({ second: [1], first: [0] }), 'first second');
});
