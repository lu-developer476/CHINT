const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
async function readJson(file) { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
async function writeJson(file, value) { await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8'); }

function approveProposal(proposal, { proposalId, editorialScore, approvedBy, approvedAt }) {
  if (!proposal || proposal.proposalId !== proposalId || proposal.reviewStatus !== 'pending_human_approval') {
    throw new Error('La propuesta no existe, no coincide con el ID o ya no está pendiente de aprobación.');
  }
  if (!proposal.article || !proposal.article.id || !proposal.article.slug) throw new Error('La propuesta no contiene un artículo válido.');
  if (!Number.isFinite(editorialScore) || editorialScore < 85 || editorialScore > 100) throw new Error('La puntuación editorial debe estar entre 85 y 100.');
  if (!approvedBy || !approvedAt) throw new Error('Faltan los datos de la aprobación manual.');
  const screening = proposal.article.editorialChecks?.automatedScreening || {};
  const primarySourceOnly = screening.sourceMode === 'primary_source_explainer' && screening.primarySourceOnly === true;
  const sourceUrls = new Set((proposal.article.sources || []).map(source => source.url).filter(Boolean));
  if (primarySourceOnly) {
    if (!proposal.source?.url || !sourceUrls.has(proposal.source.url) || sourceUrls.size < 1) {
      throw new Error('El análisis de fuente primaria debe citar el enlace original de la propuesta.');
    }
  } else {
    const providers = new Set(screening.independentEvidenceProviders || []);
    if (providers.size < 2) throw new Error('La propuesta necesita evidencia bibliográfica relevante de al menos dos proveedores independientes.');
    if (sourceUrls.size < 3) throw new Error('La propuesta debe incluir su fuente principal y al menos dos referencias bibliográficas distintas.');
  }
  const approval = { approvedBy, approvedAt, editorialScore, approvalMethod: 'manual_workflow_dispatch' };
  const article = { ...proposal.article, editorialScore, status: 'published', publishedAt: approvedAt, editorialApproval: approval };
  return { article, proposal: { ...proposal, reviewStatus: 'published', publishedAt: approvedAt, approval, article } };
}

async function main() {
  const proposalId = String(process.env.PROPOSAL_ID || '').trim();
  const editorialScore = Number(process.env.EDITORIAL_SCORE);
  const approvedBy = String(process.env.APPROVED_BY || '').trim();
  const approvedAt = new Date().toISOString();
  if (!/^[a-f0-9]{8,64}$/i.test(proposalId)) throw new Error('PROPOSAL_ID debe ser el identificador hexadecimal de una propuesta CHINT.');
  if (!approvedBy) throw new Error('No se pudo identificar al usuario que aprobó la propuesta.');
  const relative = 'editorial/proposals/' + proposalId + '.json';
  const proposal = await readJson(relative);
  const result = approveProposal(proposal, { proposalId, editorialScore, approvedBy, approvedAt });
  const store = await readJson('content/articles.json');
  if (!Array.isArray(store.articles)) throw new Error('content/articles.json no contiene articles.');
  if (store.articles.some(article => article.id === result.article.id)) throw new Error('El artículo ya existe en content/articles.json y no se publicará dos veces.');
  store.articles.push(result.article);
  store.updatedAt = approvedAt;
  await writeJson('content/articles.json', store);
  await writeJson(relative, result.proposal);
  const markdownPath = path.join(ROOT, relative.slice(0, -5) + '.md');
  try {
    let markdown = await fs.readFile(markdownPath, 'utf8');
    markdown = markdown.replace('Propuesta editorial pendiente de aprobación humana. No está publicada.', 'Artículo publicado tras aprobación editorial manual.');
    await fs.writeFile(markdownPath, markdown, 'utf8');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  console.log(JSON.stringify({ published: result.article.slug, proposalId, editorialScore, approvedBy, approvedAt }, null, 2));
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT publish]', error);
  process.exitCode = 1;
});
module.exports = { approveProposal, main };
