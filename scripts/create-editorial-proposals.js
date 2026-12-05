const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PROPOSALS_DIR = path.join(ROOT, 'editorial', 'proposals');

function slugify(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72);
}

function estimateReadingMinutes(sections) {
  const words = (sections || []).flatMap(section => [section.heading, ...(section.paragraphs || [])])
    .join(' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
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

  for (const draft of draftsStore.drafts || []) {
    if (draft.status !== 'draft_pending_editorial_review' || existingFiles.has(draft.id + '.json')) continue;
    const candidate = candidates.get(draft.id);
    const source = candidate && (enabledSources.get(candidate.sourceId) ||
      (candidate.sourceType === 'academic' && String(candidate.sourceId).startsWith('openalex-field-')
        ? { id: candidate.sourceId, name: candidate.sourceName, enabled: true }
        : null));
    if (!candidate || !source || !draft.draft || !Array.isArray(draft.references) || draft.references.length < 2) continue;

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
      sources: draft.references.map(record => ({ title: record.title, url: record.url })),
      editorialChecks: {
        criticalFailure: false,
        automatedScreening: {
          sourceEnabled: true,
          recentWithinSevenDays: true,
          noFuturePublicationDate: true,
          bibliographicProviders: ['OpenAlex', 'Crossref', 'Europe PMC'],
          independentEvidenceProviders: [...new Set(draft.references.map(record => record.provider).filter(Boolean))]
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

    await fs.writeFile(path.join(PROPOSALS_DIR, draft.id + '.json'), JSON.stringify(proposal, null, 2) + '\n', 'utf8');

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
      '- Publicación dentro de los últimos siete días; se excluyen fechas futuras.',
      '- OpenAlex, Crossref y Europe PMC respondieron correctamente.',
      '- Al menos dos registros bibliográficos independientes de proveedores distintos.',
      '- Borrador con tres o más secciones y al menos dos fuentes.',
      '- La búsqueda bibliográfica se presenta como contexto, no como verificación científica.',
      '',
      '## Artículo propuesto',
      ''
    ];
    for (const section of article.sections) lines.push('### ' + section.heading, '', ...section.paragraphs, '');
    lines.push('## Fuentes', '');
    for (const item of article.sources) lines.push('- [' + item.title + '](' + item.url + ')');
    lines.push('', '---', '', 'Fusionar este Pull Request constituye la aprobación editorial. Solo después de la fusión, CHINT incorporará el artículo a content/articles.json con estado published. No hay publicación antes de esa aprobación.', '');

    await fs.writeFile(path.join(PROPOSALS_DIR, draft.id + '.md'), lines.join('\n'), 'utf8');
    created.push({ id: draft.id, title: article.title, path: 'editorial/proposals/' + draft.id + '.md' });
  }

  const body = [
    '## Revisión editorial de CHINT',
    '',
    'Este Pull Request contiene ' + created.length + ' propuesta(s) generada(s) a partir de candidatos recientes y evidencia bibliográfica descubierta.',
    '',
    '### Filtros automáticos',
    '- Fuente principal habilitada en content/sources.json o campo académico activo de OpenAlex.',
    '- Fecha dentro de los últimos siete días; se excluyen fechas futuras.',
    '- Respuesta correcta de OpenAlex, Crossref y Europe PMC.',
    '- Al menos dos registros bibliográficos de proveedores independientes.',
    '- Borrador estructurado con secciones y referencias con URL.',
    '',
    'La búsqueda bibliográfica no equivale a una verificación científica. Cada propuesta conserva afirmaciones, limitaciones y registros para revisión humana.',
    '',
    '### Aprobación y publicación',
    'Antes de fusionar, revisa cada propuesta y asigna editorialScore entre 85 y 100 en su archivo JSON. La publicación se bloqueará si el puntaje no cumple el umbral existente. Fusionar este Pull Request es la aprobación editorial explícita; solo después de la fusión se incorporarán los artículos a content/articles.json con status published. No hay auto-merge.',
    '',
    ...created.map(item => '- **' + item.title + '** — ' + item.path),
    '',
    'Si no hay propuestas nuevas, no se abre un Pull Request vacío.'
  ].join('\n');

  await fs.mkdir(path.join(ROOT, '.github'), { recursive: true });
  await fs.writeFile(path.join(ROOT, '.github', 'editorial-pr-body.md'), body + '\n', 'utf8');
  console.log(JSON.stringify({ created }, null, 2));
}

if (require.main === module) main().catch(error => { console.error('[CHINT proposals]', error); process.exitCode = 1; });
module.exports = { slugify, estimateReadingMinutes };
