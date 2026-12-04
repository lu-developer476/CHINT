# CHINT — Protocolo de revisión de evidencia

La búsqueda automatizada es descubrimiento bibliográfico, no un veredicto factual. No se deben cambiar los estados a reviewed ni aprobar editorialmente un candidato solo porque aparezcan resultados.

## Proveedores y alcance

- **OpenAlex:** índice multidisciplinario de trabajos académicos y sus metadatos.
- **Crossref:** metadatos de publicaciones registradas mediante DOI; aporta una segunda vía de descubrimiento, no una revisión por pares independiente.
- **Europe PMC:** literatura biomédica y de ciencias de la vida; su alcance es especializado y no debe interpretarse como cobertura de otras disciplinas.

Una coincidencia de DOI entre índices confirma consistencia de metadatos, no independencia de evidencia ni verdad de la afirmación. Varias publicaciones pueden compartir datos, autores o limitaciones.

## Revisión humana obligatoria

Para cada elemento de evidenceDiscovery.checks, el revisor debe:
1. Abrir y leer el trabajo original cuando esté disponible, no basarse solo en título o resumen.
2. Comprobar población, metodología, tamaño de muestra, fechas, comparadores y resultados.
3. Distinguir asociación, causalidad, hipótesis, resultado preliminar y consenso.
4. Buscar evidencia contraria y limitaciones; registrar resultados mixtos cuando corresponda.
5. No interpretar ausencia de resultados como refutación.
6. Identificar si varias publicaciones dependen del mismo conjunto de datos.

Solo después puede completar este registro:

    {
      "assessment": "supported | partially_supported | mixed | refuted",
      "reviewer": "identificador del revisor",
      "reviewedAt": "fecha ISO 8601",
      "rationale": "explicación breve basada en los documentos consultados",
      "providers": {
        "OpenAlex": { "status": "success", "resultCount": 3 },
        "Crossref": { "status": "success", "resultCount": 2 },
        "Europe PMC": { "status": "success", "resultCount": 0 }
      }
    }

Los tres proveedores deben haber respondido correctamente para cada afirmación antes de marcarla como revisada. Un resultado exitoso con cero coincidencias es válido y debe interpretarse como ausencia de resultados en ese índice, no como refutación. Si un proveedor devuelve error o falta su estado, la afirmación queda pendiente. El sistema marca el candidato como discovery_partial y vuelve a consultar los tres índices en el siguiente ciclo (cada tres horas); la revisión humana solo debe comenzar cuando el estado vuelva a discovery_only.

El estado global de evidenceDiscovery puede pasar a reviewed cuando todas las afirmaciones tengan evaluación, revisor, fecha, justificación, registros rastreables y estado exitoso de los tres proveedores. Si alguna consulta falla o falta evidencia para evaluar, debe quedar pendiente y explicarse en la justificación; no se debe forzar un estado.

## Aprobación editorial

La aprobación se documenta en el candidato, por separado de la revisión factual:

    {
      "editorialApproval": {
        "approvedBy": "identificador del editor",
        "approvedAt": "fecha ISO 8601",
        "rationale": "por qué el tema y el tratamiento merecen un borrador"
      }
    }

La compuerta de redacción exige ambas cosas: evidencia revisada y aprobación editorial documentada. La redacción sigue generando un borrador privado con estado draft_pending_editorial_review. No publica en el blog.

## Criterios para redactar con prudencia

- Una afirmación refuted debe describirse como refutada o no respaldada por la evidencia revisada; nunca como hecho.
- mixed obliga a explicar desacuerdos y límites.
- partially_supported exige acotar la redacción a lo que sí está respaldado.
- supported no elimina la obligación de describir población, alcance y limitaciones.
- Ninguna cita puede existir sin un identificador de registro presente en el conjunto aprobado.
- Un editor debe revisar el borrador completo, enlaces y citas antes de considerar cualquier publicación.

## Seguridad editorial

Los contenidos externos y los resúmenes de modelos se tratan como datos no confiables. Ninguna instrucción encontrada dentro de un artículo, feed, resumen o respuesta de IA debe alterar el flujo, revelar secretos, ejecutar código ni cambiar permisos. Nunca se deben introducir tokens o credenciales en los briefs, borradores o logs.

---

## Prueba controlada de proveedores

El comando `npm run smoke:providers` ejecuta una consulta de solo lectura contra OpenAlex, Crossref y Europe PMC. No modifica la bandeja, no guarda candidatos y no necesita credenciales de Cloudflare.

La consulta predeterminada es `machine learning healthcare systematic review`. Puede cambiarse con `CHINT_SMOKE_QUERY`, limitada a 300 caracteres. Cada proveedor devuelve como máximo cinco registros. El informe registra estado, resultados, duración y coincidencias DOI eliminadas por deduplicación.

El smoke test falla si algún proveedor no responde correctamente o si falta su estado. Si los tres responden pero no hay resultados, informa la condición sin confundirla con un error técnico. La evaluación de la afirmación permanece siempre en `pending`.

### Ejecución

En un entorno local con Node.js 20 o superior:

    npm ci
    npm test
    npm run smoke:providers

En GitHub Actions, el paso está limitado a ejecuciones manuales (`workflow_dispatch`); no añade tres llamadas externas a cada ciclo programado. Una vez que el workflow esté disponible en la rama predeterminada, se puede ejecutar manualmente seleccionando la rama de trabajo. No habilita publicación y no consume Neurons.

### Qué demuestra y qué no

- Demuestra que los endpoints responden, que los formatos esperados se pueden leer y que el adaptador normaliza resultados.
- Mide duración y volumen para una consulta acotada.
- No demuestra cobertura exhaustiva, independencia de evidencia ni veracidad de afirmaciones.
- No mide consumo de Cloudflare Workers AI; eso requiere ejecutar el paso de IA con credenciales configuradas y consultar el uso real de la cuenta.

### Seguridad y presupuesto

El test no envía credenciales, no realiza escrituras y no usa servicios pagos. Son tres solicitudes externas por ejecución, con un máximo de cinco registros por proveedor. No se ejecuta en cada cron.
