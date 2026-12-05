const test = require('node:test');
const assert = require('node:assert/strict');
const { isEligible, slugify, parseJson, validateGeneratedArticle } = require('../scripts/create-editorial-proposals');

function candidate(overrides = {}) {
  return {
    id: 'candidate-1', status: 'new', sourceType: 'academic', priorityScore: 78, category: 'ciencia',
    title: 'A recent scientific study about learning systems',
    url: 'https://example.org/study', publishedAt: '2026-11-20T00:00:00.000Z',
    excerpt: 'A'.repeat(700),
    aiResearch: { research: { confidence: 'high', summary: 'A sufficiently detailed research brief.' } },
    ...overrides
  };
}
test('proposal filter accepts a recent, sourced, researched candidate', () => {
  assert.equal(isEligible(candidate(), new Date('2026-12-04T00:00:00.000Z')), true);
});
test('proposal filter rejects candidates without AI research or with weak source material', () => {
  assert.equal(isEligible(candidate({ aiResearch: null })), false);
  assert.equal(isEligible(candidate({ excerpt: 'short' })), false);
  assert.equal(isEligible(candidate({ priorityScore: 59 })), false);
});
test('proposal filter rejects spam, future and stale records', () => {
  assert.equal(isEligible(candidate({ title: 'Buy Verified OKX Accounts' })), false);
  assert.equal(isEligible(candidate({ publishedAt: '2027-01-01T00:00:00.000Z' }), new Date('2026-12-04T00:00:00.000Z')), false);
  assert.equal(isEligible(candidate({ publishedAt: '2024-01-01T00:00:00.000Z' }), new Date('2026-12-04T00:00:00.000Z')), false);
});
test('slugify creates stable URL-safe slugs', () => {
  assert.equal(slugify('Inteligencia artificial: ¿qué viene?'), 'inteligencia-artificial-que-viene');
});
test('parseJson accepts JSON and fenced JSON', () => {
  assert.deepEqual(parseJson('{"ok":true}'), { ok: true });
  assert.deepEqual(parseJson('\x60\x60\x60json\n{"ok":true}\n\x60\x60\x60'), { ok: true });
});
test('generated article must contain valid sections and paragraphs', () => {
  const article = {
    title: 'Artículo de prueba', excerpt: 'Resumen de prueba. '.repeat(10), category: 'ciencia',
    tags: ['ciencia', 'investigación'], conclusion: 'C'.repeat(120),
    sections: [1, 2, 3].map(n => ({ heading: 'Sección ' + n, paragraphs: ['P'.repeat(120)] }))
  };
  assert.deepEqual(validateGeneratedArticle(article), []);
  assert.ok(validateGeneratedArticle({ ...article, sections: [] }).length);
});
