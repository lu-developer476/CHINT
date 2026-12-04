# CHINT — Configurar Cloudflare Workers AI

CHINT usa Workers AI únicamente para crear un brief interno de investigación sobre un candidato y, después de una revisión factual y aprobación editorial humanas, generar un borrador privado. No publica automáticamente.

## Modelo configurado

Modelo predeterminado: `@cf/google/gemma-4-26b-a4b-it`.

Se eligió porque está disponible en el catálogo vigente de Workers AI, admite instrucciones multilingües, tiene una ventana de contexto de 256.000 tokens y soporte de salida estructurada. El modelo anterior `@cf/meta/llama-3.1-8b-instruct` se retiró del servicio el 20 de noviembre de 2026.

## Crear credenciales

1. Entrá al panel de Cloudflare y abrí **Workers AI**.
2. Elegí **Use REST API**.
3. Usá **Create a Workers AI API Token**. Si creás el token manualmente, otorgale permisos de cuenta **Workers AI - Read** y **Workers AI - Edit**, limitados a la cuenta que usará CHINT.
4. Copiá el token y el **Account ID**. El token es un secreto; no lo pegues en conversaciones ni lo guardes en el repositorio.

Guía oficial: https://developers.cloudflare.com/workers-ai/get-started/rest-api/

## Guardar los secretos en GitHub

En el repositorio, abrí **Settings → Secrets and variables → Actions → New repository secret** y creá exactamente estos dos secretos:

- `CLOUDFLARE_ACCOUNT_ID`: el identificador de la cuenta Cloudflare.
- `CLOUDFLARE_API_TOKEN`: el token creado para Workers AI.

No se necesita agregar una tarjeta ni contratar un plan pago para probar el modelo dentro de la cuota gratuita.

## Costos y límites

Workers AI incluye 10.000 Neurons gratuitos por día en el plan Free. El consumo depende del modelo y de los tokens de entrada y salida. Para el modelo configurado, la tabla vigente indica 9.091 Neurons por millón de tokens de entrada y 27.273 Neurons por millón de tokens de salida.

Los límites se reinician a las 00:00 UTC. En el plan Free, al superar la cuota las solicitudes fallan; para consumir más se requiere pasar al plan Workers Paid. CHINT no debe actualizar ni contratar planes pagos de forma automática.

Panel de consumo: https://dash.cloudflare.com/

Precios oficiales: https://developers.cloudflare.com/workers-ai/platform/pricing/

## Prueba inicial desde GitHub

Después de guardar ambos secretos, no hace falta trabajar en local ni fusionar el PR para probar la conexión:

1. Abrí **Actions → CHINT — Integración real**.
2. Entrá en la última ejecución correcta del workflow y seleccioná **Re-run all jobs**.
3. En ese segundo intento se ejecutará el paso **Probar Workers AI al volver a ejecutar manualmente**, que analiza como máximo un candidato de la bandeja. El primer intento lo omite deliberadamente para que las ejecuciones normales de CI no consuman Neurons.
4. Revisá el artifact de esa ejecución: contiene la bandeja con el brief generado, si había un candidato apto.
5. Revisá el consumo de Neurons en el panel de Workers AI.

El paso de prueba no publica ni hace commit de contenido. Si faltan secretos o no hay candidatos nuevos, lo informa y no bloquea la integración.

La ejecución programada cada tres horas solo se activará cuando el workflow esté en la rama predeterminada. Fusionar el PR es una decisión separada y no se realiza automáticamente.

El workflow procesa como máximo un candidato por ciclo programado de tres horas. La generación de borradores permanece bloqueada hasta que exista revisión factual documentada y aprobación editorial explícita. Los borradores quedan privados en el repositorio y nunca se publican automáticamente.

## Endpoint utilizado

`POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/{MODEL}`

Autenticación mediante `Authorization: Bearer <API_TOKEN>`. El código obtiene ambos valores exclusivamente desde secretos de GitHub Actions.
