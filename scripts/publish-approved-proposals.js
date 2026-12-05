const fs = require('node:fs/promises');
const path = require('node:path');
const { validateArticle } = require('./validate-content');
const ROOT = path.resolve(__dirname, '..');

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
}
async function writeJson(file, value) {
  await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8');
}
function approvalErrors(proposal) {
  const errors = [];
  const approval = proposal.editorialApproval;
  if (!approval || approval.approved !== true) return ['Falta aprobación editorial explícita.'];
  for (const key of ['approvedBy', 'approvedAt', 'rationale']) {
    if (typeof approval[key] !== 'string' || !approval[key].trim()) errors.push('Falta editorialApproval.' + key + '.');
  }
  if (!Number.isFinite(Date.parse(approval.approvedAt || ''))) errors.push('approvedAt debe ser una fecha válida.');
  if (!Number.isFinite(approval.editorialScore) || approval.editorialScore < 85 || approval.editorialScore > 100) {
    errors.push('editorialScore debe estar entre 85 y 100.');
  }
  const checklist = proposal.editorialChecklist || {};
  for (const key of [
    'sourceOpenedAndRead', 'claimsCheckedAgainstPrimaryMaterial',
    'limitationsAndCounterevidenceReviewed', 'bibliographyExpandedToAtLeastTwoSources',
    'copyAndCitationsReviewed'
  ]) if (checklist[key] !== true) errors.push('Falta completar editorialChecklist.' + key + '.');
  return errors;
}
async function main() {
  const proposalsDir = path.join(ROOT, 'content', 'proposals');
  const names = (await fs.readdir(proposalsDir).catch(() => [])).filter(name => name.endsWith('.json')).sort();
  const [store, categoryData] = await Promise.all([
    readJson('content/articles.json'),
    readJson('content/categories.json')
  ]);
  if (!Array.isArray(store.articles)) throw new Error('content/articles.json no contiene el arreglo articles.');
  const categories = new Set((categoryData.categories || []).map(item => item.slug));
  const ids = new Set(store.articles.map(article => article.id));
  const slugs = new Set(store.articles.map(article => article.slug));
  let published = 0;
  for (const name of names) {
    const file = path.join('content', 'proposals', name);
    const proposal = await readJson(file);
    if (proposal.editorialStatus === 'published' || ids.has(proposal.article?.id)) continue;
    const errors = approvalErrors(proposal);
    if (errors.length) {
      if (proposal.editorialApproval?.approved === true) {
        console.error('[CHINT publish] Aprobación incompleta en ' + name + ': ' + errors.join(' '));
      }
      continue;
    }
    const article = {
      ...proposal.article,
      status: 'published',
      publishedAt: new Date().toISOString(),
      editorialScore: proposal.editorialApproval.editorialScore,
      editorialChecks: { criticalFailure: false }
    };
    const validation = validateArticle(article, categories, slugs);
    if (validation.length) {
      console.error('[CHINT publish] Artículo inválido en ' + name + ': ' + validation.join(' '));
      continue;
    }
    store.articles.push(article);
    ids.add(article.id);
    slugs.add(article.slug);
    proposal.editorialStatus = 'published';
    proposal.publishedAt = article.publishedAt;
    await writeJson(file, proposal);
    published++;
    console.log('[CHINT publish] Publicado: ' + article.title);
  }
  if (published) {
    store.updatedAt = new Date().toISOString();
    await writeJson('content/articles.json', store);
  }
  console.log(JSON.stringify({ published, totalPublished: store.articles.filter(item => item.status === 'published').length }, null, 2));
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT publish] Error fatal:', error);
  process.exitCode = 1;
});
module.exports = { approvalErrors };
