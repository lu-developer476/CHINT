const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');

async function main() {
  const ids = new Set(String(process.env.CHINT_PROPOSAL_IDS || '').split(',').map(value => value.trim()).filter(Boolean));
  const pullRequest = Number(process.env.CHINT_PROPOSAL_PR_NUMBER);
  const pullRequestUrl = process.env.CHINT_PROPOSAL_PR_URL || '';
  if (!ids.size || !Number.isInteger(pullRequest) || !pullRequestUrl) throw new Error('Faltan IDs o datos del Pull Request editorial.');
  const file = path.join(ROOT, 'content', 'drafts.json');
  const store = JSON.parse(await fs.readFile(file, 'utf8'));
  let updated = 0;
  for (const draft of store.drafts || []) {
    if (!ids.has(draft.id) || draft.status !== 'draft_pending_editorial_review') continue;
    draft.status = 'proposal_submitted';
    draft.proposalPullRequest = pullRequest;
    draft.proposalPullRequestUrl = pullRequestUrl;
    draft.proposalSubmittedAt = new Date().toISOString();
    updated++;
  }
  if (updated !== ids.size) throw new Error('No se pudieron marcar todas las propuestas como enviadas: ' + updated + '/' + ids.size);
  store.updatedAt = new Date().toISOString();
  await fs.writeFile(file, JSON.stringify(store, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ updated, pullRequest, pullRequestUrl }, null, 2));
}
if (require.main === module) main().catch(error => { console.error('[CHINT proposal tracking]', error); process.exitCode = 1; });
