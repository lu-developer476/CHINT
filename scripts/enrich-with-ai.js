const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');\nconst { selectBalancedCandidates, categoryCountsFromContent } = require('./editorial-diversity');
const MODEL = process.env.CLOUDFLARE_AI_MODEL || '@cf/google/gemma-4-26b-a4b-it';
const MAX_ITEMS = Math.max(1, Math.min(8, Number(process.env.CHINT_AI_MAX_ITEMS || 6)));
const MAX_TOKENS = Math.max(256, Math.min(1200, Number(process.env.CHINT_AI_MAX_TOKENS || 900)));

async function readJson(file) {
  return JSON.parse(await fs.readFile(path.join(ROOT, file), 'utf8'));
}
async function writeJson(file, value) {
  await fs.writeFile(path.join(ROOT, file), JSON.stringify(value, null, 2) + '\n', 'utf8');
}
function validateResearchBrief(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['La respuesta debe ser un objeto JSON.'];
  if (typeof value.summary !== 'string' || !value.summary.trim()) errors.push('summary debe ser texto no vacío.');
  for (const key of ['research_questions', 'claims_to_verify', 'limitations']) {
    if (!Array.isArray(value[key]) || value[key].some(item => typeof item !== 'string')) errors.push(key + ' debe ser un arreglo de textos.');
  }
  if (typeof value.suggested_angle !== 'string' || !value.suggested_angle.trim()) errors.push('suggested_angle debe ser texto no vacío.');
  if (!['low', 'medium', 'high'].includes(value.confidence)) errors.push('confidence debe ser low, medium o high.');
  return errors;
}
function extractResponse(payload) {
  const output = payload?.result?.response ?? payload?.result?.choices?.[0]?.message?.content ?? payload?.result?.output ?? payload?.result?.text ?? '';
  return typeof output === 'string' ? output : output && typeof output === 'object' ? JSON.stringify(output) : '';
}
function parseJsonResponse(raw) {
  const text = String(raw || '').trim().replace(/^`{3}(?:json)?\s*/i, '').replace(/\s*`{3}$/, '');
  try { return JSON.parse(text); } catch (_) {}
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index++) {
      const char = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth++;
      else if (char === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(text.slice(start, index + 1)); } catch (_) { break; }
        }
      }
    }
  }
  throw new Error('El modelo devolvió una respuesta que no contiene un objeto JSON válido (' + text.length + ' caracteres).');
}
async function runModel(candidate) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) throw new Error('Faltan CLOUDFLARE_ACCOUNT_ID o CLOUDFLARE_API_TOKEN.');
  const endpoint = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + MODEL;
  const prompt = [
    'Eres el investigador editorial de CHINT. Trabaja exclusivamente con la evidencia incluida.',
    'No inventes datos, resultados, citas ni enlaces. Si falta evidencia, indícalo.',
    'Devuelve JSON válido, sin Markdown, con estas claves: summary (máximo 120 palabras), research_questions (hasta 3), claims_to_verify (hasta 5), limitations (hasta 4), suggested_angle (una frase), confidence (low|medium|high).',
    'No redactes todavía un artículo publicable. No presentes correlación como causalidad.',
    'Registro de OpenAlex/RSS:',
    JSON.stringify({
      title: candidate.title, abstract_or_excerpt: candidate.excerpt, authors: candidate.authors,
      publication_date: candidate.publishedAt, doi: candidate.metadata?.doi,
      work_type: candidate.metadata?.type, citations: candidate.metadata?.citedByCount,
      references: candidate.metadata?.referencedWorks, open_access_url: candidate.metadata?.openAccessUrl,
      source: candidate.metadata?.primarySource || candidate.sourceName,
      topics: candidate.metadata?.topics || candidate.suggestedTopics
    })
  ].join('\n\n');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: 'Devuelve exclusivamente un único objeto JSON válido. No incluyas razonamiento, encabezados, Markdown ni texto antes o después del objeto.' },
        { role: 'user', content: prompt }
      ],
      max_tokens: MAX_TOKENS,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_object' }
    }),
    signal: AbortSignal.timeout(60000)
  });
  const payload = await response.json();
  if (!response.ok || payload.success === false) throw new Error('Cloudflare Workers AI: HTTP ' + response.status + ' ' + JSON.stringify(payload.errors || []));
  const raw = extractResponse(payload);
  const research = parseJsonResponse(raw);
  const schemaErrors = validateResearchBrief(research);
  if (schemaErrors.length) throw new Error('Brief de investigación inválido: ' + schemaErrors.join(' '));
  return { model: MODEL, analyzedAt: new Date().toISOString(), research };
}
async function main() {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    console.log('[CHINT AI] Integración preparada; faltan los secretos Cloudflare. Se omite IA sin bloquear la recopilación.');
    return;
  }
  const [inbox, articlesStore, draftsStore] = await Promise.all([
    readJson('content/inbox.json'),
    readJson('content/articles.json').catch(() => ({ articles: [] })),
    readJson('content/drafts.json').catch(() => ({ drafts: [] }))
  ]);
  const categoryCounts = categoryCountsFromContent(articlesStore.articles || [], draftsStore.drafts || []);
  const candidates = selectBalancedCandidates(
    (inbox.candidates || []).filter(item => item.status === 'new' && !item.aiResearch),
    categoryCounts,
    MAX_ITEMS
  );
  if (!candidates.length) {
    console.log('[CHINT AI] No hay candidatos nuevos para analizar.');
    return;
  }
  let analyzed = 0;
  for (const candidate of candidates) {
    try {
      candidate.aiResearch = await runModel(candidate);
      analyzed++;
      console.log('[CHINT AI] Analizado: ' + candidate.title);
    } catch (error) {
      console.error('[CHINT AI] No se pudo analizar "' + candidate.title + '": ' + error.message);
      if (/quota|limit|neurons|billing|exceeded/i.test(error.message)) break;
    }
  }
  inbox.updatedAt = new Date().toISOString();
  await writeJson('content/inbox.json', inbox);
  console.log(JSON.stringify({ analyzed, attempted: candidates.length, model: MODEL }, null, 2));
  if (process.env.CHINT_AI_REQUIRE_SUCCESS === '1' && analyzed === 0) {
    throw new Error('La prueba de IA requería al menos un análisis correcto, pero ninguno terminó satisfactoriamente.');
  }
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT AI] Error fatal:', error);
  process.exitCode = 1;
});
module.exports = { extractResponse, parseJsonResponse, validateResearchBrief };
