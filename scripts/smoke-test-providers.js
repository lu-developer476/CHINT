const { discoverClaim, hasProviderFailures } = require('./verify-claims');

function isCompleteProviderResponse(providers) {
  return ['OpenAlex', 'Crossref', 'Europe PMC'].every(name => providers?.[name]?.status === 'success');
}
function summarizeSmokeResult(result, durationMs) {
  const providers = Object.entries(result.providers || {}).map(([name, status]) => ({
    provider: name, status: status.status, resultCount: status.resultCount ?? 0, error: status.message || null
  }));
  const total = providers.reduce((sum, item) => sum + item.resultCount, 0);
  return {
    mode: 'read-only-live-smoke-test', query: result.claim, durationMs, providers,
    uniqueRecords: (result.records || []).length,
    duplicateDoiMatchesRemoved: Math.max(0, total - (result.records || []).length),
    assessment: result.assessment,
    note: 'El test verifica disponibilidad y forma de respuesta; no evalúa la veracidad de la afirmación.'
  };
}
async function main() {
  const query = String(process.env.CHINT_SMOKE_QUERY || 'machine learning healthcare systematic review').trim().slice(0, 300);
  if (query.length < 8) throw new Error('La consulta de smoke test debe tener al menos 8 caracteres.');
  const startedAt = Date.now();
  const result = await discoverClaim(query);
  const summary = summarizeSmokeResult(result, Date.now() - startedAt);
  console.log(JSON.stringify(summary, null, 2));
  if (hasProviderFailures([{ providers: result.providers }]) || !isCompleteProviderResponse(result.providers)) {
    throw new Error('Smoke test incompleto: uno o más proveedores no respondieron correctamente.');
  }
  if (!result.records.length) console.warn('[CHINT smoke] Los tres proveedores respondieron, pero no devolvieron registros para la consulta de prueba.');
}
if (require.main === module) main().catch(error => {
  console.error('[CHINT smoke] Falló la integración:', error.message);
  process.exitCode = 1;
});
module.exports = { summarizeSmokeResult, isCompleteProviderResponse };
