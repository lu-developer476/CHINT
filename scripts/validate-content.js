const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_STATUSES = new Set(['draft', 'published', 'rejected']);

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
}

function isIsoDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validateArticle(article, categories, knownSlugs = new Set()) {
  const errors = [];
  const requiredStrings = ['id', 'slug', 'title', 'excerpt', 'category', 'status'];
  for (const key of requiredStrings) {
    if (typeof article[key] !== 'string' || !article[key].trim()) errors.push(key + ' es obligatorio.');
  }

  if (!ALLOWED_STATUSES.has(article.status)) errors.push('status debe ser draft, published o rejected.');
  if (article.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) errors.push('slug contiene caracteres no permitidos.');
  if (article.slug && knownSlugs.has(article.slug)) errors.push('slug duplicado: ' + article.slug);
  if (article.category && !categories.has(article.category)) errors.push('categoría inexistente: ' + article.category);
  if (!isIsoDate(article.publishedAt)) errors.push('publishedAt debe ser una fecha ISO 8601 válida.');
  if (!Array.isArray(article.tags)) errors.push('tags debe ser un arreglo.');
  if (!Array.isArray(article.sections) || article.sections.length === 0) errors.push('Debe existir al menos una sección.');
  if (!Array.isArray(article.sources)) errors.push('sources debe ser un arreglo.');

  const sections = Array.isArray(article.sections) ? article.sections : [];
  const sources = Array.isArray(article.sources) ? article.sources : [];
  const paragraphs = sections.flatMap(section => Array.isArray(section.paragraphs) ? section.paragraphs : []);
  if (article.status === 'published' && paragraphs.length < 3) errors.push('Un artículo publicado debe contener al menos tres párrafos.');
  const screening = article.editorialChecks?.automatedScreening || {};
  const primarySourceOnly = screening.sourceMode === 'primary_source_explainer' && screening.primarySourceOnly === true;
  if (article.status === 'published' && sources.length < (primarySourceOnly ? 1 : 2)) {
    errors.push(primarySourceOnly
      ? 'Un análisis de fuente primaria publicado debe citar la fuente original.'
      : 'Un artículo publicado debe citar al menos dos fuentes.');
  }

  for (const [index, section] of sections.entries()) {
    if (!section || typeof section.heading !== 'string' || !section.heading.trim()) errors.push('La sección ' + (index + 1) + ' necesita heading.');
    if (!Array.isArray(section.paragraphs) || section.paragraphs.some(p => typeof p !== 'string' || !p.trim())) {
      errors.push('La sección ' + (index + 1) + ' tiene paragraphs inválidos.');
    }
  }

  for (const [index, source] of sources.entries()) {
    let url;
    try { url = new URL(source?.url); } catch (_) { url = null; }
    if (!source || typeof source.title !== 'string' || !source.title.trim()) errors.push('La fuente ' + (index + 1) + ' necesita título.');
    if (!url || !['https:', 'http:'].includes(url.protocol)) errors.push('La fuente ' + (index + 1) + ' necesita una URL HTTP(S) válida.');
  }

  if (article.status === 'published') {
    if (!Number.isFinite(article.editorialScore) || article.editorialScore < 85 || article.editorialScore > 100) {
      errors.push('La publicación exige editorialScore entre 85 y 100.');
    }
    const approval = article.editorialApproval;
    const validApprover = typeof approval?.approvedBy === 'string' && approval.approvedBy.trim();
    const validApprovalDate = isIsoDate(approval?.approvedAt);
    const manualWorkflowApproval = approval?.approvalMethod === 'manual_workflow_dispatch' &&
      validApprover && validApprovalDate;
    const legacyPullRequestApproval = approval?.approvalMethod === 'merged_editorial_pull_request' &&
      validApprover && validApprovalDate &&
      Number.isInteger(approval.pullRequest) && approval.pullRequest > 0;
    if (!manualWorkflowApproval && !legacyPullRequestApproval) {
      errors.push('Un artículo publicado debe tener aprobación humana verificable mediante workflow_dispatch o un Pull Request editorial fusionado.');
    }
    if (article.editorialChecks?.criticalFailure === true) errors.push('El artículo presenta un fallo editorial crítico.');
  }

  return errors;
}

async function main() {
  const [content, categoryData] = await Promise.all([
    readJson('content/articles.json'),
    readJson('content/categories.json')
  ]);
  if (!Array.isArray(content.articles)) throw new Error('content/articles.json debe contener un arreglo articles.');
  const categories = new Set((categoryData.categories || []).map(item => item.slug));
  const slugs = new Set();
  let failures = 0;

  for (const article of content.articles) {
    const errors = validateArticle(article, categories, slugs);
    if (article.slug) slugs.add(article.slug);
    if (errors.length) {
      failures++;
      console.error('[CHINT validator] ' + (article.slug || article.id || 'artículo sin ID'));
      errors.forEach(error => console.error(' - ' + error));
    }
  }

  console.log('[CHINT validator] ' + content.articles.length + ' artículos inspeccionados; ' + failures + ' con errores.');
  if (failures) process.exitCode = 1;
}

if (require.main === module) {
  main().catch(error => {
    console.error('[CHINT validator] Error fatal:', error);
    process.exitCode = 1;
  });
}

module.exports = { validateArticle, isIsoDate };
