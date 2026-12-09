const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const Parser = require('rss-parser');

const ROOT = path.resolve(__dirname, '..');
const parser = new Parser({ timeout: 20000 });
const MAX_INBOX_ITEMS = 1200;
const MAX_CANDIDATES_PER_CATEGORY = 300;
const LOOKBACK_DAYS = Math.max(7, Math.min(30, Number(process.env.CHINT_LOOKBACK_DAYS || 30)));
const OPENALEX_FIELDS_PER_RUN = Math.max(4, Math.min(8, Number(process.env.CHINT_OPENALEX_FIELDS_PER_RUN || 8)));
const OPENALEX_RESULTS_PER_FIELD = Math.max(25, Math.min(100, Number(process.env.CHINT_OPENALEX_RESULTS_PER_FIELD || 100)));
const USER_AGENT = 'CHINT-ResearchCollector/0.2 (+https://github.com/lu-developer476/CHINT)';

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function normalizeUrl(value) {
  try {
    const url = new URL(value);
    url.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'].forEach(key => url.searchParams.delete(key));
    url.hostname = url.hostname.toLowerCase();
    return url.toString().replace(/\/$/, '');
  } catch (_) {
    return '';
  }
}

function cleanText(value, maxLength = 2400) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function parseDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function inferCategory(text, fallbackTopics = [], academicContext = '') {
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const value = normalize([text, academicContext].filter(Boolean).join(' '));
  const context = normalize(academicContext);

  // A field or a specialist feed is stronger evidence than incidental terms
  // in an abstract (for example, an ecology paper that mentions an AI model).
  const categorySlugs = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro'];
  const explicitCategory = categorySlugs.find(category => context.includes(normalize(category)));
  if (explicitCategory) return explicitCategory;

  const fieldRules = [
    ['naturaleza', /environmental science|agricultural and biological sciences|earth and planetary sciences|ecology|forestry|fisheries|plant science|animal science|environmental studies|ecologia|ciencias ambientales/],
    ['biotecnologia', /biochemistry|genetics|molecular biology|medicine|health sciences|immunology|microbiology|pharmacology|neuroscience|nursing|dentistry|biomedical|veterinary|biochemistry|genetica|medicina|salud|neurociencia/],
    ['humanidad', /social sciences|arts and humanities|psychology|economics|business|management|law|education|humanities|ciencias sociales|psicologia|economia/],
    ['inteligencia-artificial', /computer science|artificial intelligence|computational linguistics|ciencias de la computacion/],
    ['tecnologia', /engineering and technology|materials science|chemical engineering|engineering|energy|telecommunications|ingenieria|ciencia de materiales/],
    ['futuro', /astronomy|space sciences|planetary science|astrophysics|aerospace|astronomia|ciencia planetaria|astrofisica|aeroespacial/],
    ['ciencia', /physical sciences|mathematics|chemistry|physics|decision sciences|ciencias fisicas|matematicas|quimica|fisica/]
  ];
  for (const [category, pattern] of fieldRules) if (pattern.test(context)) return category;

  const textRules = [
    ['inteligencia-artificial', /\bai\b|artificial intelligence|machine learning|deep learning|neural network|generative ai|large language model|inteligencia artificial|aprendizaje automatico|computer vision|natural language processing/],
    ['naturaleza', /biodivers|ecolog|ecosystem|conservation|wildlife|species diversity|habitat|botan|zoolog|ornitholog|marine biology|oceanograph|forestry|environmental science|climate change|ecologia|ecosistema|conservacion|vida silvestre|biodiversidad|habitat|oceanografia|ciencias ambientales|cambio climatico|agricultur|soil science|plant science|animal science/],
    ['biotecnologia', /biotechnolog|genom|gene editing|crispr|biomechan|prosthe|neuroscien|biomedic|genetic|molecular biology|cell biology|medicine|medical|clinical|health|pharmacolog|biotecnologia|neurociencia|genetica|biologia molecular|biologia celular|medicina|clinica|salud|farmacolog/],
    ['humanidad', /social science|sociolog|anthropolog|psycholog|education|ethic|humanit|history|linguistic|political science|societ|human|etica|educacion|sociedad|antropologia|psicologia|historia|linguistica/],
    ['futuro', /space|astronom|planetary science|astrophysic|aerospace|quantum|espacio|astronomia|ciencia planetaria|astrofisica|aeroespacial|cuantica/],
    ['tecnologia', /software|hardware|semiconductor|robot|chip|cyber|comput|information systems|telecommunication|engineering|technology|tecnologia|telecomunicacion|ingenieria/]
  ];
  for (const [category, pattern] of textRules) if (pattern.test(value)) return category;

  const fallback = (fallbackTopics || []).find(topic => categorySlugs.includes(topic));
  return fallback || 'ciencia';
}

function candidateFromRss(item, source, now = new Date()) {
  const url = normalizeUrl(item.link || item.guid);
  if (!url || !item.title) return null;
  const publishedAt = parseDate(item.isoDate || item.pubDate || item.date);
  if (publishedAt && (new Date(publishedAt).getTime() < now.getTime() - LOOKBACK_DAYS * 86400000 || new Date(publishedAt).getTime() > now.getTime())) return null;
  const title = cleanText(item.title, 300);
  const excerpt = cleanText(item.contentSnippet || item.summary || item.content || item.description, 1200);
  return {
    id: hash(url).slice(0, 20), sourceId: source.id, sourceName: source.name, sourceType: source.type,
    title, url, excerpt, authors: cleanText(item.creator || item.author || '', 300), publishedAt,
    collectedAt: now.toISOString(), category: inferCategory(title + ' ' + excerpt, source.topics, source.primaryCategory || ''),
    suggestedTopics: source.topics || [], status: 'new'
  };
}

function selectFieldBatch(fields, cursor = 0, batchSize = OPENALEX_FIELDS_PER_RUN) {
  if (!Array.isArray(fields) || fields.length === 0) return { selected: [], nextCursor: 0, startIndex: 0 };
  const start = ((Number(cursor) || 0) % fields.length + fields.length) % fields.length;
  const count = Math.min(Math.max(1, batchSize), fields.length);
  const selected = Array.from({ length: count }, (_, index) => fields[(start + index) % fields.length]);
  return { selected, nextCursor: (start + count) % fields.length, startIndex: start };
}

function selectFieldsWithRetries(fields, cursor = 0, batchSize = OPENALEX_FIELDS_PER_RUN, pendingRetryIds = []) {
  if (!Array.isArray(fields) || fields.length === 0) return { selected: [], nextCursor: 0, retriedFieldIds: [] };
  const rotation = selectFieldBatch(fields, cursor, batchSize);
  const byId = new Map(fields.map(field => [field.id, field]));
  const retries = [...new Set(pendingRetryIds)].map(id => byId.get(id)).filter(Boolean);
  const selected = retries.slice(0, batchSize);
  const selectedIds = new Set(selected.map(field => field.id));
  let sequentialConsumed = 0;
  const targetCount = Math.min(Math.max(1, batchSize), fields.length);
  while (selected.length < targetCount && sequentialConsumed < fields.length) {
    const field = fields[(rotation.startIndex + sequentialConsumed) % fields.length];
    sequentialConsumed++;
    if (!selectedIds.has(field.id)) {
      selected.push(field);
      selectedIds.add(field.id);
    }
  }
  return {
    selected,
    nextCursor: (rotation.startIndex + sequentialConsumed) % fields.length,
    retriedFieldIds: retries.map(field => field.id)
  };
}

function pruneFutureCandidates(candidates, processed, now = new Date()) {
  const removedIds = [];
  const retained = (candidates || []).filter(candidate => {
    if (!candidate?.publishedAt) return true;
    const publishedAt = new Date(candidate.publishedAt);
    if (!Number.isNaN(publishedAt.getTime()) && publishedAt.getTime() <= now.getTime()) return true;
    if (candidate?.id) {
      removedIds.push(candidate.id);
      delete processed[candidate.id];
    }
    return false;
  });
  return { retained, removedIds };
}

function pruneUnretainedProcessed(processed, newlyProcessedIds, retainedIds) {
  for (const id of newlyProcessedIds) {
    if (!retainedIds.has(id)) delete processed[id];
  }
  return processed;
}

function selectDiverseCandidates(candidates = [], limit = MAX_INBOX_ITEMS, perCategoryLimit = MAX_CANDIDATES_PER_CATEGORY) {
  const groups = new Map();
  for (const candidate of candidates || []) {
    const category = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro'].includes(candidate?.category)
      ? candidate.category
      : 'ciencia';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(candidate);
  }
  const compare = (a, b) =>
    (Number(b?.priorityScore) || 0) - (Number(a?.priorityScore) || 0) ||
    new Date(b?.publishedAt || b?.collectedAt || 0) - new Date(a?.publishedAt || a?.collectedAt || 0);
  for (const group of groups.values()) group.sort(compare);
  const categories = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro'];
  const selected = [];
  const cap = Math.max(1, perCategoryLimit);
  const max = Math.max(0, limit);
  for (let round = 0; selected.length < max && round < cap; round++) {
    let added = false;
    for (const category of categories) {
      const candidate = groups.get(category)?.[round];
      if (!candidate) continue;
      selected.push(candidate);
      added = true;
      if (selected.length >= max) break;
    }
    if (!added) break;
  }
  return selected;
}

function releaseRecentOverflow(processed, retainedIds, now = new Date(), maxAgeDays = LOOKBACK_DAYS) {
  const cutoff = now.getTime() - maxAgeDays * 86400000;
  for (const [id, record] of Object.entries(processed || {})) {
    if (retainedIds.has(id)) continue;
    const firstSeen = record?.firstSeenAt ? new Date(record.firstSeenAt).getTime() : NaN;
    // Recent overflow can be re-collected from rolling RSS feeds on the next run.
    // Older IDs stay processed to avoid repeatedly fetching expired feed entries.
    if (Number.isFinite(firstSeen) && firstSeen >= cutoff) delete processed[id];
  }
  return processed;
}

function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const position of positions || []) words[position] = word;
  }
  return words.filter(Boolean).join(' ');
}

function candidateFromOpenAlex(item, field, now = new Date()) {
  const title = cleanText(item.title, 400);
  const doi = item.doi || item.ids?.doi || null;
  const landing = item.best_oa_location?.landing_page_url || item.primary_location?.landing_page_url ||
    item.best_oa_location?.pdf_url || item.primary_location?.pdf_url || doi || item.id;
  const url = normalizeUrl(landing);
  if (!title || !url) return null;
  const publishedAt = parseDate(item.publication_date);
  if (publishedAt && (new Date(publishedAt).getTime() < now.getTime() - LOOKBACK_DAYS * 86400000 || new Date(publishedAt).getTime() > now.getTime())) return null;
  const authors = (item.authorships || []).slice(0, 30).map(a => a.author?.display_name).filter(Boolean).join(', ');
  const abstract = cleanText(reconstructAbstract(item.abstract_inverted_index), 2400);
  const topics = (item.topics || []).slice(0, 8).map(t => t.display_name).filter(Boolean);
  const primary = item.primary_topic || {};
  const topicField = primary.field?.display_name || field.display_name;
  const suggestedTopics = [...new Set([topicField, ...topics])];
  const academicContext = [primary.field?.display_name, primary.subfield?.display_name, primary.domain?.display_name, field.display_name].filter(Boolean).join(' ');
  const category = inferCategory(title + ' ' + abstract + ' ' + suggestedTopics.join(' '), [], academicContext);
  const institutions = [...new Set((item.authorships || []).flatMap(a => (a.institutions || []).map(i => i.display_name).filter(Boolean)))].slice(0, 20);
  const source = item.primary_location?.source || item.best_oa_location?.source || {};
  return {
    id: hash(item.id || doi || url).slice(0, 20),
    sourceId: 'openalex-field-' + field.id,
    sourceName: 'OpenAlex — ' + field.display_name,
    sourceType: 'academic',
    title, url, excerpt: abstract, authors, publishedAt, collectedAt: now.toISOString(),
    category, suggestedTopics, status: 'new',
    metadata: {
      openAlexId: item.id || null, doi, type: item.type || null, citedByCount: item.cited_by_count || 0,
      referencedWorks: (item.referenced_works || []).slice(0, 30),
      referencedWorksCount: (item.referenced_works || []).length,
      isOpenAccess: Boolean(item.open_access?.is_oa),
      openAccessUrl: item.best_oa_location?.landing_page_url || item.best_oa_location?.pdf_url || null,
      hasFulltext: Boolean(item.has_fulltext), primarySource: source.display_name || null,
      journalIssn: source.issn_l || null, institutions,
      primaryTopic: primary.display_name || null, field: topicField,
      subfield: primary.subfield?.display_name || null, domain: primary.domain?.display_name || null,
      topics
    }
  };
}

function includePriorityEditorialFields(fields, selected) {
  const patterns = [
    /environmental science/i,
    /agricultural and biological sciences/i,
    /biochemistry, genetics and molecular biology/i,
    /social sciences/i,
    /arts and humanities/i,
    /physical sciences/i
  ];
  const result = [...(selected || [])];
  const selectedIds = new Set(result.map(field => field.id));
  for (const pattern of patterns) {
    const priority = (fields || []).find(field => pattern.test(String(field.display_name || '')));
    if (priority && !selectedIds.has(priority.id)) {
      result.push(priority);
      selectedIds.add(priority.id);
    }
  }
  return result;
}

// Backwards-compatible name retained for existing tests and callers.
const includePriorityNatureField = includePriorityEditorialFields;

async function fetchWithRetry(url, options = {}, { attempts = 3, timeoutMs = 30000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) return response;
      const retryable = [429, 500, 502, 503, 504].includes(response.status);
      const error = new Error('HTTP ' + response.status + ' al consultar ' + new URL(url).hostname);
      if (!retryable || attempt === attempts - 1) throw error;
      const retryAfter = response.headers.get('retry-after');
      const retryAfterSeconds = Number(retryAfter);
      const retryAfterDate = retryAfter && Number.isNaN(retryAfterSeconds) ? Date.parse(retryAfter) : NaN;
      const delay = Number.isFinite(retryAfterSeconds)
        ? Math.min(10000, Math.max(1000, retryAfterSeconds * 1000))
        : Number.isFinite(retryAfterDate)
          ? Math.min(10000, Math.max(1000, retryAfterDate - Date.now()))
          : Math.min(8000, 1000 * (2 ** attempt));
      await new Promise(resolve => setTimeout(resolve, delay));
      lastError = error;
    } catch (error) {
      lastError = error;
      const retryableNetworkError = error.name === 'TimeoutError' || error.name === 'AbortError' || error instanceof TypeError;
      if (!retryableNetworkError || attempt === attempts - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, Math.min(8000, 1000 * (2 ** attempt))));
    }
  }
  throw lastError || new Error('Falló la solicitud después de varios intentos.');
}

async function fetchJson(url) {
  const response = await fetchWithRetry(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' }
  });
  return response.json();
}

function scoreCandidate(candidate, now = new Date()) {
  const sourceWeights = { official: 24, scientific: 23, academic: 22, technology: 19, media: 12 };
  const published = candidate.publishedAt ? new Date(candidate.publishedAt).getTime() : now.getTime();
  const ageHours = Math.max(0, (now.getTime() - published) / 3600000);
  const recency = Math.max(0, 25 * (1 - ageHours / (LOOKBACK_DAYS * 24)));
  const evidenceContext = Math.min(20, Math.ceil((candidate.excerpt || '').length / 60));
  const topicFit = (candidate.suggestedTopics || []).length ? 10 : 0;
  const scholarlySignal = candidate.metadata ? Math.min(10, Math.ceil((candidate.metadata.citedByCount || 0) / 10)) : 0;
  return Math.round((sourceWeights[candidate.sourceType] || 10) + recency + evidenceContext + topicFit + scholarlySignal);
}

async function collectSource(source, now = new Date()) {
  if (source.kind !== 'rss') throw new Error('Tipo de fuente no soportado: ' + source.kind);
  const response = await fetchWithRetry(source.url, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }
  }, { timeoutMs: 25000 });
  const feed = await parser.parseString(await response.text());
  return (feed.items || []).map(item => candidateFromRss(item, source, now)).filter(Boolean);
}

async function collectOpenAlex(now = new Date()) {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
  const fieldsData = await fetchJson('https://api.openalex.org/fields?per-page=50&select=id,display_name,works_count');
  const fields = (fieldsData.results || []).filter(field => field.id && field.display_name);
  if (!fields.length) throw new Error('OpenAlex no devolvió campos de estudio.');

  const state = await readJson('content/collector-state.json', { schemaVersion: 1, processed: {}, lastRunAt: null });
  const rotation = selectFieldsWithRetries(
    fields,
    state.openAlex?.nextFieldIndex || 0,
    OPENALEX_FIELDS_PER_RUN,
    state.openAlex?.pendingRetryFieldIds || []
  );
  const selected = includePriorityEditorialFields(fields, rotation.selected);
  const results = [];
  const failures = [];
  let fieldsSucceeded = 0;
  for (const field of selected) {
    try {
      const params = new URLSearchParams({
        filter: 'from_publication_date:' + since + ',topics.field.id:' + field.id,
        sort: 'publication_date:desc',
        corpus: 'all',
        'per-page': String(OPENALEX_RESULTS_PER_FIELD),
        select: 'id,doi,ids,title,publication_date,type,authorships,abstract_inverted_index,cited_by_count,referenced_works,open_access,best_oa_location,primary_location,has_fulltext,primary_topic,topics'
      });
      const data = await fetchJson('https://api.openalex.org/works?' + params);
      results.push(...(data.results || []).map(item => candidateFromOpenAlex(item, field, now)).filter(Boolean));
      fieldsSucceeded++;
      console.log('[CHINT OpenAlex] ' + field.display_name + ': ' + (data.results || []).length + ' resultados');
    } catch (error) {
      failures.push({ fieldId: field.id, field: field.display_name, message: error.message });
      console.error('[CHINT OpenAlex] Falló ' + field.display_name + ': ' + error.message);
    }
  }
  return {
    candidates: results,
    fieldsChecked: selected.map(field => field.display_name),
    fieldsSucceeded,
    failures,
    totalFields: fields.length,
    nextFieldIndex: rotation.nextCursor,
    pendingRetryFieldIds: failures.map(item => item.fieldId)
  };
}

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function writeJson(file, value) {
  const target = path.join(ROOT, file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

async function main() {
  const now = new Date();
  const config = await readJson('content/sources.json', { sources: [] });
  const inbox = await readJson('content/inbox.json', { schemaVersion: 1, candidates: [] });
  const state = await readJson('content/collector-state.json', { schemaVersion: 1, processed: {}, lastRunAt: null });
  state.processed ||= {};
  const cleanedInbox = pruneFutureCandidates(inbox.candidates || [], state.processed, now);
  inbox.candidates = cleanedInbox.retained;
  if (cleanedInbox.removedIds.length) {
    console.log('[CHINT collector] Se descartaron ' + cleanedInbox.removedIds.length + ' candidatos con fecha futura o inválida ya guardados en la bandeja.');
  }
  const sourceById = new Map((config.sources || []).map(source => [source.id, source]));
  // Reclassify persisted candidates with the corrected field-first taxonomy.
  // This repairs the existing inbox without deleting candidates or changing approvals.
  for (const candidate of inbox.candidates) {
    const source = sourceById.get(candidate.sourceId);
    const academicContext = candidate.metadata
      ? [candidate.metadata.domain, candidate.metadata.field, candidate.metadata.subfield].filter(Boolean).join(' ')
      : (source?.primaryCategory || '');
    candidate.category = inferCategory(
      [candidate.title, candidate.excerpt, ...(candidate.metadata?.topics || [])].filter(Boolean).join(' '),
      source?.topics || candidate.suggestedTopics || [],
      academicContext
    );
  }
  const existing = new Map(inbox.candidates.map(item => [item.id, item]));
  const failures = [];
  let collectedCount = 0;
  let successfulRssSources = 0;
  const newlyProcessedIds = [];

  for (const source of (config.sources || []).filter(item => item.enabled)) {
    try {
      const candidates = await collectSource(source, now);
      successfulRssSources++;
      for (const candidate of candidates) {
        if (!candidate || existing.has(candidate.id) || state.processed[candidate.id]) continue;
        candidate.priorityScore = scoreCandidate(candidate, now);
        existing.set(candidate.id, candidate);
        state.processed[candidate.id] = { sourceId: candidate.sourceId, firstSeenAt: now.toISOString() };
        newlyProcessedIds.push(candidate.id);
        collectedCount++;
      }
      console.log('[CHINT collector] ' + source.id + ': ' + candidates.length + ' resultados');
    } catch (error) {
      failures.push({ sourceId: source.id, message: error.message });
      console.error('[CHINT collector] Falló ' + source.id + ': ' + error.message);
    }
  }

  let openAlexSummary = null;
  try {
    openAlexSummary = await collectOpenAlex(now);
    for (const candidate of openAlexSummary.candidates) {
      if (existing.has(candidate.id) || state.processed[candidate.id]) continue;
      candidate.priorityScore = scoreCandidate(candidate, now);
      existing.set(candidate.id, candidate);
      state.processed[candidate.id] = { sourceId: candidate.sourceId, firstSeenAt: now.toISOString() };
      newlyProcessedIds.push(candidate.id);
      collectedCount++;
    }
    failures.push(...openAlexSummary.failures.map(item => ({ sourceId: 'openalex:' + item.field, message: item.message })));
  } catch (error) {
    failures.push({ sourceId: 'openalex', message: error.message });
    console.error('[CHINT OpenAlex] Error: ' + error.message);
  }

  const candidates = selectDiverseCandidates([...existing.values()], MAX_INBOX_ITEMS, MAX_CANDIDATES_PER_CATEGORY);
  const retainedIds = new Set(candidates.map(candidate => candidate.id));
  pruneUnretainedProcessed(state.processed, newlyProcessedIds, retainedIds);
  releaseRecentOverflow(state.processed, retainedIds, now, LOOKBACK_DAYS);
  state.lastRunAt = now.toISOString();
  state.openAlex = {
    fieldsChecked: openAlexSummary?.fieldsChecked || [],
    totalFields: openAlexSummary?.totalFields || 0,
    fieldsSucceeded: openAlexSummary?.fieldsSucceeded || 0,
    fieldsFailed: openAlexSummary?.failures?.map(item => item.field) || [],
    pendingRetryFieldIds: openAlexSummary?.pendingRetryFieldIds ?? state.openAlex?.pendingRetryFieldIds ?? [],
    nextFieldIndex: openAlexSummary?.nextFieldIndex ?? state.openAlex?.nextFieldIndex ?? 0
  };
  inbox.updatedAt = now.toISOString();
  inbox.candidates = candidates;
  await writeJson('content/inbox.json', inbox);
  await writeJson('content/collector-state.json', state);
  console.log(JSON.stringify({
    runAt: now.toISOString(), enabledRssSources: config.sources.filter(item => item.enabled).length,
    openAlexFieldsChecked: openAlexSummary?.fieldsChecked || [], openAlexTotalFields: openAlexSummary?.totalFields || 0,
    newCandidates: collectedCount, inboxSize: candidates.length, failedSources: failures
  }, null, 2));
  if (successfulRssSources === 0 && (openAlexSummary?.fieldsSucceeded || 0) === 0) {
    throw new Error('Todas las fuentes RSS y todas las consultas de OpenAlex fallaron; ejecución no válida.');
  }
}

if (require.main === module) main().catch(error => {
  console.error('[CHINT collector] Error fatal:', error);
  process.exitCode = 1;
});

module.exports = {
  normalizeUrl, cleanText, inferCategory, candidateFromRss, candidateFromOpenAlex, includePriorityNatureField, includePriorityEditorialFields,
  reconstructAbstract, scoreCandidate, selectFieldBatch, selectFieldsWithRetries, pruneUnretainedProcessed, pruneFutureCandidates, selectDiverseCandidates, releaseRecentOverflow, collectOpenAlex
};
