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
- Publicación sin aprobación humana: prohibida. La aprobación se realiza mediante una ejecución manual del workflow `CHINT — Publicar propuestas aprobadas` (`workflow_dispatch`) con ID de propuesta y puntuación editorial de 85–100. No se crean Pull Requests.

## OpenAlex: cobertura multidisciplinaria

OpenAlex es el índice académico central. Para descubrir evidencia de cada afirmación, también consulta Crossref (metadatos DOI multidisciplinarios) y Europe PMC (biomedicina/ciencias de la vida), registrando el proveedor de cada resultado. La coincidencia entre índices no equivale a evidencia independiente ni a verificación factual. El recolector consulta el endpoint `/fields` y rota cuatro de sus campos por ejecución mediante un cursor persistente, sin saltarse disciplinas. Consulta `topics.field.id` para incluir trabajos donde el campo aparece entre los temas asignados, no solo como tema principal. La consulta usa `corpus=all` para incluir también la expansión de datasets y registros de repositorios que no aparece en el corpus principal por defecto. Se rotan ocho campos y se priorizan en cada ejecución campos de ciencias ambientales, ciencias biológicas/agropecuarias, bioquímica/genética, ciencias sociales, humanidades y ciencias físicas. Para cada campo obtiene trabajos recientes y conserva, cuando están disponibles:

- Título, fecha, tipo de trabajo y DOI.
- Autores e instituciones afiliadas.
- Revista/repositorio o fuente primaria.
- Resumen reconstruido desde `abstract_inverted_index`.
- Temas, subcampo, campo y dominio.
- Conteo de citas y referencias bibliográficas enlazadas.
- Indicadores y URL de acceso abierto.

La rotación consulta hasta ocho campos por ejecución, más los campos prioritarios para disciplinas subrepresentadas, y obtiene hasta 100 trabajos por campo. La ventana de descubrimiento es móvil de 30 días. La clasificación utiliza título, resumen y metadatos del campo, subcampo y dominio para asignar las categorías editoriales, incluida Naturaleza. La rotación es una estrategia de cobertura, no una garantía de que cada disciplina publique novedades en cada ciclo. La ampliación del corpus incrementa el volumen de resultados y debe observarse durante las pruebas para ajustar el límite de resultados por campo. OpenAlex aporta metadatos y enlaces; no garantiza el texto completo de cada publicación. Se conservan RSS adicionales para medios, tecnología y fuentes oficiales, áreas que no equivalen a literatura académica.

## Flujo

1. Descubrimiento: OpenAlex multidisciplinario + RSS complementarios.
2. Normalización: fechas, DOI, autores, instituciones, temas y enlaces.
3. Deduplicación: identificador OpenAlex, DOI o URL normalizada.
4. Priorización: heurística de triage; no representa verificación factual.
5. Retención y priorización: la bandeja conserva hasta 1.200 candidatos, con un máximo de 300 por categoría y selección round-robin para impedir que una fuente de alto volumen monopolice el cupo. Los candidatos recientes que quedan fuera se liberan para que los feeds móviles puedan recuperarlos en ciclos posteriores. La clasificación usa primero el campo académico o la categoría de una fuente especializada y luego el título/resumen.
6. Descubrimiento de evidencia: procesa hasta ocho briefs por ciclo y consulta hasta tres afirmaciones por brief en OpenAlex, Crossref y Europe PMC. Registra proveedor, DOI, autores, revista/fuente, fecha, resumen disponible y enlace. Una coincidencia bibliográfica no verifica ni refuta una afirmación.
7. Filtro de elegibilidad: exige una fuente habilitada, fecha de publicación dentro de los últimos treinta días y no futura, al menos dos proveedores bibliográficos operativos por consulta y registros rastreables. Los resultados se presentan como descubrimiento, no como verificación.
8. Redacción y propuesta: genera hasta cuatro borradores en español en dos modalidades explícitas. `multi_source_analysis` requiere al menos dos referencias externas pertinentes de proveedores distintos. `primary_source_explainer` resume y contextualiza un único trabajo original cuando los índices externos no aportan referencias pertinentes; solo cita la fuente primaria y no afirma corroboración independiente. Las propuestas se guardan directamente en `main`, dentro de `editorial/proposals/`, y quedan pendientes de revisión humana.
9. Revisión y publicación: una persona revisa la propuesta, abre las fuentes originales, comprueba afirmaciones, citas y limitaciones, y decide si merece publicarse. La publicación se solicita ejecutando manualmente `CHINT — Publicar propuestas aprobadas`, indicando `proposal_id` y una puntuación editorial entera entre 85 y 100. El workflow registra el usuario de GitHub y la fecha, valida pruebas y contenido, y solo entonces incorpora el artículo a `content/articles.json` con `status: published`; `js/blog.js` muestra únicamente artículos publicados.

## Equilibrio multidisciplinario\n\nEl catálogo editorial incluye Inteligencia artificial, Ciencia, Tecnología, Biotecnología, Humanidad, Naturaleza y Futuro. La categoría Naturaleza agrupa biodiversidad, ecología, conservación, ecosistemas, zoología, botánica y ciencias ambientales. La clasificación prioriza los metadatos disciplinares y las fuentes especializadas para evitar que una mención incidental a IA cambie la categoría de una investigación ambiental. La retención de candidatos aplica un cupo por categoría; la selección de briefs, la búsqueda de evidencia y la redacción consideran además el número de artículos publicados y de borradores/propuestas pendientes por categoría. La selección favorece las áreas menos representadas; no fuerza publicaciones ni relaja los controles de calidad, pertinencia bibliográfica o revisión humana. La interfaz del blog carga las categorías desde `content/categories.json` y ofrece accesos directos para las siete áreas.\n\n## Cloudflare Workers AI

El workflow espera dos secretos de GitHub Actions: `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN`. El token debe tener permisos mínimos de Workers AI. El modelo utilizado por las ejecuciones actuales es `@cf/google/gemma-4-26b-a4b-it`, configurable mediante `CLOUDFLARE_AI_MODEL`.

El consumo real de Neurons depende del modelo y del tamaño de entrada/salida. El workflow limita la investigación a ocho candidatos, la verificación bibliográfica a ocho briefs y la redacción a cuatro borradores por ciclo. Esto no garantiza que la cuota diaria nunca se agote; si Cloudflare devuelve un error de cuota, se registra y se detiene el análisis de esa ejecución. No se activa facturación de APIs comerciales.

## Próximas etapas

- Probar la recopilación real, validar disponibilidad de cada feed RSS y revisar errores/duplicados.\n- Medir la distribución de candidatos, briefs, borradores y propuestas por categoría para comprobar que la selección equilibrada funciona con datos reales.
- Ejecutar la nueva etapa de descubrimiento de evidencia y revisar relevancia de resultados, DOI y trazabilidad.
- Configurar los secretos Cloudflare por parte del propietario.
- Mantener revisión humana de los documentos originales, incorporar fuentes primarias oficiales y contrastar resultados contradictorios; la búsqueda bibliográfica automática sigue siendo solo descubrimiento.
- Añadir un presupuesto/contador preventivo basado en consumo real de Neurons.
- Revisar manualmente los borradores generados antes de cualquier publicación.
- Mantener la publicación exclusivamente bajo aprobación humana manual; no existe publicación automática.


## Limpieza de registros futuros

Las fuentes externas pueden devolver fechas futuras o inconsistentes. El recolector rechaza esos registros nuevos y también elimina de la bandeja los candidatos futuros que hayan quedado guardados en ejecuciones anteriores, liberando sus identificadores de estado para que no bloqueen el análisis de publicaciones recientes.
