const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
}
async function writeJson(file, value) {
  await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8');
}

async function main() {
  const base = process.env.PR_BASE_SHA;
  const head = process.env.PR_HEAD_SHA;
  const approvedBy = process.env.PR_MERGED_BY;
  const approvedAt = process.env.PR_MERGED_AT;
  const pullRequest = Number(process.env.PR_NUMBER);

  if (!base || !head || !approvedBy || !approvedAt || !Number.isInteger(pullRequest)) {
    throw new Error('Faltan datos verificables de aprobación del Pull Request.');
  }

  const changed = execFileSync('git', ['diff', '--name-only', base + '...' + head], { encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const proposalPaths = changed.filter(file => file.startsWith('editorial/proposals/') && file.endsWith('.json'));
  if (!proposalPaths.length) {
    console.log('[CHINT publish] El PR fusionado no contiene propuestas editoriales.');
    return;
  }

  const store = await readJson('content/articles.json');
  if (!Array.isArray(store.articles)) throw new Error('content/articles.json no contiene articles.');
  const known = new Set(store.articles.map(article => article.id));
  const published = [];

  for (const relative of proposalPaths) {
    const proposal = await readJson(relative);
    if (proposal.reviewStatus !== 'pending_human_approval' || !proposal.article) continue;
    const article = proposal.article;
    if (known.has(article.id)) continue;
    if (!Number.isFinite(article.editorialScore) || article.editorialScore < 85 || article.editorialScore > 100) {
      throw new Error('La propuesta ' + proposal.proposalId + ' requiere editorialScore entre 85 y 100 antes de publicarse.');
    }

    article.status = 'published';
    article.publishedAt = approvedAt;
    article.editorialApproval = {
      approvedBy,
      approvedAt,
      pullRequest,
      approvalMethod: 'merged_editorial_pull_request'
    };
    store.articles.push(article);
    known.add(article.id);

    proposal.reviewStatus = 'published';
    proposal.publishedAt = approvedAt;
    proposal.approval = article.editorialApproval;
    await writeJson(relative, proposal);
    const markdownPath = path.join(ROOT, relative.slice(0, -5) + '.md');
    try {
      let markdown = await fs.readFile(markdownPath, 'utf8');
      markdown = markdown.replace('Propuesta editorial pendiente de aprobación humana. No está publicada.', 'Artículo publicado tras aprobación editorial.');
      await fs.writeFile(markdownPath, markdown, 'utf8');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    published.push(article.slug);
  }

  if (!published.length) {
    console.log('[CHINT publish] No había propuestas nuevas pendientes de aprobación.');
    return;
  }

  store.updatedAt = approvedAt;
  await writeJson('content/articles.json', store);
  console.log(JSON.stringify({ published, approvedBy, pullRequest }, null, 2));
}

if (require.main === module) main().catch(error => {
  console.error('[CHINT publish]', error);
  process.exitCode = 1;
});
module.exports = { main };
