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
- Publicación automática: desactivada hasta completar pruebas editoriales y de extremo a extremo.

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
7. Redacción: genera borradores en español solo si existe aprobación editorial explícita, la etapa de evidencia está marcada como revisada y todas las afirmaciones tienen evaluación, revisor, fecha y justificación documentada; además exige aprobación editorial con responsable, fecha y fundamento. Cada sección debe citar IDs de registros aprobados; los borradores quedan en `content/drafts.json` con estado `draft_pending_editorial_review`.
8. Validación y publicación: los borradores no se publican ni se incorporan automáticamente al blog. La validación editorial final y publicación siguen desactivadas hasta completar pruebas.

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
