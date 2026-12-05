const test = require('node:test');
const assert = require('node:assert/strict');
const { approvedEvidence, validateDraft, extractResponse, responseDiagnostics, parseJsonObject, selectEvidenceForPrompt, applyCitationRepair, hasOnlyCitationErrors, isRelevantEvidenceRecord, evidenceProvider } = require('../scripts/draft-article');
function approvedCandidate() {
  return {
    editorialApproval: { approvedBy: 'editor@example.org', approvedAt: '2026-12-04T00:00:00.000Z', rationale: 'Revisión editorial inicial documentada.' },
    evidenceDiscovery: { status: 'reviewed', checks: [{
      assessment: 'supported', reviewedAt: '2026-12-04T00:00:00.000Z',
      reviewer: 'editor@example.org', rationale: 'La fuente primaria respalda el alcance limitado de la afirmación.',
      providers: {
        OpenAlex: { status: 'success', resultCount: 1 },
        Crossref: { status: 'success', resultCount: 1 },
        'Europe PMC': { status: 'success', resultCount: 0 }
      },
      records: [
        { recordId: 'openalex:W1', openAlexId: 'W1', title: 'Study one', url: 'https://example.org/1' },
        { recordId: 'crossref:10.1234/two', title: 'Study two', url: 'https://doi.org/10.1234/two' }
      ]
    }] }
  };
}
test('draft gate requires explicit documented editorial approval and reviewed evidence', () => {
  const candidate = approvedCandidate();
  assert.equal(approvedEvidence(candidate).length, 2);
  candidate.editorialApproval = true;
  assert.deepEqual(approvedEvidence(candidate), []);
  candidate.editorialApproval = { approvedBy: 'editor', approvedAt: 'today', rationale: 'Reviewed' };
  candidate.evidenceDiscovery.status = 'discovery_only';
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('draft gate rejects evidence checks without reviewed records', () => {
  const candidate = approvedCandidate();
  candidate.evidenceDiscovery.checks[0].records = [];
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('draft gate rejects evidence checks without reviewer, rationale or timestamp', () => {
  const candidate = approvedCandidate();
  delete candidate.evidenceDiscovery.checks[0].reviewedAt;
  assert.deepEqual(approvedEvidence(candidate), []);
  candidate.evidenceDiscovery.checks[0].reviewedAt = 'today';
  delete candidate.evidenceDiscovery.checks[0].rationale;
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('draft gate tolerates one failed provider when two independent providers succeed', () => {
  const candidate = approvedCandidate();
  candidate.evidenceDiscovery.checks[0].providers.Crossref = { status: 'error', message: 'HTTP 503' };
  assert.equal(approvedEvidence(candidate).length, 2);
  candidate.evidenceDiscovery.checks[0].providers['Europe PMC'] = { status: 'error', message: 'HTTP 429' };
  assert.deepEqual(approvedEvidence(candidate), []);
});
test('draft gate tolerates a missing third-provider status when two independent providers succeed', () => {
  const candidate = approvedCandidate();
  delete candidate.evidenceDiscovery.checks[0].providers['Europe PMC'];
  assert.equal(approvedEvidence(candidate).length, 2);
});
test('validates article structure and approved source identifiers from any provider', () => {
  const draft = {
    title: 'Una investigación sobre evidencia', dek: 'Qué muestran los estudios y cuáles son sus límites.',
    summary: 'Resumen informativo.', category: 'ciencia',
    sections: [
      { heading: 'Contexto', paragraph: 'A'.repeat(360), source_ids: ['openalex:W1'] },
      { heading: 'Resultados', paragraph: 'B'.repeat(360), source_ids: ['crossref:10.1234/two'] },
      { heading: 'Limitaciones', paragraph: 'C'.repeat(360), source_ids: ['openalex:W1', 'crossref:10.1234/two'] }
    ],
    conclusion: 'Conclusión prudente.'
  };
  const allowed = new Set(['openalex:W1', 'crossref:10.1234/two']);
  const providers = new Map([['openalex:W1', 'OpenAlex'], ['crossref:10.1234/two', 'Crossref']]);
  assert.deepEqual(validateDraft(draft, allowed, providers), []);
  assert.ok(validateDraft(draft, new Set(['openalex:W1'])).some(error => error.includes('no fue aprobado')));
});
test('rejects malformed article drafts and unsupported categories', () => {
  assert.ok(validateDraft({ title: 'Incomplete', category: 'unknown' }, new Set()).length >= 4);
});
test('extracts Workers AI response content', () => {
  assert.equal(extractResponse({ result: { response: '{"title":"CHINT"}' } }), '{"title":"CHINT"}');
});

test('parses JSON wrapped in a Markdown code fence', () => {
  const fence = String.fromCharCode(96).repeat(3);
  assert.deepEqual(parseJsonObject(fence + 'json\n{"title":"CHINT"}\n' + fence), { title: 'CHINT' });
});
test('extracts a complete JSON object from model preamble text', () => {
  assert.deepEqual(parseJsonObject('Resultado:\n{"title":"CHINT","sections":[]}\nFin.'), { title: 'CHINT', sections: [] });
});
test('extracts the chat-completions response when Workers AI returns that shape at the top level', () => {
  assert.equal(extractResponse({ choices: [{ message: { content: '{"title":"CHINT"}' } }] }), '{"title":"CHINT"}');
});
test('records finish reason, token usage and response lengths without logging generated text', () => {
  const details = responseDiagnostics({
    result: {
      choices: [{ finish_reason: 'length', message: { content: 'incomplete', reasoning_content: 'reasoning' } }],
      usage: { prompt_tokens: 1200, completion_tokens: 3000 }
    }
  }, 'incomplete');
  assert.equal(details.finishReason, 'length');
  assert.equal(details.promptTokens, 1200);
  assert.equal(details.completionTokens, 3000);
  assert.equal(details.responseChars, 10);
  assert.equal(details.reasoningChars, 9);
  assert.equal(Object.hasOwn(details, 'content'), false);
});
test('rejects section paragraphs that are too short to form a substantive article', () => {
  const draft = {
    title: 'Una investigación sobre evidencia', dek: 'Qué muestran los estudios y cuáles son sus límites.',
    summary: 'Resumen informativo.', category: 'ciencia',
    sections: [
      { heading: 'Contexto', paragraph: 'A'.repeat(90), source_ids: ['openalex:W1'] },
      { heading: 'Resultados', paragraph: 'B'.repeat(90), source_ids: ['crossref:10.1234/two'] },
      { heading: 'Limitaciones', paragraph: 'C'.repeat(90), source_ids: ['openalex:W1', 'crossref:10.1234/two'] }
    ],
    conclusion: 'Conclusión prudente.'
  };
  assert.ok(validateDraft(draft, new Set(['openalex:W1', 'crossref:10.1234/two'])).some(error => error.includes('350 caracteres')));
});
test('rejects truncated JSON instead of silently accepting it', () => {
  assert.throws(() => parseJsonObject('{"title":"CHINT"'), /objeto JSON completo/);
});

test('selects at least one record per provider before filling the prompt evidence sample', () => {
  const evidence = Array.from({ length: 12 }, (_, index) => ({
    recordId: 'openalex:W' + index,
    provider: 'OpenAlex',
    title: 'OpenAlex study ' + index
  }));
  evidence.push({ recordId: 'crossref:10.1234/test', provider: 'Crossref', title: 'Crossref study' });
  const selected = selectEvidenceForPrompt(evidence, 10);
  assert.equal(selected.length, 10);
  assert.ok(selected.some(record => record.provider === 'OpenAlex'));
  assert.ok(selected.some(record => record.provider === 'Crossref'));
});

test('applies citation repair without changing article text and ignores IDs outside the evidence catalogue', () => {
  const draft = {
    sections: [
      { heading: 'Contexto', paragraph: 'Texto original 1', source_ids: [] },
      { heading: 'Hallazgos', paragraph: 'Texto original 2', source_ids: ['openalex:W1'] },
      { heading: 'Límites', paragraph: 'Texto original 3', source_ids: [] }
    ]
  };
  const repair = {
    sections: [
      { heading: 'Contexto', source_ids: ['openalex:W1', 'invented:id'] },
      { heading: 'Hallazgos', source_ids: ['crossref:10.1234/two'] },
      { heading: 'Límites', source_ids: ['crossref:10.1234/two'] }
    ]
  };
  const result = applyCitationRepair(draft, repair, new Set(['openalex:W1', 'crossref:10.1234/two']));
  assert.deepEqual(result.sections.map(section => section.source_ids), [
    ['openalex:W1'],
    ['openalex:W1', 'crossref:10.1234/two'],
    ['crossref:10.1234/two']
  ]);
  assert.deepEqual(result.sections.map(section => section.paragraph), [
    'Texto original 1', 'Texto original 2', 'Texto original 3'
  ]);
});

test('rejects citation repair if it reorders headings or changes section count', () => {
  const draft = { sections: [{ heading: 'A', paragraph: 'Texto' }, { heading: 'B', paragraph: 'Texto' }] };
  assert.throws(() => applyCitationRepair(draft, { sections: [{ heading: 'B', source_ids: ['id'] }, { heading: 'A', source_ids: ['id'] }] }, new Set(['id'])), /alteró el orden/);
  assert.throws(() => applyCitationRepair(draft, { sections: [{ heading: 'A', source_ids: ['id'] }] }, new Set(['id'])), /una sección por cada sección/);
});

test('citation-only failures can be repaired, but article-content failures cannot', () => {
  assert.equal(hasOnlyCitationErrors(['La sección 0 debe citar fuentes.', 'El borrador debe utilizar al menos dos fuentes bibliográficas distintas.']), true);
  assert.equal(hasOnlyCitationErrors(['La sección 0 debe citar fuentes.', 'La sección 0 necesita un párrafo de al menos 350 caracteres.']), false);
});

test('requires independent providers among the references actually used', () => {
  const draft = {
    title: 'Título', dek: 'Bajada', summary: 'Resumen', category: 'ciencia',
    sections: [
      { heading: 'A', paragraph: 'A'.repeat(360), source_ids: ['openalex:1'] },
      { heading: 'B', paragraph: 'B'.repeat(360), source_ids: ['openalex:2'] },
      { heading: 'C', paragraph: 'C'.repeat(360), source_ids: ['openalex:1', 'openalex:2'] }
    ],
    conclusion: 'Conclusión'
  };
  const allowed = new Set(['openalex:1', 'openalex:2']);
  const providers = new Map([['openalex:1', 'OpenAlex'], ['openalex:2', 'OpenAlex']]);
  assert.ok(validateDraft(draft, allowed, providers).some(error => error.includes('proveedores bibliográficos independientes')));
});

test('blocks unrelated search results before passing references to the article model', () => {
  const candidate = {
    title: 'Knowledge compression and reuse in AI and human contributions to mathematics',
    aiResearch: { research: { summary: 'Modular mathematical knowledge and reusable proof lemmas.' } }
  };
  assert.equal(isRelevantEvidenceRecord(candidate, {
    title: 'La regla de la división de la deuda en el régimen civil',
    abstract: 'La división de la deuda en el derecho de las obligaciones.'
  }), false);
  assert.equal(isRelevantEvidenceRecord(candidate, {
    title: 'Knowledge compression and reuse for formal mathematical proofs',
    abstract: 'Reusable theorem lemmas in mathematical knowledge libraries.'
  }), true);
});


test('exports evidenceProvider for the editorial proposal pipeline', () => {
  assert.equal(evidenceProvider({ provider: 'OpenAlex', recordId: 'openalex:W1' }), 'OpenAlex');
  assert.equal(evidenceProvider({ recordId: 'crossref:10.1234/example' }), 'Crossref');
  assert.equal(evidenceProvider({ recordId: 'europepmc:123456' }), 'Europe PMC');
  assert.equal(evidenceProvider({}), null);
});
