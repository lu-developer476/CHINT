const test = require('node:test');
const assert = require('node:assert/strict');
const { approveProposal } = require('../scripts/publish-approved-proposals');

function proposal() {
  return {
    proposalId: 'b311bd5eaa2dd7230d1d',
    reviewStatus: 'pending_human_approval',
    article: {
      id: 'b311bd5eaa2dd7230d1d',
      slug: 'knowledge-compression',
      sources: [
        { title: 'Primary source', url: 'https://arxiv.org/abs/2612.04372' },
        { title: 'Reference A', url: 'https://doi.org/10.1000/a' },
        { title: 'Reference B', url: 'https://doi.org/10.1000/b' }
      ],
      editorialChecks: { automatedScreening: { independentEvidenceProviders: ['OpenAlex', 'Crossref'] } }
    }
  };
}

test('manual approval publishes only a pending proposal with score and actor', () => {
  const result = approveProposal(proposal(), {
    proposalId: 'b311bd5eaa2dd7230d1d', editorialScore: 92,
    approvedBy: 'lu-developer476', approvedAt: '2026-12-05T22:00:00.000Z'
  });
  assert.equal(result.article.status, 'published');
  assert.equal(result.article.editorialScore, 92);
  assert.equal(result.article.editorialApproval.approvedBy, 'lu-developer476');
  assert.equal(result.article.editorialApproval.approvalMethod, 'manual_workflow_dispatch');
  assert.equal(result.proposal.reviewStatus, 'published');
});

test('manual approval rejects scores below the publication threshold', () => {
  assert.throws(() => approveProposal(proposal(), {
    proposalId: 'b311bd5eaa2dd7230d1d', editorialScore: 84,
    approvedBy: 'lu-developer476', approvedAt: '2026-12-05T22:00:00.000Z'
  }), /85 y 100/);
});

test('manual approval rejects proposals without two independent evidence providers', () => {
  const item = proposal();
  item.article.editorialChecks.automatedScreening.independentEvidenceProviders = ['OpenAlex'];
  assert.throws(() => approveProposal(item, {
    proposalId: item.proposalId, editorialScore: 90,
    approvedBy: 'lu-developer476', approvedAt: '2026-12-05T22:00:00.000Z'
  }), /dos proveedores independientes/);
});

test('manual approval rejects already published proposals', () => {
  const item = proposal();
  item.reviewStatus = 'published';
  assert.throws(() => approveProposal(item, {
    proposalId: item.proposalId, editorialScore: 90,
    approvedBy: 'lu-developer476', approvedAt: '2026-12-05T22:00:00.000Z'
  }), /pendiente de aprobación/);
});


test('manual approval accepts a clearly labelled primary-source explainer without fabricated secondary citations', () => {
  const item = proposal();
  item.source = { url: 'https://arxiv.org/abs/2612.04372' };
  item.article.sources = [
    { title: 'Original paper', url: 'https://arxiv.org/abs/2612.04372' }
  ];
  item.article.editorialChecks.automatedScreening = {
    sourceMode: 'primary_source_explainer',
    primarySourceOnly: true,
    independentEvidenceProviders: []
  };
  const result = approveProposal(item, {
    proposalId: item.proposalId,
    editorialScore: 90,
    approvedBy: 'lu-developer476',
    approvedAt: '2026-12-05T22:00:00.000Z'
  });
  assert.equal(result.article.status, 'published');
  assert.equal(result.article.sources.length, 1);
  assert.equal(result.article.editorialChecks.automatedScreening.sourceMode, 'primary_source_explainer');
});
