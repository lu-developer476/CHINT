# CHINT — Prueba controlada de proveedores

## Smoke test bibliográfico

El comando `npm run smoke:providers` ejecuta una consulta de solo lectura contra OpenAlex, Crossref y Europe PMC. No modifica la bandeja, no guarda candidatos y no necesita credenciales de Cloudflare.

La consulta predeterminada es `machine learning healthcare systematic review`. Puede cambiarse con `CHINT_SMOKE_QUERY`, limitada a 300 caracteres. Cada proveedor devuelve como máximo cinco registros. El informe registra estado HTTP lógico, resultados, duración y coincidencias DOI eliminadas por deduplicación.

El smoke test falla si algún proveedor no responde correctamente o si falta su estado. Si los tres responden pero no hay resultados, informa la condición sin confundirla con un error técnico. La evaluación de la afirmación permanece siempre en `pending`.

## Ejecución

En un entorno local con Node.js 20 o superior:

    npm ci
    npm test
    npm run smoke:providers

En GitHub Actions, el paso está limitado a ejecuciones manuales (`workflow_dispatch`); no añade tres llamadas externas a cada ciclo programado. Una vez que el workflow esté disponible en la rama predeterminada, se puede ejecutar manualmente seleccionando la rama de trabajo. No habilita publicación y no consume Neurons.

## Qué demuestra y qué no

- Demuestra que los endpoints responden, que los formatos esperados se pueden leer y que el adaptador normaliza resultados.
- Mide la duración y el volumen devuelto para una consulta acotada.
- No demuestra que los índices cubran toda la literatura, que los resultados sean independientes ni que una afirmación sea verdadera.
- No mide el consumo de Cloudflare Workers AI; para eso se necesita ejecutar el paso de IA con credenciales configuradas y consultar el uso real de la cuenta.

## Seguridad y presupuesto

El test no envía credenciales, no realiza escrituras y no usa servicios pagos. Son tres solicitudes externas por ejecución, con un máximo de cinco registros por proveedor. No se ejecuta en cada cron.
