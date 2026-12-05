# CHINT — Arquitectura editorial

## Objetivo

Blog dinámico y flujo editorial autónomo en español, conservando las cinco páginas HTML originales.

## Decisiones

- Autonomía: automática.
- Frecuencia: cada tres horas.
- Profundidad de investigación: deep, con selección de candidatos y análisis por etapas.
- Idioma: español.
- Fuente académica central: OpenAlex.
- IA: Cloudflare Workers AI, dentro de la cuota gratuita disponible.
- Presupuesto de APIs comerciales: US$0.
- Publicación sin aprobación humana: prohibida. La automatización solo incorpora un artículo al blog después de una aprobación editorial explícita, documentada y fusionada en GitHub.

## OpenAlex: cobertura multidisciplinaria

OpenAlex es el índice académico central. Para descubrir evidencia de cada afirmación, también consulta Crossref (metadatos DOI multidisciplinarios) y Europe PMC (biomedicina/ciencias de la vida), registrando el proveedor de cada resultado. La coincidencia entre índices no equivale a evidencia independiente ni a verificación factual. El recolector consulta el endpoint `/fields` y rota cuatro de sus campos por ejecución mediante un cursor persistente, sin saltarse disciplinas. Consulta `topics.field.id` para incluir trabajos donde el campo aparece entre los temas asignados, no solo como tema principal. La consulta usa `corpus=all` para incluir también la expansión de datasets y registros de repositorios que no aparece en el corpus principal por defecto. Con 26 campos y una ejecución cada tres horas, recorre el conjunto completo en aproximadamente siete ejecuciones (21 horas). Para cada campo obtiene trabajos recientes y conserva, cuando están disponibles:

- Título, fecha, tipo de trabajo y DOI.
- Autores e instituciones afiliadas.
- Revista/repositorio o fuente primaria.
- Resumen reconstruido desde `abstract_inverted_index`.
- Temas, subcampo, campo y dominio.
- Conteo de citas y referencias bibliográficas enlazadas.
- Indicadores y URL de acceso abierto.

La rotación es una estrategia de cobertura, no una garantía de que cada disciplina publique novedades en cada ciclo. La ampliación del corpus incrementa el volumen de resultados y debe observarse durante las pruebas para ajustar el límite de resultados por campo. OpenAlex aporta metadatos y enlaces; no garantiza el texto completo de cada publicación. Se conservan RSS adicionales para medios, tecnología y fuentes oficiales, áreas que no equivalen a literatura académica.

## Flujo

1. Descubrimiento: OpenAlex multidisciplinario + RSS complementarios.
2. Normalización: fechas, DOI, autores, instituciones, temas y enlaces.
3. Deduplicación: identificador OpenAlex, DOI o URL normalizada.
4. Priorización: heurística de triage; no representa verificación factual.
5. Investigación IA: Cloudflare Workers AI prepara un brief estructurado, identifica preguntas, afirmaciones a verificar y limitaciones. Por defecto analiza un candidato por ciclo.
6. Descubrimiento de evidencia: busca literatura relacionada para hasta tres afirmaciones por brief en OpenAlex, Crossref y Europe PMC; guarda proveedor, DOI, autores, revista/fuente, fecha, resumen disponible y enlace. Los resultados quedan pendientes de evaluación: una coincidencia bibliográfica no verifica ni refuta una afirmación.
7. Propuesta editorial: cuando un candidato supera el filtro automático (fuente identificable, material de origen suficiente, actualidad, afinidad temática, prioridad mínima y brief IA sin confianza baja), `create-editorial-proposals.js` genera un artículo completo preliminar en español. Se guarda en `content/proposals/` y el workflow abre un Pull Request editorial. El borrador se basa en el resumen o extracto disponible y declara expresamente que todavía no está verificado.
8. Revisión humana: el editor abre la fuente original, contrasta afirmaciones, revisa limitaciones y evidencia contraria, amplía la bibliografía a dos o más fuentes, corrige el texto y completa el checklist del JSON de propuesta.
9. Publicación aprobada: solo se publica si el editor establece `editorialApproval.approved: true`, identifica responsable, fecha y fundamento, completa todos los puntos del checklist y asigna `editorialScore` entre 85 y 100. Al fusionar ese cambio en `main`, `chint-publish-approved.yml` valida el artículo, lo agrega a `content/articles.json` con `status: published` y el blog dinámico lo muestra. Una propuesta sin aprobación o incompleta permanece fuera del sitio.

## Cloudflare Workers AI

El workflow espera dos secretos de GitHub Actions: `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN`. El token debe tener permisos mínimos de Workers AI. El modelo inicial es configurable mediante `CLOUDFLARE_AI_MODEL`; se propone `@cf/meta/llama-3.1-8b-instruct`.

El consumo real de Neurons depende del modelo y del tamaño de entrada/salida. El workflow limita el análisis a un candidato por ciclo y a 650 tokens de salida como punto de partida. Esto no garantiza que la cuota diaria nunca se agote; si Cloudflare devuelve un error de cuota, se registra y se detiene el análisis de esa ejecución. No se activa facturación de APIs comerciales.

## Próximas etapas

- Probar la recopilación real y revisar errores/duplicados.
- Ejecutar la nueva etapa de descubrimiento de evidencia y revisar relevancia de resultados, DOI y trazabilidad.
- Configurar los secretos Cloudflare por parte del propietario.
- Mantener revisión humana de los documentos originales, incorporar fuentes primarias oficiales y contrastar resultados contradictorios; la búsqueda bibliográfica automática sigue siendo solo descubrimiento.
- Añadir un presupuesto/contador preventivo basado en consumo real de Neurons.
- Revisar manualmente los borradores generados antes de cualquier publicación.
- Ejecutar simulaciones antes de habilitar publicación automática.


## Pull Requests y notificaciones

El workflow de recopilación mantiene un único Pull Request editorial agrupado mientras esté abierto y añade allí cada nueva propuesta que supera el filtro. GitHub notifica al propietario al crearse y actualizarse el PR según sus preferencias de notificación. El PR contiene los artículos completos, sus candidatos y fuentes, los briefs de investigación, los criterios superados y las listas de revisión pendientes. El PR no es una publicación: fusionarlo sin completar la aprobación explícita no incorpora los artículos al blog.

El flujo no utiliza APIs comerciales pagas. La generación usa la integración existente con Cloudflare Workers AI y continúa limitada a un candidato por ciclo.

Para habilitar la publicación, el editor debe completar en cada propuesta:

- Los cinco campos de `editorialChecklist` en `true`.
- Al menos dos fuentes válidas en `article.sources`.
- Un objeto `editorialApproval` con `approved: true`, `approvedBy`, `approvedAt`, `rationale` y `editorialScore` entre 85 y 100.

Ejemplo de aprobación:

```json
{
  "editorialApproval": {
    "approved": true,
    "approvedBy": "Editor responsable",
    "approvedAt": "2026-12-05T12:00:00.000Z",
    "rationale": "Fuente original y bibliografía contrastadas; texto y limitaciones revisados.",
    "editorialScore": 92
  }
}
```

El PR editorial debe fusionarse después de completar estos campos. Si falta alguno, el workflow de publicación deja la propuesta fuera de `content/articles.json` y, por tanto, fuera del sitio público.
