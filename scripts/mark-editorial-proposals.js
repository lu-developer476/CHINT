const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');

async function main() {
  const ids = new Set(String(process.env.CHINT_PROPOSAL_IDS || '')
    .split(',').map(value => value.trim()).filter(Boolean));
  if (!ids.size) throw new Error('No se recibieron IDs de propuestas para registrar.');
  const file = path.join(ROOT, 'content', 'drafts.json');
  const store = JSON.parse(await fs.readFile(file, 'utf8'));
  let updated = 0;
  for (const draft of store.drafts || []) {
    if (!ids.has(draft.id) || draft.status !== 'draft_pending_editorial_review') continue;
    await fs.access(path.join(ROOT, 'editorial', 'proposals', draft.id + '.json'));
    draft.status = 'proposal_committed_for_review';
    draft.proposalPath = 'editorial/proposals/' + draft.id + '.json';
    draft.proposalCommittedAt = new Date().toISOString();
    updated++;
  }
  if (updated !== ids.size) throw new Error('No se pudieron registrar todas las propuestas guardadas: ' + updated + '/' + ids.size);
  store.updatedAt = new Date().toISOString();
  await fs.writeFile(file, JSON.stringify(store, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ committedForReview: updated, proposalIds: [...ids] }, null, 2));
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT proposal tracking]', error);
  process.exitCode = 1;
});
module.exports = { main };
