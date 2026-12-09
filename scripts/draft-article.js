const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const { selectBalancedCandidates, categoryCountsFromContent } = require('./editorial-diversity');
const MODEL = process.env.CLOUDFLARE_AI_MODEL || '@cf/google/gemma-4-26b-a4b-it';
const MAX_TOKENS = Math.max(1200, Math.min(4000, Number(process.env.CHINT_DRAFT_MAX_TOKENS || 3000)));
const MAX_DRAFTS = Math.max(1, Math.min(4, Number(process.env.CHINT_DRAFT_MAX_ITEMS || 3)));
const CATEGORIES = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro'];
const REQUIRED_PROVIDERS = ['OpenAlex', 'Crossref', 'Europe PMC'];

function extractResponse(payload) {
  const candidates = [
    payload?.result?.response,
    payload?.result?.choices?.[0]?.message?.content,
    payload?.choices?.[0]?.message?.content,
    payload?.result?.output,
    payload?.result?.text,
    payload?.response,
    payload?.output,
    payload?.text
  ];
  const value = candidates.find(item =>
    (typeof item === 'string' && item.trim()) ||
    (item && typeof item === 'object')
  );
  if (typeof value === 'string') return value;
  return value && typeof value === 'object' ? JSON.stringify(value) : '';
}

function responseDiagnostics(payload, raw = '') {
  const result = payload?.result || {};
  const choice = result?.choices?.[0] || payload?.choices?.[0] || {};
  const message = choice?.message || {};
  const usage = result?.usage || payload?.usage || {};
  return {
    resultKeys: Object.keys(result),
    choiceKeys: Object.keys(choice),
    messageKeys: Object.keys(message),
    finishReason: choice.finish_reason || choice.stop_reason || result.finish_reason || null,
    promptTokens: usage.prompt_tokens ?? usage.input_tokens ?? null,
    completionTokens: usage.completion_tokens ?? usage.output_tokens ?? null,
    responseChars: String(raw || '').length,
    reasoningChars: String(message.reasoning_content || message.reasoning || result.reasoning_content || result.reasoning || '').length
  };
}

function parseJsonObject(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '').trim();
  const unfenced = text.replace(new RegExp('^' + String.fromCharCode(96).repeat(3) + '(?:json)?\\s*', 'i'), '')
    .replace(new RegExp('\\s*' + String.fromCharCode(96).repeat(3) + '$'), '').trim();
  try {
    const parsed = JSON.parse(unfenced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (_) {}
  for (let start = 0; start < unfenced.length; start++) {
    if (unfenced[start] !== '{') continue;
    let depth = 0, inString = false, escaped = false;
    for (let index = start; index < unfenced.length; index++) {
      const char = unfenced[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth++;
      else if (char === '}' && --depth === 0) {
        try {
          const parsed = JSON.parse(unfenced.slice(start, index + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch (_) {}
        break;
      }
    }
  }
  throw new Error('El modelo no devolvió un objeto JSON completo y válido.');
}

function evidenceId(record) { return record.recordId || record.openAlexId || null; }
function evidenceProvider(record) { return record.provider || String(record.recordId || '').split(':')[0].toLowerCase().replace('openalex', 'OpenAlex').replace('crossref', 'Crossref').replace('europepmc', 'Europe PMC') || null; }

function primarySourceEvidence(candidate) {
  if (!candidate?.id || !candidate?.title || !candidate?.excerpt || !candidate?.url) return null;
  let url;
  try { url = new URL(candidate.url); } catch (_) { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  return {
    recordId: 'primary:' + candidate.id,
    provider: 'Fuente primaria',
    title: candidate.title,
    abstract: String(candidate.excerpt).slice(0, 6000),
    publicationDate: candidate.publishedAt || null,
    source: candidate.sourceName || candidate.sourceId || 'Fuente original',
    url: url.href,
    primarySource: true
  };
}

const EVIDENCE_STOPWORDS = new Set((
  'the and for with from into onto about over under between through while where when what which that this these those their them they your yours our ours its are was were been being has have had does did doing can could should would may might must not no nor but or if then than also very more most less such only other another each both all any some same different new first second third ' +
  'el la los las de del y en por para con sin sobre entre que se un una unos unas al como mas menos este esta estos estas ese esa esos esas sus su es son fue fueron puede pueden debe deben hay no pero tambien desde hasta tras hacia durante mediante donde cual cuales quien quienes porque segun cada todo toda todos todas otros otras ' +
  'artificial intelligence inteligencia artificial ai model models modelo modelos study studies estudio estudios research investigacion investigaciones paper papers article articles articulo articulos technology tecnologia tecnologias system systems sistema sistemas framework approach method methods metodo metodos methodology analysis analisis evaluation evaluacion based using use used via work works trabajo trabajos human humans humano humana humanos humanas contribution contributions'
).split(/\s+/));
const EVIDENCE_ALIASES = new Map([
  ['mathematical','mathematics'],['mathematics','mathematics'],['matematica','mathematics'],['matematicas','mathematics'],
  ['compression','compression'],['compressed','compression'],['compressing','compression'],['compresion','compression'],
  ['reuse','reuse'],['reusable','reuse'],['reusability','reuse'],['reutilizacion','reuse'],['reutilizable','reuse'],
  ['alignment','alignment'],['aligned','alignment'],['alineacion','alignment'],['alineamiento','alignment'],
  ['sacrifice','sacrifice'],['sacrifices','sacrifice'],['sacrificed','sacrifice'],['sacrificio','sacrifice'],['sacrificios','sacrifice'],
  ['knowledge','knowledge'],['conocimiento','knowledge'],['conocimientos','knowledge'],
  ['theorem','theorem'],['theorems','theorem'],['teorema','theorem'],['teoremas','theorem'],
  ['proof','proof'],['proofs','proof'],['prueba','proof'],['pruebas','proof'],
  ['lemma','lemma'],['lemmas','lemma'],['lema','lemma'],['lemas','lemma'],
  ['universal','universal'],['universality','universal'],['universalidad','universal'],
  ['impossibility','impossibility'],['impossible','impossibility'],['imposibilidad','impossibility'],
  ['agent','agent'],['agents','agent'],['agente','agent'],['agentes','agent'],
  ['coworker','coworker'],['coworkers','coworker'],
  ['environment','environment'],['environments','environment'],
  ['benchmark','benchmark'],['benchmarking','benchmark'],
  ['banking','banking'],['bancario','banking'],['bancaria','banking'],
  ['escalation','escalation'],['escalamiento','escalation'],['derivacion','escalation'],
  ['regulation','regulation'],['regulacion','regulation']
]);
function evidenceTerms(value) {
  const tokens = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  return [...new Set(tokens.map(token => EVIDENCE_ALIASES.get(token) || token))]
    .filter(token => token.length >= 4 && !EVIDENCE_STOPWORDS.has(token));
}
function candidateTopicText(candidate) {
  const research = candidate?.aiResearch?.research || {};
  return [candidate?.title, research.summary, research.topic].filter(Boolean).join(' ');
}
function isRelevantEvidenceRecord(candidate, record) {
  // Solo se usan conceptos distintivos del título de la fuente principal.
  // El resumen del modelo puede introducir términos ambiguos que generan coincidencias falsas.
  const topicTerms = evidenceTerms(candidate?.title);
  const titleTerms = new Set(evidenceTerms(record?.title));
  const contentTerms = new Set(evidenceTerms([record?.title, record?.abstract, record?.source].filter(Boolean).join(' ')));
  const titleMatches = topicTerms.filter(term => titleTerms.has(term));
  const contentMatches = topicTerms.filter(term => contentTerms.has(term));
  const minimumTitleMatches = topicTerms.length >= 4 ? 2 : 1;
  const minimumContentMatches = topicTerms.length >= 4 ? 3 : 2;
  return topicTerms.length >= 2 &&
    titleMatches.length >= minimumTitleMatches &&
    contentMatches.length >= minimumContentMatches;
}

function upsertDraftById(drafts, generated) {
  const matches = drafts.filter(item => item?.id === generated.id);
  const firstIndex = drafts.findIndex(item => item?.id === generated.id);
  const history = [
    ...(Array.isArray(generated.attemptHistory) ? generated.attemptHistory : []),
    ...matches.flatMap(item => [
      ...(Array.isArray(item.attemptHistory) ? item.attemptHistory : []),
      ...(item.editorialRejection ? [{
        status: item.status || 'rejected_insufficient_relevant_evidence',
        generatedAt: item.generatedAt || null,
        ...item.editorialRejection
      }] : [])
    ])
  ];
  const uniqueHistory = [];
  const seenHistory = new Set();
  for (const entry of history) {
    const key = JSON.stringify(entry);
    if (!seenHistory.has(key)) {
      seenHistory.add(key);
      uniqueHistory.push(entry);
    }
  }
  const nextDraft = { ...generated };
  if (uniqueHistory.length) nextDraft.attemptHistory = uniqueHistory;
  const output = drafts.filter(item => item?.id !== generated.id);
  output.splice(firstIndex < 0 ? output.length : Math.min(firstIndex, output.length), 0, nextDraft);
  return output;
}

function selectEvidenceForPrompt(evidence, limit = 10) {
  const selected = [];
  const selectedIds = new Set();
  const selectedProviders = new Set();
  for (const record of evidence) {
    const id = evidenceId(record);
    const provider = evidenceProvider(record);
    if (!id || !provider || selectedProviders.has(provider)) continue;
    selected.push(record);
    selectedIds.add(id);
    selectedProviders.add(provider);
    if (selected.length >= limit) return selected;
  }
  for (const record of evidence) {
    const id = evidenceId(record);
    if (!id || selectedIds.has(id)) continue;
    selected.push(record);
    selectedIds.add(id);
    if (selected.length >= limit) break;
  }
  return selected;
}

function applyCitationRepair(draft, repair, allowedSourceIds) {
  if (!Array.isArray(draft?.sections) || !Array.isArray(repair?.sections) ||
      repair.sections.length !== draft.sections.length) {
    throw new Error('La reparación de citas no devolvió una sección por cada sección del artículo.');
  }
  const sections = draft.sections.map((section, index) => {
    const repairedSection = repair.sections[index];
    if (!repairedSection || repairedSection.heading !== section.heading) {
      throw new Error('La reparación de citas alteró el orden o los encabezados de las secciones.');
    }
    const originalIds = Array.isArray(section.source_ids) ? section.source_ids : [];
    const repairedIds = Array.isArray(repairedSection.source_ids) ? repairedSection.source_ids : [];
    const validIds = [...originalIds, ...repairedIds]
      .filter(id => typeof id === 'string' && allowedSourceIds.has(id));
    return { ...section, source_ids: [...new Set(validIds)] };
  });
  return { ...draft, sections };
}

function hasOnlyCitationErrors(errors) {
  return errors.length > 0 && errors.every(error =>
    /debe citar fuentes|identificador que no fue aprobado|dos fuentes bibliográficas distintas|dos proveedores bibliográficos independientes/.test(error)
  );
}
function approvedEvidence(candidate) {
  const discovery = candidate?.evidenceDiscovery;
  const approval = candidate?.editorialApproval;
  if (!approval || typeof approval !== 'object' || !approval.approvedBy || !approval.approvedAt || !approval.rationale) return [];
  if (discovery?.status !== 'reviewed' || !Array.isArray(discovery.checks) || !discovery.checks.length) return [];
  const accepted = new Set(['supported', 'partially_supported', 'mixed', 'refuted']);
  if (!discovery.checks.every(check =>
    accepted.has(check.assessment) && check.reviewedAt && check.reviewer && check.rationale &&
    REQUIRED_PROVIDERS.filter(provider => check.providers?.[provider]?.status === 'success').length >= 2 &&
    Array.isArray(check.records) && new Set(check.records.map(evidenceProvider).filter(Boolean)).size >= 2 &&
    check.records.some(record => evidenceId(record) && record.title && record.url)
  )) return [];
  const records = discovery.checks.flatMap(check => check.records || []);
  const unique = new Map(records.filter(record => evidenceId(record) && record.title && record.url)
    .map(record => [evidenceId(record), record]));
  return [...unique.values()];
}

function eligibleEvidence(candidate, now = new Date()) {
  const discovery = candidate?.evidenceDiscovery;
  const publishedAt = candidate?.publishedAt ? new Date(candidate.publishedAt) : null;
  const maxAge = 30 * 24 * 60 * 60 * 1000;
  if (!publishedAt || Number.isNaN(publishedAt.getTime()) ||
      publishedAt.getTime() > now.getTime() ||
      now.getTime() - publishedAt.getTime() > maxAge) return [];
  if (discovery?.status !== 'discovery_only' || !Array.isArray(discovery.checks) || !discovery.checks.length) return [];
  if (!discovery.checks.every(check =>
    REQUIRED_PROVIDERS.filter(provider => check.providers?.[provider]?.status === 'success').length >= 2 &&
    Array.isArray(check.records)
  )) return [];
  const records = discovery.checks.flatMap(check => check.records || []);
  const unique = new Map(records.filter(record => evidenceId(record) && record.title && record.url)
    .map(record => [evidenceId(record), record]));
  const evidence = [...unique.values()].filter(record => {
    if (record.publicationDate) {
      const date = new Date(record.publicationDate);
      if (!Number.isNaN(date.getTime()) && date.getTime() > now.getTime()) return false;
    }
    return isRelevantEvidenceRecord(candidate, record);
  });
  const independentProviders = new Set(evidence.map(evidenceProvider).filter(Boolean));
  if (independentProviders.size >= 2) return evidence;

  // If external indexes return irrelevant records, retain a clearly labelled
  // explainer based only on the candidate's original source.
  const primary = primarySourceEvidence(candidate);
  return primary ? [primary] : [];
}
function enforceCandidateCategory(draft, candidateCategory) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return draft;
  return CATEGORIES.includes(candidateCategory) ? { ...draft, category: candidateCategory } : draft;
}

function validateDraft(draft, allowedSourceIds, sourceProviders = new Map(), options = {}) {
  const errors = [];
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return ['La respuesta debe ser un objeto JSON.'];
  for (const key of ['title', 'dek', 'summary', 'conclusion']) {
    if (typeof draft[key] !== 'string' || !draft[key].trim()) errors.push(key + ' debe ser texto no vacío.');
  }
  if (!CATEGORIES.includes(draft.category)) errors.push('category no pertenece al catálogo de CHINT.');
  if (!Array.isArray(draft.sections) || draft.sections.length < 3) errors.push('sections debe contener al menos tres secciones.');
  else {
    for (const [index, section] of draft.sections.entries()) {
      if (!section || typeof section.heading !== 'string' || !section.heading.trim()) errors.push('La sección ' + index + ' no tiene heading.');
      if (typeof section.paragraph !== 'string' || section.paragraph.trim().length < 350) errors.push('La sección ' + index + ' necesita un párrafo de al menos 350 caracteres para evitar borradores superficiales.');
      if (!Array.isArray(section.source_ids) || !section.source_ids.length) errors.push('La sección ' + index + ' debe citar fuentes.');
      else if (section.source_ids.some(id => !allowedSourceIds.has(id))) errors.push('La sección ' + index + ' cita un identificador que no fue aprobado.');
    }
  }
  const used = new Set((draft.sections || []).flatMap(section => section.source_ids || []));
  const minimumSources = options.allowSingleSource ? 1 : 2;
  if (used.size < minimumSources) errors.push(options.allowSingleSource
    ? 'El borrador debe citar su fuente primaria.'
    : 'El borrador debe utilizar al menos dos fuentes bibliográficas distintas.');
  if (!options.allowSingleSource && sourceProviders instanceof Map && sourceProviders.size) {
    const usedProviders = new Set([...used].map(id => sourceProviders.get(id)).filter(Boolean));
    if (usedProviders.size < 2) errors.push('El borrador debe citar al menos dos proveedores bibliográficos independientes.');
  }
  return errors;
}
async function readJson(file) { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
async function writeJson(file, value) { await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8'); }


async function repairMissingCitations(draft, evidence, endpoint, token) {
  const catalog = selectEvidenceForPrompt(evidence, 10).map(record => ({
    id: evidenceId(record),
    provider: evidenceProvider(record),
    title: record.title,
    abstract: String(record.abstract || '').slice(0, 1000)
  }));
  const prompt = [
    'Eres un asistente de documentación bibliográfica. No redactes ni reescribas el artículo.',
    'Asigna source_ids a cada sección usando EXCLUSIVAMENTE los IDs exactos del catálogo.',
    'Lee el encabezado y el párrafo de cada sección; elige referencias cuyo título y resumen tengan relación real con ese contenido.',
    'Cada sección debe devolver al menos un source_id pertinente. El artículo completo debe utilizar al menos dos IDs distintos y, siempre que la evidencia lo permita, dos proveedores distintos.',
    'No inventes IDs. No cambies encabezados, no cambies el orden, no agregues ni elimines secciones.',
    'Si ninguna fuente del catálogo respalda razonablemente una sección, devuelve un array vacío para esa sección; no fuerces una cita irrelevante.',
    'Devuelve únicamente este objeto JSON: {"sections":[{"heading":"encabezado exacto","source_ids":["id-exacto"]}]}',
    'Secciones del artículo: ' + JSON.stringify(draft.sections.map(section => ({
      heading: section.heading,
      paragraph: section.paragraph
    }))),
    'Catálogo permitido: ' + JSON.stringify(catalog)
  ].join('\n\n');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: 'Responde exclusivamente con JSON válido. No añadas explicaciones ni Markdown.' },
        { role: 'user', content: prompt }
      ],
      max_completion_tokens: 1200,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.1
    }),
    signal: AbortSignal.timeout(60000)
  });
  const payload = await response.json();
  if (!response.ok || payload.success === false) {
    throw new Error('Cloudflare Workers AI rechazó la reparación de citas: HTTP ' + response.status);
  }
  const raw = extractResponse(payload).trim();
  console.log('[CHINT draft] Diagnóstico de reparación de citas: ' + JSON.stringify(responseDiagnostics(payload, raw)));
  const repair = parseJsonObject(raw);
  return applyCitationRepair(draft, repair, new Set(evidence.map(evidenceId)));
}
async function generateDraft(candidate, evidence) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) throw new Error('Faltan los secretos de Cloudflare Workers AI.');
  const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + MODEL;
  const primarySourceOnly = evidence.length === 1 && evidence[0].primarySource === true;
  const prompt = [
    'Eres redactor científico y tecnológico de CHINT. Escribe en español neutro, claro y riguroso.',
    'Redacta un borrador editorial, no una publicación final. No inventes datos, citas, resultados ni enlaces.',
    'No afirmes que las fuentes encontradas corroboran automáticamente el tema. Explica límites, desacuerdos y ausencia de evidencia; nunca conviertas una hipótesis en un hecho.',
    primarySourceOnly
      ? 'MODO EDITORIAL: análisis explicativo de una fuente primaria. Usa únicamente el documento original entregado. Identifica qué afirma el trabajo, su enfoque y sus límites. No inventes contexto externo ni afirmes corroboración independiente.'
      : 'MODO EDITORIAL: análisis con bibliografía contextual. Distingue las afirmaciones de la fuente principal de los aportes de las referencias externas.',
    'Usa exclusivamente los registros bibliográficos entregados. Cada sección debe incluir source_ids reales del conjunto disponible.',
    'source_ids es obligatorio en las tres secciones: cada array debe incluir al menos un identificador EXACTO del catálogo bibliográfico. No omitas la clave, no uses títulos en su lugar y no inventes identificadores.',
    primarySourceOnly
      ? 'Las tres secciones pueden citar el mismo ID porque el artículo está limitado deliberadamente a un único trabajo original.'
      : 'El artículo completo debe citar al menos dos registros de proveedores independientes distintos; distribuye las referencias en las secciones donde resulten pertinentes.',
    'Devuelve únicamente JSON válido con title, dek, summary, category, sections (exactamente 3 objetos con heading, paragraph, source_ids), conclusion.',
    'Cada párrafo de sección debe tener entre 350 y 650 caracteres. La conclusión debe sintetizar hallazgos y límites. Usa un tono informativo, evita sensacionalismo y separa evidencia de hipótesis.',
    'Categorías permitidas: ' + CATEGORIES.join(', '),
    'Fuente primaria original: ' + JSON.stringify({ title: candidate.title, source: candidate.sourceName, publishedAt: candidate.publishedAt, url: candidate.url, excerpt: candidate.excerpt }),
    'Tema y categoría sugerida: ' + JSON.stringify({ title: candidate.title, category: candidate.category, brief: candidate.aiResearch?.research?.summary }),
    primarySourceOnly
      ? 'No uses resultados bibliográficos no pertinentes como fuentes ni como respaldo. El brief automático es orientativo; la base documental es el extracto original.'
      : 'Afirmaciones y evaluaciones: ' + JSON.stringify(candidate.evidenceDiscovery.checks.map(check => ({ claim: check.claim, interpretation: check.interpretation, providers: check.providers, resultCount: check.resultCount }))),
    'Catálogo bibliográfico permitido (no verificado; contiene proveedores independientes): ' + JSON.stringify(selectEvidenceForPrompt(evidence, 10).map(record => ({ id: evidenceId(record), provider: evidenceProvider(record), title: record.title, doi: record.doi, authors: record.authors, source: record.source, publicationDate: record.publicationDate, abstract: String(record.abstract || '').slice(0, 1200), url: record.url })))
  ].join('\n\n');
  let messages = [
    { role: 'system', content: 'Responde exclusivamente con un objeto JSON válido. Sin Markdown, sin bloques de código y sin texto adicional.' },
    { role: 'user', content: prompt }
  ];
  let draft;
  let parseError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const requestMessages = attempt === 0 ? messages : [
      messages[0],
      {
        role: 'user',
        content: prompt + '\n\nREINTENTO: produce un JSON completo, sin razonamiento visible ni Markdown. Mantén exactamente tres secciones; cada párrafo debe tener entre 350 y 500 caracteres. Prioriza terminar el objeto JSON antes que añadir extensión. No agregues claves.'
      }
    ];
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: requestMessages,
        max_completion_tokens: MAX_TOKENS,
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(60000)
    });
    const payload = await response.json();
    if (!response.ok || payload.success === false) throw new Error('Cloudflare Workers AI: HTTP ' + response.status + ' ' + JSON.stringify(payload.errors || []));
    const raw = extractResponse(payload).trim();
    const diagnostics = responseDiagnostics(payload, raw);
    console.log('[CHINT draft] Diagnóstico de respuesta Workers AI (sin contenido): ' + JSON.stringify(diagnostics));
    try {
      draft = enforceCandidateCategory(parseJsonObject(raw), candidate.category);
      break;
    } catch (error) {
      parseError = new Error(error.message + ' Diagnóstico: finish_reason=' +
        (diagnostics.finishReason || 'no disponible') + ', completion_tokens=' +
        (diagnostics.completionTokens ?? 'no disponible') + ', response_chars=' +
        diagnostics.responseChars + ', reasoning_chars=' + diagnostics.reasoningChars);
      console.error('[CHINT draft] JSON inválido en intento ' + (attempt + 1) + ': ' + parseError.message);
    }
  }
  if (!draft) throw new Error('No se pudo recuperar JSON válido tras dos intentos: ' + (parseError?.message || 'respuesta vacía'));
  const allowed = new Set(evidence.map(evidenceId));
  const sourceProviders = new Map(evidence.map(record => [evidenceId(record), evidenceProvider(record)]));
  let errors = validateDraft(draft, allowed, sourceProviders, { allowSingleSource: primarySourceOnly });
  if (hasOnlyCitationErrors(errors)) {
    try {
      console.log('[CHINT draft] Faltan citas válidas; se inicia una reparación bibliográfica específica.');
      draft = await repairMissingCitations(draft, evidence, endpoint, token);
      errors = validateDraft(draft, allowed, sourceProviders, { allowSingleSource: primarySourceOnly });
    } catch (error) {
      console.error('[CHINT draft] No se pudo reparar la asignación de citas: ' + error.message);
    }
  }
  if (errors.length) throw new Error('Borrador rechazado: ' + errors.join(' '));
  const used = new Set(draft.sections.flatMap(section => section.source_ids));
  return {
    id: candidate.id, candidateTitle: candidate.title, generatedAt: new Date().toISOString(),
    model: MODEL, status: 'draft_pending_editorial_review', sourceMode: primarySourceOnly ? 'primary_source_explainer' : 'multi_source_analysis', draft,
    editorialApproval: candidate.editorialApproval,
    references: evidence.filter(item => used.has(evidenceId(item)))
  };
}
async function main() {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    console.log('[CHINT draft] Faltan secretos Cloudflare; se omite la redacción sin bloquear la recopilación.');
    return;
  }
  const [inbox, draftsStore, articlesStore] = await Promise.all([
    readJson('content/inbox.json'),
    readJson('content/drafts.json'),
    readJson('content/articles.json').catch(() => ({ articles: [] }))
  ]);
  const existing = new Set((draftsStore.drafts || []).filter(item => item.status !== 'rejected_insufficient_relevant_evidence').map(item => item.id));
  const eligibleItems = (inbox.candidates || []).filter(candidate => !existing.has(candidate.id) && candidate.aiResearch?.research)
    .map(candidate => ({ candidate, evidence: eligibleEvidence(candidate) }))
    .filter(item => item.evidence.length >= 1);
  const categoryCounts = categoryCountsFromContent(articlesStore.articles || [], draftsStore.drafts || []);
  const selectedCandidates = selectBalancedCandidates(eligibleItems.map(item => item.candidate), categoryCounts, MAX_DRAFTS);
  const selectedIds = new Set(selectedCandidates.map(candidate => candidate.id));
  const eligible = eligibleItems.filter(item => selectedIds.has(item.candidate.id));
  if (!eligible.length) {
    console.log('[CHINT draft] No hay candidatos recientes con descubrimiento bibliográfico válido ni una fuente primaria utilizable.');
    return;
  }
  const failures = [];
  for (const { candidate, evidence } of eligible) {
    try {
      const generated = await generateDraft(candidate, evidence);
      draftsStore.drafts = upsertDraftById(draftsStore.drafts || [], generated);
      draftsStore.updatedAt = new Date().toISOString();
      await writeJson('content/drafts.json', draftsStore);
      console.log('[CHINT draft] Borrador creado para: ' + candidate.title);
    } catch (error) {
      failures.push({ title: candidate.title, message: error.message });
      console.error('[CHINT draft] Candidato omitido; se continúa con el siguiente: ' + candidate.title + ' — ' + error.message);
    }
  }
  console.log(JSON.stringify({ generated: eligible.length - failures.length, failed: failures.length, failures }, null, 2));
  if (failures.length === eligible.length) throw new Error('Ninguno de los candidatos elegibles produjo un borrador válido.');
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT draft] Error fatal:', error);
  process.exitCode = 1;
});
module.exports = { approvedEvidence, eligibleEvidence, validateDraft, enforceCandidateCategory, extractResponse, responseDiagnostics, parseJsonObject, evidenceId, evidenceProvider, primarySourceEvidence, selectEvidenceForPrompt, applyCitationRepair, hasOnlyCitationErrors, candidateTopicText, isRelevantEvidenceRecord, upsertDraftById };
