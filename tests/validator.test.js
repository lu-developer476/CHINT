const test = require('node:test');
const assert = require('node:assert/strict');
const { validateArticle, isIsoDate } = require('../scripts/validate-content');
const { approveProposal } = require('../scripts/publish-approved-proposals');

const categories = new Set(['ciencia', 'tecnologia']);
const validArticle = {
  id: 'chint-test-001',
  slug: 'investigacion-de-prueba',
  title: 'Investigación de prueba',
  excerpt: 'Un resumen verificable.',
  category: 'ciencia',
  tags: ['investigacion'],
  publishedAt: '2026-12-04T12:00:00.000Z',
  status: 'published',
  editorialScore: 90,
  editorialApproval: { approvedBy: 'lu-developer476', approvedAt: '2026-12-04T12:00:00.000Z', pullRequest: 14, approvalMethod: 'merged_editorial_pull_request' },
  sections: [
    { heading: 'Contexto', paragraphs: ['Párrafo uno.', 'Párrafo dos.'] },
    { heading: 'Resultados', paragraphs: ['Párrafo tres.'] }
  ],
  sources: [
    { title: 'Fuente uno', url: 'https://example.org/one' },
    { title: 'Fuente dos', url: 'https://example.org/two' }
  ]
};

test('accepts a valid ISO timestamp', () => {
  assert.equal(isIsoDate('2026-12-04T12:00:00.000Z'), true);
  assert.equal(isIsoDate('not-a-date'), false);
});

test('accepts a valid published article', () => {
  assert.deepEqual(validateArticle(validArticle, categories), []);
});

test('rejects publication without sufficient editorial score', () => {
  const article = { ...validArticle, editorialScore: 84 };
  assert.ok(validateArticle(article, categories).some(error => error.includes('editorialScore')));
});

test('rejects publication with fewer than two sources', () => {
  const article = { ...validArticle, sources: [validArticle.sources[0]] };
  assert.ok(validateArticle(article, categories).some(error => error.includes('dos fuentes')));
});

test('rejects unknown categories and duplicate slugs', () => {
  const article = { ...validArticle, category: 'unknown' };
  const errors = validateArticle(article, categories, new Set([article.slug]));
  assert.ok(errors.some(error => error.includes('categoría inexistente')));
  assert.ok(errors.some(error => error.includes('slug duplicado')));
});

test('drafts do not need a publication score', () => {
  const article = { ...validArticle, status: 'draft', editorialScore: undefined };
  assert.deepEqual(validateArticle(article, categories), []);
});


test('accepts a publication approved through manual workflow_dispatch', () => {
  const article = {
    ...validArticle,
    editorialApproval: {
      approvedBy: 'lu-developer476',
      approvedAt: '2026-12-05T22:00:00.000Z',
      approvalMethod: 'manual_workflow_dispatch'
    }
  };
  assert.deepEqual(validateArticle(article, categories), []);
});

test('rejects incomplete manual workflow approval metadata', () => {
  const article = {
    ...validArticle,
    editorialApproval: {
      approvedBy: '',
      approvedAt: 'not-a-date',
      approvalMethod: 'manual_workflow_dispatch'
    }
  };
  assert.ok(validateArticle(article, categories).some(error => error.includes('aprobación humana verificable')));
});

test('publisher output passes the production article validator end to end', () => {
  const proposalId = 'b311bd5eaa2dd7230d1d';
  const item = {
    proposalId,
    reviewStatus: 'pending_human_approval',
    article: {
      ...validArticle,
      id: proposalId,
      status: 'draft',
      editorialScore: null,
      editorialApproval: undefined,
      sources: [
        ...validArticle.sources,
        { title: 'Fuente tres', url: 'https://example.org/three' }
      ],
      editorialChecks: {
        automatedScreening: {
          independentEvidenceProviders: ['OpenAlex', 'Crossref']
        }
      }
    }
  };
  const result = approveProposal(item, {
    proposalId,
    editorialScore: 92,
    approvedBy: 'lu-developer476',
    approvedAt: '2026-12-05T22:00:00.000Z'
  });
  assert.deepEqual(validateArticle(result.article, categories), []);
});

test('continues to accept legacy Pull Request publication approvals', () => {
  assert.deepEqual(validateArticle(validArticle, categories), []);
});


test('accepts a manually approved primary-source explainer with one original citation', () => {
  const article = {
    ...validArticle,
    sources: [{ title: 'Original research paper', url: 'https://arxiv.org/abs/2612.04372' }],
    editorialChecks: {
      automatedScreening: { sourceMode: 'primary_source_explainer', primarySourceOnly: true }
    },
    editorialApproval: {
      approvedBy: 'lu-developer476',
      approvedAt: '2026-12-05T22:00:00.000Z',
      approvalMethod: 'manual_workflow_dispatch'
    }
  };
  assert.deepEqual(validateArticle(article, categories), []);
});
