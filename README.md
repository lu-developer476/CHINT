# CHINT

**Ciencia, Humanidad, Inteligencia Artificial, Naturaleza y Tecnología Biónica**

CHINT es un sitio editorial estático con un blog dinámico y un pipeline de investigación asistido por IA. El proyecto conserva sus páginas HTML y usa archivos JSON versionados como fuente de contenido.

## Tecnologías

- HTML5 semántico, CSS3 y JavaScript sin framework.
- Netlify para el despliegue del sitio.
- GitHub Actions para CI y automatización editorial.
- OpenAlex, Crossref y Europe PMC para descubrimiento bibliográfico.
- Cloudflare Workers AI para investigación estructurada y preparación de borradores.

## Estructura principal

- `index.html`, `pages/`: páginas del sitio.
- `blog/`, `js/blog.js`, `css/blog.css`: blog dinámico.
- `content/articles.json`: artículos visibles; el frontend solo muestra los que tienen `status: published`.
- `content/inbox.json`, `content/drafts.json`: candidatos y borradores internos.
- `editorial/proposals/`: propuestas pendientes de revisión humana.
- `scripts/`: recopilación, investigación, relevancia, generación de propuestas, validación y publicación.
- `.github/workflows/`: CI, Collector y publicación manual.

## Flujo editorial

1. GitHub Actions recopila fuentes académicas y feeds habilitados.
2. Workers AI prepara briefs de investigación; OpenAlex, Crossref y Europe PMC descubren bibliografía relacionada.
3. El filtro automático exige coincidencia temática para el modo multi-fuente. Si las búsquedas no encuentran bibliografía realmente relacionada, puede preparar un análisis limitado a una sola fuente primaria, sin fingir corroboración externa.
4. Las propuestas se guardan directamente en `main` bajo `editorial/proposals/` y quedan pendientes de revisión humana. No se crean Pull Requests ni se publican automáticamente.
5. La publicación requiere ejecutar manualmente `CHINT — Publicar propuestas aprobadas`, indicar el ID de propuesta y una puntuación editorial de 85 a 100. El workflow registra al usuario que lo ejecutó, ejecuta pruebas y valida el artículo antes de guardarlo como publicado.

## Comandos de desarrollo

Requiere Node.js 20 o superior.

    npm ci
    npm test
    npm run validate

Los comandos externos de recopilación, investigación y publicación se ejecutan desde GitHub Actions con sus credenciales y permisos configurados.

## Documentación

- La categoría Naturaleza cubre biodiversidad, ecología, conservación, ecosistemas y ciencias ambientales.
- El catálogo incorpora fuentes especializadas para física, química, comportamiento humano, neurociencia, genética, geociencias y biología computacional, además de los feeds multidisciplinarios existentes.
- La categoría primaria de una fuente especializada prevalece sobre palabras incidentales del título o resumen, evitando que un artículo de física que mencione IA termine clasificado automáticamente como IA.
- La clasificación prioriza el campo académico y la fuente especializada sobre palabras incidentales del resumen; los candidatos existentes se reclasifican al recopilar.
- La bandeja limita a 300 candidatos por categoría y libera el desbordamiento reciente para que los feeds puedan recuperarlo en ciclos siguientes.
- La recopilación usa una ventana móvil de 30 días, con hasta 100 resultados por campo OpenAlex y campos prioritarios de ciencia, biotecnología, humanidad y naturaleza.
- La selección de investigación, descubrimiento bibliográfico y borradores equilibra las categorías según publicaciones y propuestas pendientes, sin rebajar los filtros de evidencia.
- [Arquitectura editorial](docs/EDITORIAL-ARCHITECTURE.md)
- [Protocolo de revisión de evidencia](docs/EVIDENCE-REVIEW.md)
- [Configuración de Cloudflare Workers AI](docs/CLOUDFLARE-WORKERS-AI.md)

La revisión y aprobación humana siguen siendo obligatorias antes de publicar. La existencia de resultados bibliográficos no demuestra por sí sola la veracidad de una afirmación.
