const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUrl, cleanText, inferCategory, candidateFromRss, candidateFromOpenAlex, reconstructAbstract, scoreCandidate, selectFieldBatch, selectFieldsWithRetries, pruneUnretainedProcessed, pruneFutureCandidates, includePriorityEditorialFields, selectDiverseCandidates, releaseRecentOverflow } = require('../scripts/collect-news');

test('normalizes tracking parameters and URL fragments', () => {
  assert.equal(normalizeUrl('https://Example.org/article?utm_source=newsletter&id=42#section'), 'https://example.org/article?id=42');
});
test('cleans HTML and limits source snippets', () => {
  assert.equal(cleanText('<p>Research &amp; discovery</p>'), 'Research & discovery');
  assert.equal(cleanText('x'.repeat(20), 10).length, 10);
});
test('assigns categories from multiple subject areas', () => {
  assert.equal(inferCategory('A new machine learning model'), 'inteligencia-artificial');
  assert.equal(inferCategory('New gene editing technique'), 'biotecnologia');
  assert.equal(inferCategory('Clinical medicine outcomes'), 'biotecnologia');
  assert.equal(inferCategory('Sociology and ethics in education'), 'humanidad');
  assert.equal(inferCategory('Mathematical proof of a new theorem'), 'ciencia');
  assert.equal(inferCategory('Biodiversity loss and ecosystem conservation'), 'naturaleza');
  assert.equal(inferCategory('Ecological modelling in environmental science', [], 'Environmental Sciences'), 'naturaleza');
  assert.equal(inferCategory('Neural interfaces in rehabilitation', [], 'Medical and Health Sciences'), 'biotecnologia');
  assert.equal(inferCategory('AI-assisted biodiversity monitoring', [], 'Environmental Science'), 'naturaleza');
  assert.equal(inferCategory('Machine learning for cancer diagnosis', [], 'Medicine'), 'biotecnologia');
  assert.equal(inferCategory('AI methods for social policy', [], 'Social Sciences'), 'humanidad');
  assert.equal(inferCategory('AI for protein structure prediction', [], 'Biochemistry, Genetics and Molecular Biology'), 'biotecnologia');
  assert.equal(inferCategory('Neural network optimization', [], 'Engineering and Technology'), 'tecnologia');
});
test('converts a recent RSS item into a normalized candidate', () => {
  const candidate = candidateFromRss({title:'New AI research',link:'https://example.org/story?utm_source=rss',pubDate:'Fri, 04 Dec 2026 10:00:00 GMT',contentSnippet:'A research summary.'},{id:'test',name:'Test feed',type:'scientific',topics:['ciencia']},new Date('2026-12-04T12:00:00Z'));
  assert.equal(candidate.title,'New AI research');
  assert.equal(candidate.category,'inteligencia-artificial');
  assert.equal(candidate.status,'new');
});
test('ignores RSS items without a valid publication URL', () => {
  assert.equal(candidateFromRss({title:'No link'},{id:'test',name:'Test',type:'media'}),null);
});
test('reconstructs abstracts from OpenAlex inverted indexes', () => {
  assert.equal(reconstructAbstract({science:[1],New:[0],advances:[2]}),'New science advances');
});
test('normalizes OpenAlex works with bibliographic and multidisciplinary metadata', () => {
  const candidate = candidateFromOpenAlex({
    id:'https://openalex.org/W123',doi:'https://doi.org/10.1234/test',title:'Neural interfaces in rehabilitation',
    publication_date:'2026-12-04',type:'article',
    authorships:[{author:{display_name:'Ada Lovelace'},institutions:[{display_name:'Example University'}]}],
    abstract_inverted_index:{Neural:[0],interfaces:[1],advance:[2]},cited_by_count:12,
    referenced_works:['https://openalex.org/W1','https://openalex.org/W2'],
    open_access:{is_oa:true},best_oa_location:{landing_page_url:'https://example.org/open',source:{display_name:'Example Journal',issn_l:'1234-5678'}},
    has_fulltext:true,primary_topic:{display_name:'Neural engineering',field:{display_name:'Engineering'},subfield:{display_name:'Biomedical engineering'},domain:{display_name:'Physical Sciences'}},
    topics:[{display_name:'Neural interfaces'}]
  },{id:'F1',display_name:'Engineering'},new Date('2026-12-04T12:00:00Z'));
  assert.equal(candidate.metadata.doi,'https://doi.org/10.1234/test');
  assert.equal(candidate.metadata.field,'Engineering');
  assert.equal(candidate.metadata.institutions[0],'Example University');
  assert.equal(candidate.metadata.referencedWorksCount,2);
  assert.equal(candidate.metadata.isOpenAccess,true);
});
test('scores candidates for triage without treating score as verification', () => {
  const candidate={sourceType:'academic',publishedAt:'2026-12-04T11:00:00.000Z',excerpt:'A detailed research abstract '.repeat(8),category:'ciencia',suggestedTopics:['Engineering']};
  assert.ok(scoreCandidate(candidate,new Date('2026-12-04T12:00:00.000Z'))>50);
});

test('rotates through every OpenAlex field without skipping disciplines', () => {
  const fields = Array.from({ length: 26 }, (_, index) => ({ id: index, display_name: 'Field ' + index }));
  let cursor = 0;
  const visited = [];
  for (let run = 0; run < 7; run++) {
    const batch = require('../scripts/collect-news').selectFieldBatch(fields, cursor, 4);
    visited.push(...batch.selected.map(field => field.id));
    cursor = batch.nextCursor;
  }
  assert.deepEqual(visited.slice(0, 26), Array.from({ length: 26 }, (_, index) => index));
  assert.equal(new Set(visited.slice(0, 26)).size, 26);
});
test('wraps OpenAlex field rotation at the end of the field catalogue', () => {
  const fields = Array.from({ length: 6 }, (_, index) => ({ id: index }));
  const batch = require('../scripts/collect-news').selectFieldBatch(fields, 4, 4);
  assert.deepEqual(batch.selected.map(field => field.id), [4, 5, 0, 1]);
  assert.equal(batch.nextCursor, 2);
});


test('retries failed OpenAlex fields while continuing the full field rotation', () => {
  const fields = Array.from({ length: 26 }, (_, index) => ({ id: 'F' + index }));
  const first = selectFieldsWithRetries(fields, 8, 4, []);
  assert.deepEqual(first.selected.map(field => field.id), ['F8', 'F9', 'F10', 'F11']);
  assert.equal(first.nextCursor, 12);

  const second = selectFieldsWithRetries(fields, first.nextCursor, 4, ['F10']);
  assert.deepEqual(second.selected.map(field => field.id), ['F10', 'F12', 'F13', 'F14']);
  assert.equal(second.nextCursor, 15);

  const third = selectFieldsWithRetries(fields, second.nextCursor, 4, ['F10']);
  assert.deepEqual(third.selected.map(field => field.id), ['F10', 'F15', 'F16', 'F17']);
  assert.equal(third.nextCursor, 18);
});

test('retries multiple failed OpenAlex fields before filling remaining slots sequentially', () => {
  const fields = Array.from({ length: 6 }, (_, index) => ({ id: 'F' + index }));
  const batch = selectFieldsWithRetries(fields, 4, 4, ['F5', 'F1', 'F5', 'unknown']);
  assert.deepEqual(batch.selected.map(field => field.id), ['F5', 'F1', 'F4', 'F0']);
  assert.equal(batch.nextCursor, 1);
});

test('does not permanently mark newly collected items that overflow the inbox limit', () => {
  const processed = { keep: { sourceId: 'rss' }, overflow: { sourceId: 'openalex' }, historical: { sourceId: 'rss' } };
  const newlyProcessedIds = ['keep', 'overflow'];
  const retainedIds = new Set(['keep']);
  pruneUnretainedProcessed(processed, newlyProcessedIds, retainedIds);
  assert.deepEqual(Object.keys(processed).sort(), ['historical', 'keep']);
});


test('purges persisted future-dated candidates and releases their processed state', () => {
  const processed = {
    future: { sourceId: 'openalex' },
    recent: { sourceId: 'rss' }
  };
  const now = new Date('2026-12-05T12:00:00.000Z');
  const result = pruneFutureCandidates([
    { id: 'future', publishedAt: '2027-01-01T00:00:00.000Z' },
    { id: 'recent', publishedAt: '2026-12-04T00:00:00.000Z' },
    { id: 'undated', publishedAt: null }
  ], processed, now);
  assert.deepEqual(result.removedIds, ['future']);
  assert.deepEqual(result.retained.map(item => item.id), ['recent', 'undated']);
  assert.deepEqual(Object.keys(processed), ['recent']);
});


const { hasProviderFailures, successfulProviderCount, parseRetryAfter } = require('../scripts/verify-claims');
test('accepts evidence discovery when two independent providers succeed', () => {
  const checks = [{ providers: {
    OpenAlex: { status: 'error', message: 'HTTP 429' },
    Crossref: { status: 'success', resultCount: 3 },
    'Europe PMC': { status: 'success', resultCount: 2 }
  } }];
  assert.equal(successfulProviderCount(checks[0].providers), 2);
  assert.equal(hasProviderFailures(checks), false);
});
test('keeps discovery retryable when fewer than two providers succeed', () => {
  const checks = [{ providers: {
    OpenAlex: { status: 'error', message: 'HTTP 429' },
    Crossref: { status: 'success', resultCount: 1 },
    'Europe PMC': { status: 'error', message: 'HTTP 503' }
  } }];
  assert.equal(hasProviderFailures(checks), true);
});
test('parses Retry-After as seconds and as an HTTP date', () => {
  assert.equal(parseRetryAfter('3', 1000), 3000);
  assert.equal(parseRetryAfter('Thu, 01 Jan 1970 00:00:05 GMT', 1000), 4000);
  assert.equal(parseRetryAfter(null, 1000), null);
});


test('includes Environmental Science in every OpenAlex batch without duplicating it', () => {
  const { includePriorityNatureField } = require('../scripts/collect-news');
  const fields = [
    { id: 'F1', display_name: 'Chemistry' },
    { id: 'F2', display_name: 'Environmental Science' },
    { id: 'F3', display_name: 'Mathematics' }
  ];
  const selected = includePriorityNatureField(fields, [fields[0], fields[2]]);
  assert.deepEqual(selected.map(field => field.id), ['F1', 'F3', 'F2']);
  assert.deepEqual(includePriorityNatureField(fields, selected).map(field => field.id), ['F1', 'F3', 'F2']);
});

test('uses Agricultural and Biological Sciences when Environmental Science is absent', () => {
  const { includePriorityNatureField } = require('../scripts/collect-news');
  const fields = [
    { id: 'F1', display_name: 'Chemistry' },
    { id: 'F2', display_name: 'Agricultural and Biological Sciences' }
  ];
  assert.deepEqual(includePriorityNatureField(fields, [fields[0]]).map(field => field.id), ['F1', 'F2']);
});


test('prioritizes multiple underrepresented OpenAlex fields without duplicates', () => {
  const fields = [
    { id: 'F1', display_name: 'Environmental Science' },
    { id: 'F2', display_name: 'Agricultural and Biological Sciences' },
    { id: 'F3', display_name: 'Social Sciences' },
    { id: 'F4', display_name: 'Physical Sciences' },
    { id: 'F5', display_name: 'Computer Science' }
  ];
  const selected = includePriorityEditorialFields(fields, [fields[4]]);
  assert.deepEqual(selected.map(field => field.id), ['F5', 'F1', 'F2', 'F3', 'F4']);
  assert.deepEqual(includePriorityEditorialFields(fields, selected).map(field => field.id), selected.map(field => field.id));
});


test('accepts RSS research within the configured 30-day discovery window', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');
  const source = { id: 'test', name: 'Test feed', type: 'scientific', topics: ['ciencia'] };
  const recent = candidateFromRss({ title: 'Research from three weeks ago', link: 'https://example.org/recent', pubDate: 'Tue, 09 Dec 2026 12:00:00 GMT' }, source, now);
  const stale = candidateFromRss({ title: 'Research from two months ago', link: 'https://example.org/stale', pubDate: 'Thu, 01 Oct 2026 12:00:00 GMT' }, source, now);
  assert.ok(recent);
  assert.equal(stale, null);
});

test('caps each category before applying the global inbox limit', () => {
  const candidates = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: 'ai-' + i, category: 'inteligencia-artificial', priorityScore: 100 - i })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'nature-' + i, category: 'naturaleza', priorityScore: 50 - i })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 'science-' + i, category: 'ciencia', priorityScore: 40 - i }))
  ];
  const selected = selectDiverseCandidates(candidates, 20, 3);
  assert.equal(selected.filter(item => item.category === 'inteligencia-artificial').length, 3);
  assert.equal(selected.filter(item => item.category === 'naturaleza').length, 3);
  assert.equal(selected.filter(item => item.category === 'ciencia').length, 3);
});

test('releases recent overflow IDs so rolling feeds can restore them to the balanced inbox', () => {
  const processed = {
    retained: { firstSeenAt: '2026-12-29T00:00:00.000Z' },
    recentOverflow: { firstSeenAt: '2026-12-29T00:00:00.000Z' },
    oldOverflow: { firstSeenAt: '2026-10-01T00:00:00.000Z' }
  };
  releaseRecentOverflow(processed, new Set(['retained']), new Date('2026-12-30T00:00:00.000Z'), 30);
  assert.deepEqual(Object.keys(processed).sort(), ['oldOverflow', 'retained']);
});

const sourceCatalog = require('../content/sources.json');

test('keeps enabled specialist feeds covering all seven editorial categories without duplicate IDs or URLs', () => {
  const enabled = sourceCatalog.sources.filter(source => source.enabled);
  const ids = enabled.map(source => source.id);
  const urls = enabled.map(source => source.url);
  assert.equal(new Set(ids).size, ids.length, 'source IDs must be unique');
  assert.equal(new Set(urls).size, urls.length, 'source URLs must be unique');
  const covered = new Set(enabled.flatMap(source => [source.primaryCategory, ...(source.topics || [])]).filter(Boolean));
  for (const category of ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro']) {
    assert.ok(covered.has(category), 'missing source coverage for ' + category);
  }
  for (const id of ['nature-physics', 'nature-chemistry', 'nature-human-behaviour', 'nature-neuroscience', 'nature-genetics', 'nature-geoscience', 'plos-computational-biology', 'plos-genetics', 'plos-medicine']) {
    assert.ok(enabled.some(source => source.id === id), 'missing specialist feed ' + id);
  }
});

test('uses the specialist feed category over incidental keywords in an RSS title', () => {
  const candidate = candidateFromRss({
    title: 'AI methods reveal a new result in quantum physics',
    link: 'https://example.org/physics',
    pubDate: 'Fri, 04 Dec 2026 10:00:00 GMT',
    contentSnippet: 'A specialist physics research update.'
  }, {
    id: 'nature-physics', name: 'Nature — Physics', type: 'scientific',
    topics: ['ciencia', 'tecnologia'], primaryCategory: 'ciencia'
  }, new Date('2026-12-04T12:00:00Z'));
  assert.equal(candidate.category, 'ciencia');
});
