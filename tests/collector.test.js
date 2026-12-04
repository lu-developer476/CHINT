const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeUrl,
  cleanText,
  inferCategory,
  candidateFromRss,
  candidateFromCrossref,
  candidateFromOpenAlex,
  reconstructAbstract,
  scoreCandidate
} = require('../scripts/collect-news');

test('normalizes tracking parameters and URL fragments', () => {
  assert.equal(
    normalizeUrl('https://Example.org/article?utm_source=newsletter&id=42#section'),
    'https://example.org/article?id=42'
  );
});

test('cleans HTML and limits source snippets', () => {
  assert.equal(cleanText('<p>Research &amp; discovery</p>'), 'Research & discovery');
  assert.equal(cleanText('x'.repeat(20), 10).length, 10);
});

test('assigns a known editorial category from keywords', () => {
  assert.equal(inferCategory('A new machine learning model'), 'inteligencia-artificial');
  assert.equal(inferCategory('New gene editing technique'), 'biotecnologia');
});

test('converts a recent RSS item into a normalized candidate', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const candidate = candidateFromRss({
    title: 'New AI research',
    link: 'https://example.org/story?utm_source=rss',
    pubDate: 'Fri, 04 Dec 2026 10:00:00 GMT',
    contentSnippet: 'A research summary.'
  }, { id: 'test', name: 'Test feed', type: 'scientific', topics: ['ciencia'] }, now);
  assert.equal(candidate.title, 'New AI research');
  assert.equal(candidate.category, 'inteligencia-artificial');
  assert.equal(candidate.status, 'new');
});

test('ignores RSS items without a valid publication URL', () => {
  const candidate = candidateFromRss({ title: 'No link' }, { id: 'test', name: 'Test', type: 'media' });
  assert.equal(candidate, null);
});

test('normalizes Crossref records', () => {
  const candidate = candidateFromCrossref({
    title: ['AI in science'],
    DOI: '10.1234/example',
    published: { 'date-parts': [[2026, 12, 4]] },
    author: [{ given: 'Ada', family: 'Lovelace' }]
  }, { id: 'crossref', name: 'Crossref', type: 'academic', topics: ['ciencia'] }, new Date('2026-12-04T12:00:00Z'));
  assert.equal(candidate.url, 'https://doi.org/10.1234/example');
  assert.equal(candidate.authors, 'Ada Lovelace');
});

test('scores candidates for triage without treating the score as fact verification', () => {
  const candidate = { sourceType: 'scientific', publishedAt: '2026-12-04T11:00:00.000Z', excerpt: 'A detailed research abstract '.repeat(8), category: 'ciencia', suggestedTopics: ['ciencia'] };
  assert.ok(scoreCandidate(candidate, new Date('2026-12-04T12:00:00.000Z')) > 50);
});

test('reconstructs abstracts from OpenAlex inverted indexes', () => {
  assert.equal(reconstructAbstract({ 'science': [1], 'New': [0], 'advances': [2] }), 'New science advances');
});

test('normalizes OpenAlex records', () => {
  const candidate = candidateFromOpenAlex({
    id: 'https://openalex.org/W123',
    title: 'Neural interfaces in rehabilitation',
    publication_date: '2026-12-04',
    authorships: [{ author: { display_name: 'Ada Lovelace' } }],
    cited_by_count: 12,
    open_access: { is_oa: true }
  }, { id: 'openalex', name: 'OpenAlex', type: 'academic', topics: ['ciencia'] }, new Date('2026-12-04T12:00:00Z'));
  assert.equal(candidate.title, 'Neural interfaces in rehabilitation');
  assert.equal(candidate.metadata.citedByCount, 12);
});
