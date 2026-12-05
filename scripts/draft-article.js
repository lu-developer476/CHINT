const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const MODEL = process.env.CLOUDFLARE_AI_MODEL || '@cf/google/gemma-4-26b-a4b-it';
const MAX_TOKENS = Math.max(1200, Math.min(4000, Number(process.env.CHINT_DRAFT_MAX_TOKENS || 3000)));
const MAX_DRAFTS = Math.max(1, Math.min(2, Number(process.env.CHINT_DRAFT_MAX_ITEMS || 1)));
const CATEGORIES = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'futuro'];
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
  const maxAge = 7 * 24 * 60 * 60 * 1000;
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
    if (!record.publicationDate) return true;
    const date = new Date(record.publicationDate);
    return Number.isNaN(date.getTime()) || date.getTime() <= now.getTime();
  });
  const independentProviders = new Set(evidence.map(record => record.provider).filter(Boolean));
  return independentProviders.size >= 2 ? evidence : [];
}
function validateDraft(draft, allowedSourceIds) {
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
  if (used.size < 2) errors.push('El borrador debe utilizar al menos dos fuentes bibliográficas distintas.');
  return errors;
}
async function readJson(file) { return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8')); }
async function writeJson(file, value) { await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8'); }

async function generateDraft(candidate, evidence) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) throw new Error('Faltan los secretos de Cloudflare Workers AI.');
  const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + MODEL;
  const prompt = [
    'Eres redactor científico y tecnológico de CHINT. Escribe en español neutro, claro y riguroso.',
    'Redacta un borrador editorial, no una publicación final. No inventes datos, citas, resultados ni enlaces.',
    'No afirmes que las fuentes encontradas corroboran automáticamente el tema. Explica límites, desacuerdos y ausencia de evidencia; nunca conviertas una hipótesis en un hecho.',
    'Usa exclusivamente los registros bibliográficos entregados. Cada sección debe incluir source_ids reales del conjunto disponible.',
    'Devuelve únicamente JSON válido con title, dek, summary, category, sections (exactamente 3 objetos con heading, paragraph, source_ids), conclusion.',
    'Cada párrafo de sección debe tener entre 350 y 650 caracteres. La conclusión debe sintetizar hallazgos y límites. Usa un tono informativo, evita sensacionalismo y separa evidencia de hipótesis.',
    'Categorías permitidas: ' + CATEGORIES.join(', '),
    'Tema y categoría sugerida: ' + JSON.stringify({ title: candidate.title, category: candidate.category, brief: candidate.aiResearch?.research?.summary }),
    'Afirmaciones y evaluaciones: ' + JSON.stringify(candidate.evidenceDiscovery.checks.map(check => ({ claim: check.claim, interpretation: check.interpretation, providers: check.providers, resultCount: check.resultCount }))),
    'Registros bibliográficos encontrados (no verificados; muestra máxima de 10): ' + JSON.stringify(evidence.slice(0, 10).map(record => ({ id: evidenceId(record), provider: record.provider, title: record.title, doi: record.doi, authors: record.authors, source: record.source, publicationDate: record.publicationDate, abstract: String(record.abstract || '').slice(0, 1200), url: record.url })))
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
        content: prompt + '\\n\\nREINTENTO: produce un JSON completo, sin razonamiento visible ni Markdown. Mantén exactamente tres secciones; cada párrafo debe tener entre 350 y 500 caracteres. Prioriza terminar el objeto JSON antes que añadir extensión. No agregues claves.'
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
      draft = parseJsonObject(raw);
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
  const errors = validateDraft(draft, allowed);
  if (errors.length) throw new Error('Borrador rechazado: ' + errors.join(' '));
  const used = new Set(draft.sections.flatMap(section => section.source_ids));
  return {
    id: candidate.id, candidateTitle: candidate.title, generatedAt: new Date().toISOString(),
    model: MODEL, status: 'draft_pending_editorial_review', draft,
    editorialApproval: candidate.editorialApproval,
    references: evidence.filter(item => used.has(evidenceId(item)))
  };
}
async function main() {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    console.log('[CHINT draft] Faltan secretos Cloudflare; se omite la redacción sin bloquear la recopilación.');
    return;
  }
  const inbox = await readJson('content/inbox.json');
  const draftsStore = await readJson('content/drafts.json');
  const existing = new Set((draftsStore.drafts || []).map(item => item.id));
  const eligible = (inbox.candidates || []).filter(candidate => !existing.has(candidate.id) && candidate.aiResearch?.research)
    .map(candidate => ({ candidate, evidence: eligibleEvidence(candidate) }))
    .filter(item => item.evidence.length >= 2).slice(0, MAX_DRAFTS);
  if (!eligible.length) {
    console.log('[CHINT draft] No hay candidatos recientes con descubrimiento bibliográfico completo y al menos dos proveedores independientes.');
    return;
  }
  const failures = [];
  for (const { candidate, evidence } of eligible) {
    try {
      const generated = await generateDraft(candidate, evidence);
      draftsStore.drafts.push(generated);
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
module.exports = { approvedEvidence, eligibleEvidence, validateDraft, extractResponse, responseDiagnostics, parseJsonObject, evidenceId };
