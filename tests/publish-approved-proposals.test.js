const test = require('node:test');
const assert = require('node:assert/strict');
const { approvalErrors } = require('../scripts/publish-approved-proposals');

function proposal() {
  return {
    editorialChecklist: {
      sourceOpenedAndRead: true,
      claimsCheckedAgainstPrimaryMaterial: true,
      limitationsAndCounterevidenceReviewed: true,
      bibliographyExpandedToAtLeastTwoSources: true,
      copyAndCitationsReviewed: true
    },
    editorialApproval: {
      approved: true, approvedBy: 'editor', approvedAt: '2026-12-04T12:00:00.000Z',
      rationale: 'Fuentes primarias contrastadas y texto revisado.', editorialScore: 92
    }
  };
}
test('publishing requires explicit approval, complete review checklist and score', () => {
  assert.deepEqual(approvalErrors(proposal()), []);
});
test('unapproved proposals cannot be published', () => {
  const item = proposal();
  item.editorialApproval.approved = false;
  assert.ok(approvalErrors(item).some(error => error.includes('Falta aprobación')));
});
test('approved proposal still cannot publish with missing checklist or low score', () => {
  const item = proposal();
  item.editorialChecklist.copyAndCitationsReviewed = false;
  item.editorialApproval.editorialScore = 84;
  const errors = approvalErrors(item);
  assert.ok(errors.some(error => error.includes('copyAndCitationsReviewed')));
  assert.ok(errors.some(error => error.includes('editorialScore')));
});
