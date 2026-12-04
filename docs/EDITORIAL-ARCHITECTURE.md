# CHINT — Arquitectura editorial

## Objetivo

Incorporar un blog dinámico al sitio estático actual sin eliminar ni reemplazar las cinco páginas HTML existentes:

- `index.html`
- `pages/assessment.html`
- `pages/bibliography.html`
- `pages/contact.html`
- `pages/gallery.html`

El blog consume datos estructurados desde `content/articles.json` y `content/categories.json`. La interfaz no necesita editarse para incorporar nuevos artículos compatibles con el esquema.

## Decisiones editoriales

- Idioma de publicación: español.
- Recopilación planificada: cada 3 horas.
- Extensión objetivo: 1.200–2.000 palabras, ajustada a la evidencia disponible.
- Fuentes: científicas, oficiales, tecnológicas, medios y académicas.
- Publicación: automática únicamente tras superar validaciones obligatorias.
- Categorías: inteligencia artificial, ciencia, tecnología, biotecnología, humanidad y futuro.

## Componentes

1. **Recolector:** obtiene metadatos y documentos desde RSS y APIs autorizadas.
2. **Normalizador:** unifica fechas, URL, autores, títulos y tipos de fuente.
3. **Deduplicador:** evita procesar repetidamente la misma noticia o investigación.
4. **Investigador:** contrasta las afirmaciones con documentos originales y fuentes independientes.
5. **Redactor:** produce artículos originales en español con referencias.
6. **Validador:** comprueba fuentes, enlaces, coherencia, originalidad, seguridad y política editorial.
7. **Publicador:** incorpora solo artículos aprobados al repositorio.
8. **Despliegue:** Netlify publica los cambios desde la rama configurada.

## Modelo de artículo (schemaVersion 1)

Cada elemento de `articles.json` deberá incluir:

- `id`: identificador estable.
- `slug`: identificador URL único.
- `title`: título.
- `excerpt`: bajada.
- `category`: slug de una categoría existente.
- `tags`: lista de etiquetas.
- `publishedAt`: fecha ISO 8601.
- `status`: `draft`, `published` o `rejected`.
- `readingMinutes`: estimación de lectura.
- `sections`: secciones con encabezado y párrafos.
- `sources`: título y URL de las fuentes consultadas.
- `coverImage` y `coverAlt`: opcionales.

El frontend solo muestra artículos con `status: "published"`. El renderizado utiliza nodos DOM y `textContent`, no HTML arbitrario proveniente de fuentes externas.

## Automatización prevista

GitHub Actions ejecutará el flujo cada tres horas (cron UTC) y permitirá ejecuciones manuales. Las credenciales se guardarán en GitHub Actions Secrets. El workflow tendrá permisos mínimos y no podrá modificar las cinco páginas originales ni archivos de configuración del sitio.

## Política de publicación

La puntuación editorial orientativa será:

- Credibilidad de fuentes: 25 puntos.
- Verificabilidad: 25 puntos.
- Actualidad y relevancia: 15 puntos.
- Calidad de redacción: 15 puntos.
- Originalidad: 10 puntos.
- Referencias funcionales: 10 puntos.

Solo serán candidatos a publicación los artículos con 85/100 o más y sin fallos críticos. Una fuente inexistente, una afirmación central no respaldada, una cita incorrecta o una infracción de derechos de autor bloqueará la publicación independientemente de la puntuación.

## Próximas etapas

1. Completar y validar el frontend del blog.
2. Implementar adaptadores RSS/API y persistencia del estado de recopilación.
3. Integrar proveedor de IA mediante variables secretas.
4. Implementar investigación, generación y validación.
5. Implementar publicación segura y workflow de tres horas.
6. Probar en modo simulación antes de habilitar la publicación automática.

La automatización no debe activarse hasta que las credenciales, límites de uso, permisos del repositorio y validaciones hayan sido probados.
