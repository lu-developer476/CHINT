const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAX_CANDIDATES = Math.max(1, Math.min(3, Number(process.env.CHINT_VERIFY_MAX_ITEMS || 1)));
const MAX_CLAIMS = 3;
const RESULTS_PER_CLAIM = 5;
const USER_AGENT = 'CHINT-EvidenceDiscovery/0.3 (+https://github.com/lu-developer476/CHINT)';

function cleanText(value, max = 1000) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, max);
}

function buildEvidenceQuery(claim) {
  return cleanText(claim, 500);
}

function normalizeEvidenceResult(work) {
  const authors = (work.authorships || []).slice(0, 8)
    .map(item => item.author?.display_name).filter(Boolean);
  const source = work.primary_location?.source || {};
  const inverted = work.abstract_inverted_index || {};
  const words = [];
  for (const [word, positions] of Object.entries(inverted)) {
    for (const position of positions || []) words[position] = word;
  }
  const abstract = cleanText(words.filter(Boolean).join(' '), 900);
  return {
    openAlexId: work.id || null,
    doi: work.doi || work.ids?.doi || null,
    title: cleanText(work.title, 350),
    publicationDate: work.publication_date || null,
    workType: work.type || null,
    authors,
    source: source.display_name || null,
    abstract,
    citedByCount: Number(work.cited_by_count || 0),
    url: work.doi || work.id || work.primary_location?.landing_page_url || null,
    primaryField: work.primary_topic?.field?.display_name || null
  };
}

function buildClaimEvidence(claim, works, searchedAt = new Date().toISOString()) {
  const unique = new Map();
  for (const work of works || []) {
    const item = normalizeEvidenceResult(work);
    if (!item.title || !item.openAlexId) continue;
    unique.set(item.openAlexId, item);
  }
  return {
    claim,
    searchedAt,
    resultCount: unique.size,
    assessment: 'pending',
    interpretation: unique.size
      ? 'Se encontraron publicaciones relacionadas. La coincidencia de búsqueda no demuestra ni refuta la afirmación.'
      : 'No se encontraron registros con esta consulta. La ausencia de resultados no demuestra que la afirmación sea falsa.',
    records: [...unique.values()].slice(0, RESULTS_PER_CLAIM)
  };
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
}
async function writeJson(file, value) {
  await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\\n', 'utf8');
}
async function searchOpenAlex(claim) {
  const params = new URLSearchParams({
    search: buildEvidenceQuery(claim),
    'per-page': String(RESULTS_PER_CLAIM),
    sort: 'relevance_score:desc',
    select: 'id,doi,ids,title,publication_date,type,authorships,abstract_inverted_index,cited_by_count,primary_location,primary_topic'
  });
  const response = await fetch('https://api.openalex.org/works?' + params, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error('OpenAlex respondió HTTP ' + response.status);
  const payload = await response.json();
  return payload.results || [];
}

async function main() {
  const inbox = await readJson('content/inbox.json');
  const candidates = (inbox.candidates || [])
    .filter(item => item.aiResearch?.research?.claims_to_verify?.length && !item.evidenceDiscovery)
    .slice(0, MAX_CANDIDATES);
  if (!candidates.length) {
    console.log('[CHINT evidence] No hay briefs pendientes de búsqueda de evidencia.');
    return;
  }

  let completed = 0;
  for (const candidate of candidates) {
    const claims = candidate.aiResearch.research.claims_to_verify.slice(0, MAX_CLAIMS);
    const checks = [];
    for (const claim of claims) {
      try {
        const works = await searchOpenAlex(claim);
        checks.push(buildClaimEvidence(claim, works));
      } catch (error) {
        checks.push({
          claim, searchedAt: new Date().toISOString(), resultCount: 0,
          assessment: 'search_error', interpretation: 'La búsqueda de literatura falló: ' + error.message,
          records: []
        });
      }
    }
    candidate.evidenceDiscovery = {
      provider: 'OpenAlex',
      discoveredAt: new Date().toISOString(),
      status: 'discovery_only',
      notice: 'Estos resultados son pistas bibliográficas. No constituyen verificación, corroboración ni refutación de las afirmaciones.',
      checks
    };
    completed++;
    console.log('[CHINT evidence] ' + candidate.title + ': ' + checks.length + ' afirmaciones consultadas.');
  }

  inbox.updatedAt = new Date().toISOString();
  await writeJson('content/inbox.json', inbox);
  console.log(JSON.stringify({ candidatesProcessed: completed }, null, 2));
}

if (require.main === module) main().catch(error => {
  console.error('[CHINT evidence] Error fatal:', error);
  process.exitCode = 1;
});

module.exports = { buildEvidenceQuery, normalizeEvidenceResult, buildClaimEvidence };
