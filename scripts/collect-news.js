const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const Parser = require('rss-parser');

const ROOT = path.resolve(__dirname, '..');
const parser = new Parser({ timeout: 20000 });
const MAX_INBOX_ITEMS = 500;
const LOOKBACK_DAYS = 7;
const USER_AGENT = 'CHINT-ResearchCollector/0.1 (+https://github.com/lu-developer476/CHINT)';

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

function inferCategory(text, fallbackTopics = []) {
  const value = String(text || '').toLowerCase();
  const rules = [
    ['inteligencia-artificial', /\bai\b|artificial intelligence|machine learning|deep learning|neural network|generative ai|large language model|inteligencia artificial|aprendizaje autom[aá]tico/],
    ['biotecnologia', /biotechnolog|genom|gene editing|gene-editing|crispr|biomechan|prosthe|neuroscien|biolog|biomedical|biotecnolog[ií]a|neurociencia/],
    ['futuro', /space|astronom|planet|mars|moon|climate|quantum|espacio|astronom[ií]a|cu[aá]ntic/],
    ['tecnologia', /software|hardware|semiconductor|robot|chip|cyber|comput|technology|tecnolog[ií]a/],
    ['humanidad', /societ|human|ethic|education|psycholog|sociedad|humanidad|[eé]tica|educaci[oó]n/]
  ];
  for (const [category, pattern] of rules) if (pattern.test(value)) return category;
  return fallbackTopics[0] || 'ciencia';
}

function candidateFromRss(item, source, now = new Date()) {
  const url = normalizeUrl(item.link || item.guid);
  if (!url || !item.title) return null;
  const publishedAt = parseDate(item.isoDate || item.pubDate || item.date);
  if (publishedAt && new Date(publishedAt).getTime() < now.getTime() - LOOKBACK_DAYS * 86400000) return null;
  const title = cleanText(item.title, 300);
  const excerpt = cleanText(item.contentSnippet || item.summary || item.content || item.description, 1200);
  const category = inferCategory(title + ' ' + excerpt, source.topics);
  return {
    id: hash(url).slice(0, 20),
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
    title,
    url,
    excerpt,
    authors: cleanText(item.creator || item.author || '', 300),
    publishedAt,
    collectedAt: now.toISOString(),
    category,
    suggestedTopics: source.topics || [],
    status: 'new'
  };
}

function candidateFromCrossref(item, source, now = new Date()) {
  const title = cleanText((item.title || [])[0], 300);
  const url = normalizeUrl(item.URL || (item.DOI ? 'https://doi.org/' + item.DOI : ''));
  if (!title || !url) return null;
  const dateParts = item.published?.['date-parts']?.[0] || item.created?.['date-parts']?.[0];
  const publishedAt = dateParts ? parseDate(new Date(Date.UTC(dateParts[0], (dateParts[1] || 1) - 1, dateParts[2] || 1))) : null;
  if (publishedAt && new Date(publishedAt).getTime() < now.getTime() - LOOKBACK_DAYS * 86400000) return null;
  const authors = (item.author || []).slice(0, 8).map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', ');
  return {
    id: hash(url).slice(0, 20),
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
    title,
    url,
    excerpt: cleanText(item.abstract || '', 1200),
    authors,
    publishedAt,
    collectedAt: now.toISOString(),
    category: inferCategory(title + ' ' + (item.abstract || ''), source.topics),
    suggestedTopics: source.topics || [],
    status: 'new'
  };
}

function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    for (const position of positions || []) words[position] = word;
  }
  return words.filter(Boolean).join(' ');
}

function candidateFromOpenAlex(item, source, now = new Date()) {
  const title = cleanText(item.title, 300);
  const url = normalizeUrl(item.primary_location?.landing_page_url || item.doi || item.id);
  if (!title || !url) return null;
  const publishedAt = parseDate(item.publication_date);
  if (publishedAt && new Date(publishedAt).getTime() < now.getTime() - LOOKBACK_DAYS * 86400000) return null;
  const authors = (item.authorships || []).slice(0, 8).map(a => a.author?.display_name).filter(Boolean).join(', ');
  const abstract = cleanText(reconstructAbstract(item.abstract_inverted_index), 1200);
  return {
    id: hash(url).slice(0, 20),
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.type,
    title,
    url,
    excerpt: abstract,
    authors,
    publishedAt,
    collectedAt: now.toISOString(),
    category: inferCategory(title, source.topics),
    suggestedTopics: source.topics || [],
    status: 'new',
    metadata: {
      citedByCount: item.cited_by_count || 0,
      openAlexId: item.id || null,
      isOpenAccess: Boolean(item.open_access?.is_oa)
    }
  };
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' al consultar ' + new URL(url).hostname);
  return response.json();
}

function scoreCandidate(candidate, now = new Date()) {
  const sourceWeights = { official: 24, scientific: 23, academic: 22, technology: 19, media: 12 };
  const published = candidate.publishedAt ? new Date(candidate.publishedAt).getTime() : now.getTime();
  const ageHours = Math.max(0, (now.getTime() - published) / 3600000);
  const recency = Math.max(0, 25 * (1 - ageHours / (LOOKBACK_DAYS * 24)));
  const evidenceContext = Math.min(20, Math.ceil((candidate.excerpt || '').length / 60));
  const topicFit = (candidate.suggestedTopics || []).includes(candidate.category) ? 10 : 0;
  const scholarlySignal = candidate.metadata
    ? Math.min(10, Math.ceil((candidate.metadata.citedByCount || 0) / 10))
    : 0;
  return Math.round((sourceWeights[candidate.sourceType] || 10) + recency + evidenceContext + topicFit + scholarlySignal);
}

async function collectSource(source, now = new Date()) {
  if (source.kind === 'rss') {
    const response = await fetch(source.url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status + ' al consultar ' + source.name);
    const feed = await parser.parseString(await response.text());
    return (feed.items || []).map(item => candidateFromRss(item, source, now)).filter(Boolean);
  }

  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400000).toISOString().slice(0, 10);
  if (source.kind === 'crossref') {
    const params = new URLSearchParams({
      query: source.query,
      filter: 'from-pub-date:' + since,
      rows: '25',
      sort: 'published',
      order: 'desc'
    });
    const data = await fetchJson('https://api.crossref.org/works?' + params);
    return (data.message?.items || []).map(item => candidateFromCrossref(item, source, now)).filter(Boolean);
  }

  if (source.kind === 'openalex') {
    const params = new URLSearchParams({
      search: source.query,
      filter: 'from_publication_date:' + since,
      sort: 'publication_date:desc',
      'per-page': '25'
    });
    const data = await fetchJson('https://api.openalex.org/works?' + params);
    return (data.results || []).map(item => candidateFromOpenAlex(item, source, now)).filter(Boolean);
  }

  throw new Error('Tipo de fuente no soportado: ' + source.kind);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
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

  const existing = new Map((inbox.candidates || []).map(item => [item.id, item]));
  const failures = [];
  let collectedCount = 0;

  for (const source of (config.sources || []).filter(item => item.enabled)) {
    try {
      const candidates = await collectSource(source, now);
      for (const candidate of candidates) {
        if (!candidate || existing.has(candidate.id) || state.processed[candidate.id]) continue;
        candidate.priorityScore = scoreCandidate(candidate, now);
        existing.set(candidate.id, candidate);
        state.processed[candidate.id] = {
          sourceId: candidate.sourceId,
          firstSeenAt: now.toISOString()
        };
        collectedCount++;
      }
      console.log('[CHINT collector] ' + source.id + ': ' + candidates.length + ' resultados');
    } catch (error) {
      failures.push({ sourceId: source.id, message: error.message });
      console.error('[CHINT collector] Falló ' + source.id + ': ' + error.message);
    }
  }

  const candidates = [...existing.values()]
    .sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0) || new Date(b.publishedAt || b.collectedAt) - new Date(a.publishedAt || a.collectedAt))
    .slice(0, MAX_INBOX_ITEMS);

  state.lastRunAt = now.toISOString();
  inbox.updatedAt = now.toISOString();
  inbox.candidates = candidates;

  await writeJson('content/inbox.json', inbox);
  await writeJson('content/collector-state.json', state);

  console.log(JSON.stringify({
    runAt: now.toISOString(),
    enabledSources: config.sources.filter(item => item.enabled).length,
    newCandidates: collectedCount,
    inboxSize: candidates.length,
    failedSources: failures
  }, null, 2));

  if (failures.length === config.sources.filter(item => item.enabled).length) {
    throw new Error('Todas las fuentes habilitadas fallaron; no se considera una ejecución exitosa.');
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('[CHINT collector] Error fatal:', error);
    process.exitCode = 1;
  });
}

module.exports = {
  normalizeUrl,
  cleanText,
  inferCategory,
  candidateFromRss,
  candidateFromCrossref,
  candidateFromOpenAlex,
  reconstructAbstract,
  scoreCandidate
};
