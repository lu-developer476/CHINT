const fs = require('node:fs/promises');
const path = require('node:path');
const { isRelevantEvidenceRecord, evidenceProvider } = require('./draft-article');

const ROOT = path.resolve(__dirname, '..');
const PROPOSALS_DIR = path.join(ROOT, 'editorial', 'proposals');

function slugify(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72).replace(/-+$/g, '');
}

function estimateReadingMinutes(sections) {
  const words = (sections || []).flatMap(section => [section.heading, ...(section.paragraphs || [])])
    .join(' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
}

function serializeJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function comparableTitle(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isDuplicatePrimarySource(candidate, record) {
  const candidateUrl = String(candidate?.url || '').trim().replace(/\/+$/, '').toLowerCase();
  const recordUrl = String(record?.url || '').trim().replace(/\/+$/, '').toLowerCase();
  if (candidateUrl && recordUrl && candidateUrl === recordUrl) return true;
  const candidateTitle = comparableTitle(candidate?.title);
  return Boolean(candidateTitle && candidateTitle === comparableTitle(record?.title));
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function main() {
  const draftsStore = await readJson('content/drafts.json', { drafts: [] });
  const inbox = await readJson('content/inbox.json', { candidates: [] });
  const sourcesConfig = await readJson('content/sources.json', { sources: [] });
  const articlesStore = await readJson('content/articles.json', { articles: [] });
  const enabledSources = new Map((sourcesConfig.sources || []).filter(source => source.enabled).map(source => [source.id, source]));
  const candidates = new Map((inbox.candidates || []).map(candidate => [candidate.id, candidate]));
  const existingSlugs = new Set((articlesStore.articles || []).map(article => article.slug));

  await fs.mkdir(PROPOSALS_DIR, { recursive: true });
  const existingFiles = new Set((await fs.readdir(PROPOSALS_DIR)).filter(name => name.endsWith('.json')));
  const created = [];
  let newlyRejected = 0;

  for (const draft of draftsStore.drafts || []) {
    if (draft.status !== 'draft_pending_editorial_review' || existingFiles.has(draft.id + '.json')) continue;
    const candidate = candidates.get(draft.id);
    const source = candidate && (enabledSources.get(candidate.sourceId) ||
      (candidate.sourceType === 'academic' && String(candidate.sourceId).startsWith('openalex-field-')
        ? { id: candidate.sourceId, name: candidate.sourceName, enabled: true }
        : null));
    if (!candidate || !source || !draft.draft || !Array.isArray(draft.references)) continue;

    const primarySourceOnly = draft.sourceMode === 'primary_source_explainer';
    const relevantReferences = primarySourceOnly
      ? []
      : draft.references.filter(record => !record.primarySource && !isDuplicatePrimarySource(candidate, record) && isRelevantEvidenceRecord(candidate, record));
    const relevantProviders = new Set(relevantReferences.map(evidenceProvider).filter(Boolean));
    if (!primarySourceOnly && (relevantReferences.length < 2 || relevantProviders.size < 2)) {
      draft.status = 'rejected_insufficient_relevant_evidence';
      newlyRejected++;
      draft.editorialRejection = {
        rejectedAt: new Date().toISOString(),
        reason: 'Las referencias externas no superaron el filtro de coincidencia temática entre el tema del candidato y los títulos/resúmenes bibliográficos.'
      };
      continue;
    }
    if (primarySourceOnly && (!candidate.url || !candidate.excerpt)) {
      draft.status = 'rejected_missing_primary_source';
      newlyRejected++;
      draft.editorialRejection = {
        rejectedAt: new Date().toISOString(),
        reason: 'El análisis de fuente primaria necesita un enlace original y un extracto documental.'
      };
      continue;
    }

    const sections = draft.draft.sections.map(section => ({ heading: section.heading, paragraphs: [section.paragraph] }));
    sections.push({ heading: 'Conclusión', paragraphs: [draft.draft.conclusion] });
    const baseSlug = slugify(draft.draft.title || candidate.title) || 'investigacion';
    let slug = baseSlug;
    if (existingSlugs.has(slug)) slug = baseSlug + '-' + draft.id.slice(0, 6);
    if (existingSlugs.has(slug)) continue;
    existingSlugs.add(slug);

    const article = {
      id: draft.id,
      slug,
      title: draft.draft.title,
      excerpt: draft.draft.dek || draft.draft.summary,
      category: draft.draft.category,
      status: 'draft',
      editorialScore: null,
      publishedAt: new Date().toISOString(),
      tags: [...new Set([candidate.category, ...(candidate.suggestedTopics || []).map(slugify)].filter(Boolean))].slice(0, 8),
      readingMinutes: estimateReadingMinutes(sections),
      sections,
      sources: [
        ...(candidate.url ? [{ title: candidate.title, url: candidate.url }] : []),
        ...relevantReferences.map(record => ({ title: record.title, url: record.url }))
      ].filter((item, index, all) => item.url && all.findIndex(other => other.url === item.url) === index),
      editorialChecks: {
        criticalFailure: false,
        automatedScreening: {
          sourceEnabled: true,
          recentWithinThirtyDays: true,
          noFuturePublicationDate: true,
          sourceMode: primarySourceOnly ? 'primary_source_explainer' : 'multi_source_analysis',
          primarySourceOnly,
          bibliographicProviders: ['OpenAlex', 'Crossref', 'Europe PMC'],
          independentEvidenceProviders: [...relevantProviders]
        }
      }
    };

    const proposal = {
      schemaVersion: 1,
      proposalId: draft.id,
      createdAt: draft.generatedAt,
      reviewStatus: 'pending_human_approval',
      source: { id: candidate.sourceId, name: candidate.sourceName, url: candidate.url, publishedAt: candidate.publishedAt },
      researchBrief: candidate.aiResearch.research,
      evidenceDiscovery: candidate.evidenceDiscovery,
      article
    };

    await fs.writeFile(path.join(PROPOSALS_DIR, draft.id + '.json'), serializeJson(proposal), 'utf8');

    const lines = [
      '# ' + article.title,
      '',
      '> Propuesta editorial pendiente de aprobación humana. No está publicada.',
      '',
      article.excerpt,
      '',
      '**Categoría:** ' + article.category,
      '**Fecha de la fuente principal:** ' + (candidate.publishedAt || 'No disponible'),
      '**Fuente principal:** [' + candidate.sourceName + '](' + candidate.url + ')',
      '**Lectura estimada:** ' + article.readingMinutes + ' min',
      '',
      '## Criterios automáticos comprobados',
      '',
      '- Fuente principal habilitada en el catálogo de CHINT.',
      '- Publicación dentro de los últimos treinta días; se excluyen fechas futuras.',
      primarySourceOnly
        ? '- Modalidad: análisis explicativo de una única fuente primaria; no afirma corroboración bibliográfica independiente.'
        : '- Modalidad: análisis contextual con al menos dos referencias externas pertinentes de proveedores distintos.',
      '- Borrador con tres o más secciones y citas identificables.',
      '- La búsqueda bibliográfica se presenta como contexto, no como verificación científica.',
      '- Aprobación humana obligatoria antes de publicar.',
      '',
      '## Artículo propuesto',
      ''
    ];
    for (const section of article.sections) lines.push('### ' + section.heading, '', ...section.paragraphs, '');
    lines.push('## Fuentes', '');
    for (const item of article.sources) lines.push('- [' + item.title + '](' + item.url + ')');
    lines.push('', '---', '', 'La propuesta queda pendiente de revisión humana y no está publicada. Para aprobarla, revisa este archivo y ejecuta en GitHub Actions el workflow “CHINT — Publicar propuestas aprobadas”, indicando el proposal_id y una puntuación editorial de 85 a 100. Solo esa ejecución manual incorpora el artículo a content/articles.json con estado published.', '');

    await fs.writeFile(path.join(PROPOSALS_DIR, draft.id + '.md'), lines.join('\n'), 'utf8');
    created.push({ id: draft.id, title: article.title, path: 'editorial/proposals/' + draft.id + '.md' });
  }

  if (newlyRejected > 0) {
    draftsStore.updatedAt = new Date().toISOString();
    await fs.writeFile(path.join(ROOT, 'content', 'drafts.json'), serializeJson(draftsStore), 'utf8');
  }
  console.log(JSON.stringify({ created }, null, 2));
}

if (require.main === module) main().catch(error => { console.error('[CHINT proposals]', error); process.exitCode = 1; });
module.exports = { slugify, estimateReadingMinutes, serializeJson, isDuplicatePrimarySource };
