const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MODEL = process.env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.1-8b-instruct';
const MAX_ITEMS = Math.max(1, Math.min(3, Number(process.env.CHINT_AI_MAX_ITEMS || 1)));
const MAX_TOKENS = Math.max(256, Math.min(900, Number(process.env.CHINT_AI_MAX_TOKENS || 650)));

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
  return payload?.result?.response || payload?.result?.choices?.[0]?.message?.content || payload?.result?.output || payload?.result?.text || '';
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
    body: JSON.stringify({ messages: [{ role: 'system', content: 'Responde únicamente JSON válido.' }, { role: 'user', content: prompt }], max_tokens: MAX_TOKENS }),
    signal: AbortSignal.timeout(60000)
  });
  const payload = await response.json();
  if (!response.ok || payload.success === false) throw new Error('Cloudflare Workers AI: HTTP ' + response.status + ' ' + JSON.stringify(payload.errors || []));
  const raw = extractResponse(payload).trim();
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let research;
  try { research = JSON.parse(jsonText); }
  catch (_) { throw new Error('El modelo devolvió una respuesta que no es JSON válido.'); }
  const schemaErrors = validateResearchBrief(research);
  if (schemaErrors.length) throw new Error('Brief de investigación inválido: ' + schemaErrors.join(' '));
  return { model: MODEL, analyzedAt: new Date().toISOString(), research };
}
async function main() {
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    console.log('[CHINT AI] Integración preparada; faltan los secretos Cloudflare. Se omite IA sin bloquear la recopilación.');
    return;
  }
  const inbox = await readJson('content/inbox.json');
  const candidates = (inbox.candidates || [])
    .filter(item => item.status === 'new' && !item.aiResearch)
    .sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0))
    .slice(0, MAX_ITEMS);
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
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT AI] Error fatal:', error);
  process.exitCode = 1;
});
module.exports = { extractResponse, validateResearchBrief };
