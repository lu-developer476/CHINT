# CHINT — Configurar Cloudflare Workers AI

## Uso actual dentro de CHINT

Workers AI se utiliza para dos tareas internas:

1. Preparar un brief de investigación a partir del título, resumen y metadatos de un candidato.
2. Redactar un borrador cuando la búsqueda bibliográfica supera los filtros automáticos de recencia, disponibilidad de proveedores y pertinencia temática.

La segunda etapa puede generar propuestas sin una revisión factual humana previa. Eso no significa que las fuentes estén verificadas: los resultados de OpenAlex, Crossref y Europe PMC son pistas bibliográficas. Los borradores quedan privados en `content/drafts.json` y las propuestas en `editorial/proposals/`, con estado pendiente de revisión humana.

**La publicación nunca es automática.** Solo se publica mediante el workflow manual `CHINT — Publicar propuestas aprobadas`, después de revisar la propuesta y asignarle una puntuación editorial de 85 a 100. El workflow registra la identidad de GitHub del usuario que lo ejecuta, valida el artículo y recién entonces lo agrega a `content/articles.json`.

El Collector programado corre cada tres horas. Sus límites actuales son:
- Hasta 3 candidatos para briefs de investigación por ciclo.
- Hasta 3 candidatos para descubrimiento bibliográfico por ciclo.
- Hasta 2 borradores por ciclo.

Estos límites son topes de procesamiento por ejecución, no una promesa de que cada candidato de la bandeja llegue a convertirse en propuesta.

## Modelo configurado

Modelo actual: `@cf/google/gemma-4-26b-a4b-it`.

La ficha de Cloudflare indica una ventana de contexto de 256.000 tokens. El modelo aparece disponible en Workers AI y en el plan Free. El endpoint se configura mediante `CLOUDFLARE_AI_MODEL`; tanto el brief como la redacción usan la misma selección, salvo que el workflow sobrescriba la variable.

## Crear credenciales

1. Entrá al panel de Cloudflare y abrí **Workers AI**.
2. Elegí **Use REST API**.
3. Creá un token de Workers AI con los permisos mínimos que requiera la cuenta y limitados a la cuenta que usará CHINT.
4. Copiá el token y el **Account ID**. El token es un secreto: no lo pegues en conversaciones ni lo guardes en el repositorio.

Guía oficial: https://developers.cloudflare.com/workers-ai/get-started/rest-api/

## Guardar los secretos en GitHub

En el repositorio, abrí **Settings → Secrets and variables → Actions → New repository secret** y creá exactamente estos dos secretos:

- `CLOUDFLARE_ACCOUNT_ID`: el identificador de la cuenta Cloudflare.
- `CLOUDFLARE_API_TOKEN`: el token creado para Workers AI.

El código solo lee las credenciales desde secretos de GitHub Actions. No deben escribirse en los archivos JSON ni en los logs.

## Costos y límites

La documentación actual de Cloudflare indica una asignación gratuita de **10.000 Neurons por día** para Workers AI. El consumo del modelo `@cf/google/gemma-4-26b-a4b-it` se expresa en la tabla del modelo como aproximadamente 9.091 Neurons por millón de tokens de entrada y 27.273 por millón de tokens de salida. Cloudflare informa que las cuotas se reinician a las 00:00 UTC.

En el plan Free, al superar la asignación diaria las solicitudes dejan de ejecutarse; no se debe asumir que el exceso se procesa gratuitamente. En el plan Workers Paid, el consumo que supera la asignación gratuita se factura según la tarifa vigente. CHINT no modifica ni contrata planes pagos automáticamente.

Antes de aumentar los topes de candidatos, hay que revisar el uso real de Neurons y los tiempos de cada etapa. No se debe elevar el volumen de procesamiento a ciegas.

Panel de consumo: https://dash.cloudflare.com/

Precios oficiales: https://developers.cloudflare.com/workers-ai/platform/pricing/

Ficha del modelo: https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/

## Prueba de integración desde GitHub

El workflow `CHINT — Integración real` permite comprobar proveedores y, en un segundo intento, Workers AI:

1. Abrí **Actions → CHINT — Integración real** y ejecutá **Run workflow**.
2. La primera ejecución prueba CI, validación, proveedores bibliográficos y recopilación. El paso de Workers AI se omite deliberadamente en el primer intento.
3. Cuando termine, elegí **Re-run all jobs**. En el segundo intento (`github.run_attempt > 1`) se ejecuta Workers AI con un máximo de un candidato y un límite de salida de 900 tokens.
4. Revisá el artifact `chint-integration-results-...`, que contiene la bandeja y el estado de recopilación de esa ejecución.
5. Consultá el panel de Cloudflare para revisar el consumo real.

La prueba de integración no publica artículos ni hace commit de la bandeja. Si faltan secretos o no hay candidatos nuevos aptos, lo informa.

## Endpoint utilizado

`POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/{MODEL}`

Autenticación mediante `Authorization: Bearer <API_TOKEN>`. Los valores se obtienen exclusivamente desde secretos de GitHub Actions.
