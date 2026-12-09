const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { selectBalancedCandidates, categoryCountsFromContent } = require('./editorial-diversity');
const MAX_CANDIDATES = Math.max(1, Math.min(8, Number(process.env.CHINT_VERIFY_MAX_ITEMS || 8)));
const MAX_CLAIMS = 3;
const RESULTS_PER_PROVIDER = 5;
const USER_AGENT = 'CHINT-EvidenceDiscovery/0.5 (+https://github.com/lu-developer476/CHINT)';
const PROVIDERS = ['OpenAlex', 'Crossref', 'Europe PMC'];

function cleanText(value, max = 1000) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim().slice(0, max);
}
function buildEvidenceQuery(claim) { return cleanText(claim, 500); }
function reconstructAbstract(inverted) {
  const words = [];
  for (const [word, positions] of Object.entries(inverted || {})) {
    for (const position of positions || []) words[position] = word;
  }
  return cleanText(words.filter(Boolean).join(' '), 1200);
}
function normalizeOpenAlex(work) {
  const authors = (work.authorships || []).slice(0, 8).map(item => item.author?.display_name).filter(Boolean);
  const source = work.primary_location?.source || {};
  const doi = work.doi || work.ids?.doi || null;
  return {
    recordId: 'openalex:' + (work.id || doi || work.title),
    provider: 'OpenAlex', openAlexId: work.id || null, doi,
    title: cleanText(work.title, 350), publicationDate: work.publication_date || null,
    workType: work.type || null, authors, source: source.display_name || null,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    citedByCount: Number(work.cited_by_count || 0),
    url: doi || work.id || work.primary_location?.landing_page_url || null,
    primaryField: work.primary_topic?.field?.display_name || null
  };
}
function normalizeCrossref(work) {
  const authors = (work.author || []).slice(0, 8).map(author => [author.given, author.family].filter(Boolean).join(' ')).filter(Boolean);
  const dateParts = work.published?.['date-parts']?.[0] || work.created?.['date-parts']?.[0] || [];
  const publicationDate = dateParts.length ? dateParts.map((part, index) => index === 0 ? String(part) : String(part).padStart(2, '0')).join('-') : null;
  const doi = work.DOI ? 'https://doi.org/' + work.DOI : null;
  return {
    recordId: 'crossref:' + (work.DOI || work.URL || work.title?.[0] || 'unknown'),
    provider: 'Crossref', openAlexId: null, doi,
    title: cleanText((work.title || [])[0], 350), publicationDate,
    workType: work.type || null, authors,
    source: cleanText((work['container-title'] || [])[0], 250) || null,
    abstract: cleanText(work.abstract, 1200),
    citedByCount: Number(work['is-referenced-by-count'] || 0),
    url: doi || work.URL || null, primaryField: null
  };
}
function normalizeEuropePmc(work) {
  const doi = work.doi ? 'https://doi.org/' + work.doi.replace(/^https?:\/\/doi.org\//i, '') : null;
  return {
    recordId: 'europepmc:' + (work.id || work.pmid || work.pmcid || doi || work.title),
    provider: 'Europe PMC', openAlexId: null, doi,
    title: cleanText(work.title, 350), publicationDate: work.firstPublicationDate || work.pubYear || null,
    workType: work.pubType || null,
    authors: (work.authorList?.author || []).slice(0, 8).map(author => author.fullName || [author.firstName, author.lastName].filter(Boolean).join(' ')).filter(Boolean),
    source: work.journalTitle || work.journalInfo?.journal?.title || null,
    abstract: cleanText(work.abstractText, 1200),
    citedByCount: Number(work.citedByCount || 0),
    url: doi || (work.pmid ? 'https://pubmed.ncbi.nlm.nih.gov/' + work.pmid + '/' : work.pmcid ? 'https://europepmc.org/articles/' + work.pmcid : null),
    primaryField: 'Biomedicina'
  };
}
function deduplicateRecords(records) {
  const seen = new Set();
  return records.filter(record => {
    if (!record.title || !record.recordId) return false;
    const key = (record.doi || record.recordId).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function successfulProviderCount(providerStatus) {
  return PROVIDERS.filter(name => providerStatus?.[name]?.status === 'success').length;
}
function hasProviderFailures(checks) {
  return (checks || []).some(check => successfulProviderCount(check.providers) < 2);
}
function parseRetryAfter(value, now = Date.now()) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}
const lastProviderRequestAt = new Map();
async function waitForProviderSlot(provider) {
  const minimumInterval = provider === 'OpenAlex' ? 1500 : 350;
  const previous = lastProviderRequestAt.get(provider) || 0;
  const wait = Math.max(0, previous + minimumInterval - Date.now());
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastProviderRequestAt.set(provider, Date.now());
}
function buildClaimEvidence(claim, records, searchedAt = new Date().toISOString(), providerStatus = {}) {
  const unique = deduplicateRecords(records || []);
  return {
    claim, searchedAt, resultCount: unique.length,
    providers: providerStatus,
    assessment: 'pending',
    interpretation: unique.length
      ? 'Se encontraron publicaciones relacionadas en índices bibliográficos. La coincidencia de búsqueda no demuestra ni refuta la afirmación.'
      : 'No se encontraron registros con estas consultas. La ausencia de resultados no demuestra que la afirmación sea falsa.',
    records: unique.slice(0, RESULTS_PER_PROVIDER * 3)
  };
}
async function readJson(file) { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
async function writeJson(file, value) { await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8'); }
async function fetchJson(url, provider) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await waitForProviderSlot(provider);
      const response = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(25000)
      });
      if (response.ok) return response.json();
      const retryable = [429, 500, 502, 503, 504].includes(response.status);
      const error = new Error(provider + ' respondió HTTP ' + response.status);
      if (!retryable || attempt === 2) throw error;
      const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
      const delay = retryAfter === null ? Math.min(12000, 1500 * (2 ** attempt)) : retryAfter;
      if (delay > 30000) {
        error.message += '; Retry-After excede el presupuesto de espera de 30 segundos';
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, delay));
      lastError = error;
    } catch (error) {
      lastError = error;
      const retryableNetworkError = error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError;
      if (!retryableNetworkError || attempt === 2) throw error;
      await new Promise(resolve => setTimeout(resolve, Math.min(12000, 1500 * (2 ** attempt))));
    }
  }
  throw lastError || new Error(provider + ': solicitud fallida tras varios intentos.');
}
async function searchOpenAlex(claim) {
  const params = new URLSearchParams({
    search: buildEvidenceQuery(claim), 'per-page': String(RESULTS_PER_PROVIDER),
    sort: 'relevance_score:desc',
    select: 'id,doi,ids,title,publication_date,type,authorships,abstract_inverted_index,cited_by_count,primary_location,primary_topic'
  });
  const data = await fetchJson('https://api.openalex.org/works?' + params, 'OpenAlex');
  return (data.results || []).map(normalizeOpenAlex);
}
async function searchCrossref(claim) {
  const params = new URLSearchParams({
    'query.bibliographic': buildEvidenceQuery(claim), rows: String(RESULTS_PER_PROVIDER),
    select: 'DOI,title,author,published,created,container-title,type,URL,is-referenced-by-count,abstract'
  });
  const data = await fetchJson('https://api.crossref.org/works?' + params, 'Crossref');
  return (data.message?.items || []).map(normalizeCrossref);
}
async function searchEuropePmc(claim) {
  const params = new URLSearchParams({
    query: buildEvidenceQuery(claim), format: 'json', pageSize: String(RESULTS_PER_PROVIDER),
    resultType: 'core'
  });
  const data = await fetchJson('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + params, 'Europe PMC');
  return (data.resultList?.result || []).map(normalizeEuropePmc);
}
async function discoverClaim(claim, searchedAt = new Date().toISOString()) {
  const providers = [
    ['OpenAlex', searchOpenAlex],
    ['Crossref', searchCrossref],
    ['Europe PMC', searchEuropePmc]
  ];
  const records = [];
  const providerStatus = {};
  for (const [name, search] of providers) {
    try {
      const found = await search(claim);
      records.push(...found);
      providerStatus[name] = { status: 'success', resultCount: found.length };
    } catch (error) {
      providerStatus[name] = { status: 'error', message: error.message };
    }
  }
  return buildClaimEvidence(claim, records, searchedAt, providerStatus);
}
function selectCandidatesForEvidence(candidates = [], articles = [], drafts = [], limit = MAX_CANDIDATES) {
  const pending = (candidates || []).filter(item =>
    item?.aiResearch?.research?.claims_to_verify?.length &&
    (!item.evidenceDiscovery || item.evidenceDiscovery.status === 'discovery_partial')
  );
  const counts = categoryCountsFromContent(articles, drafts);
  return selectBalancedCandidates(pending, counts, limit);
}

async function main() {
  const [inbox, articlesStore, draftsStore] = await Promise.all([
    readJson('content/inbox.json'),
    readJson('content/articles.json').catch(() => ({ articles: [] })),
    readJson('content/drafts.json').catch(() => ({ drafts: [] }))
  ]);
  const candidates = selectCandidatesForEvidence(
    inbox.candidates || [], articlesStore.articles || [], draftsStore.drafts || [], MAX_CANDIDATES
  );
  if (!candidates.length) {
    console.log('[CHINT evidence] No hay briefs pendientes de búsqueda de evidencia.');
    return;
  }
  let completed = 0;
  for (const candidate of candidates) {
    const claims = candidate.aiResearch.research.claims_to_verify.slice(0, MAX_CLAIMS);
    const checks = [];
    for (const claim of claims) checks.push(await discoverClaim(claim));
    const partial = hasProviderFailures(checks);
    const successfulProviders = [...new Set(checks.flatMap(check => PROVIDERS.filter(name => check.providers?.[name]?.status === 'success')))];
    candidate.evidenceDiscovery = {
      providers: PROVIDERS,
      discoveredAt: new Date().toISOString(),
      status: partial ? 'discovery_partial' : 'discovery_only',
      notice: 'Estos resultados son pistas bibliográficas de tres índices. No constituyen verificación, corroboración ni refutación de las afirmaciones.',
      checks
    };
    completed++;
    console.log('[CHINT evidence] ' + candidate.title + ': ' + checks.length + ' afirmaciones consultadas; ' +
      (partial ? 'menos de dos proveedores respondieron; se reintentará en el próximo ciclo.' : 'evidencia disponible de al menos dos proveedores; proveedores operativos: ' + successfulProviders.join(', ') + '.'));
  }
  inbox.updatedAt = new Date().toISOString();
  await writeJson('content/inbox.json', inbox);
  console.log(JSON.stringify({ candidatesProcessed: completed }, null, 2));
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT evidence] Error fatal:', error);
  process.exitCode = 1;
});
module.exports = {
  buildEvidenceQuery, normalizeOpenAlex, normalizeCrossref, normalizeEuropePmc,
  deduplicateRecords, buildClaimEvidence, discoverClaim, reconstructAbstract, hasProviderFailures, selectCandidatesForEvidence,
  successfulProviderCount, parseRetryAfter
};
