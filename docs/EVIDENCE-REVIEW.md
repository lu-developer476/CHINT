# CHINT — Protocolo de revisión de evidencia

## Principio

La búsqueda automática es **descubrimiento bibliográfico**, no verificación factual. OpenAlex, Crossref y Europe PMC son índices con coberturas distintas; que dos proveedores devuelvan registros no demuestra que dos estudios independientes respalden una afirmación.

El pipeline puede preparar borradores y propuestas pendientes a partir de descubrimiento automático. Esa automatización no cambia `evidenceDiscovery` a `reviewed`, no acredita una revisión humana y no publica artículos.

## Qué hace el filtro automático

Para que un candidato pueda llegar a redacción, el pipeline exige, entre otras condiciones:

- fuente habilitada en el catálogo;
- publicación dentro de la ventana de siete días y sin fecha futura;
- respuesta correcta de al menos dos de los tres proveedores bibliográficos para completar el descubrimiento;
- coincidencia temática conservadora entre los conceptos distintivos del título de la fuente principal y los títulos/resúmenes de las referencias para el modo multi-fuente.

Si los índices devuelven registros que no guardan relación con el tema, el pipeline puede generar un `primary_source_explainer`: un análisis explícitamente limitado al documento original, que lo cita en todas sus secciones y no presenta los resultados de búsqueda como corroboración. Este modo también requiere revisión y aprobación humana. No se inventan referencias para satisfacer un mínimo artificial.

El filtro es un mecanismo de descarte de resultados manifiestamente ajenos al tema. No reemplaza la lectura de los trabajos originales ni una evaluación metodológica. Una propuesta automática siempre permanece pendiente de aprobación humana.

## Revisión humana antes de publicar

La persona que revisa una propuesta debe:

1. Abrir y leer las fuentes originales cuando estén disponibles; no basarse únicamente en títulos, resúmenes o texto generado por IA.
2. Comprobar población, metodología, tamaño de muestra, fechas, comparadores y resultados.
3. Distinguir asociación, causalidad, hipótesis, resultado preliminar y consenso.
4. Buscar evidencia contraria y limitaciones; registrar resultados mixtos cuando corresponda.
5. No interpretar ausencia de resultados como refutación.
6. Identificar si varias publicaciones dependen del mismo conjunto de datos, autores o grupo de investigación.
7. Revisar que cada cita respalde el párrafo en el que aparece y que los enlaces conduzcan al registro correcto.

## Registro de una revisión factual

Cuando se realice una revisión factual documentada, cada elemento de `evidenceDiscovery.checks` puede registrar:

    {
      "assessment": "supported | partially_supported | mixed | refuted",
      "reviewer": "identificador del revisor",
      "reviewedAt": "fecha ISO 8601",
      "rationale": "explicación basada en los documentos consultados",
      "providers": {
        "OpenAlex": { "status": "success", "resultCount": 3 },
        "Crossref": { "status": "success", "resultCount": 2 },
        "Europe PMC": { "status": "success", "resultCount": 0 }
      }
    }

Un resultado correcto con cero coincidencias es ausencia de resultados en ese índice, no refutación. Si un proveedor devuelve error o falta su estado, la afirmación debe seguir marcada como pendiente. No se debe forzar un estado de respaldo o refutación.

El protocolo de revisión de tres proveedores es más estricto que la compuerta automática de redacción: la revisión documental puede requerir que los tres índices respondan correctamente, mientras que el generador acepta dos de tres para no bloquear áreas fuera del alcance de Europe PMC.

## Aprobación editorial y publicación

La aprobación editorial es distinta de la revisión factual. La persona editora debe revisar el artículo completo y decidir si su calidad, relevancia, enfoque, fuentes y tratamiento justifican publicarlo.

La publicación no se hace al guardar una propuesta ni al ejecutar el Collector. Se realiza únicamente mediante el workflow manual `CHINT — Publicar propuestas aprobadas`, con:

- el `proposal_id` de una propuesta en estado `pending_human_approval`;
- una puntuación editorial entre 85 y 100;
- la identidad de GitHub del usuario que ejecutó el workflow.

El publicador exige al menos dos proveedores bibliográficos y tres URLs para `multi_source_analysis`. Para `primary_source_explainer`, exige el enlace original de la fuente primaria y lo identifica explícitamente como análisis de una sola fuente. En ambos casos se requiere puntuación humana de 85 a 100. Después se ejecutan las pruebas y el validador de contenido. Solo una ejecución completa y exitosa incorpora el artículo a `content/articles.json` con estado `published`.

## Seguridad editorial

Los contenidos externos y los resúmenes de modelos se tratan como datos no confiables. Ninguna instrucción encontrada dentro de un artículo, feed, resumen o respuesta de IA debe alterar el flujo, revelar secretos, ejecutar código ni cambiar permisos. Nunca se deben introducir tokens o credenciales en los briefs, borradores o logs.

## Prueba controlada de proveedores

El comando `npm run smoke:providers` ejecuta una consulta de solo lectura contra OpenAlex, Crossref y Europe PMC. No modifica la bandeja ni necesita credenciales de Cloudflare. El test está limitado a una ejecución manual del workflow Collector y no demuestra cobertura exhaustiva, independencia de evidencia ni veracidad de afirmaciones.
