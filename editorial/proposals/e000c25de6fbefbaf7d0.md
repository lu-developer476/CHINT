# Evaluación integrada de electrofisiología y contractilidad en tejidos cardíacos de ingeniería

> Propuesta editorial pendiente de aprobación humana. No está publicada.

Desarrollo de una plataforma para la monitorización simultánea de voltaje y fuerza en tejidos derivados de hiPSC, optimizando la detección de riesgos de cardiotoxicidad.

**Categoría:** biotecnologia
**Fecha de la fuente principal:** 2026-12-08T00:00:00.000Z
**Fuente principal:** [OpenAlex — Veterinary](https://doi.org/10.1111/bph.70758)
**Lectura estimada:** 2 min

## Criterios automáticos comprobados

- Fuente principal habilitada en el catálogo de CHINT.
- Publicación dentro de los últimos treinta días; se excluyen fechas futuras.
- Modalidad: análisis explicativo de una única fuente primaria; no afirma corroboración bibliográfica independiente.
- Borrador con tres o más secciones y citas identificables.
- La búsqueda bibliográfica se presenta como contexto, no como verificación científica.
- Aprobación humana obligatoria antes de publicar.

## Artículo propuesto

### Desarrollo de la plataforma de medición simultánea

La investigación aborda la dificultad de evaluar la inhibición de los canales hERG y la contractilidad de forma separada, una limitación en los ensayos actuales para identificar riesgos proarrítmicos. Los autores desarrollaron una plataforma diseñada para el registro simultáneo de voltaje y fuerza en tejidos cardíacos de ingeniería derivados de células madre pluripotentes inducidas humanas (hiPSC-EHTs). El sistema opera bajo condiciones estériles y de frecuencia controlada, utilizando la intensidad de fluorescencia (FI) de ArcLight para monitorizar el voltaje de membrana, técnica que fue validada mediante registros de microelectrodos.

### Validación técnica y diferenciación tisular

Durante las pruebas, la señal de ArcLight mostró una relación señal-ruido de 29 ± 8 sin alterar los potenciales de acción nativos, registrándose la señal eléctrica antes que la de fuerza. El uso de mavacamten permitió confirmar que la contribución de los artefactos de movimiento al registro de FI es mínima. Además, la plataforma demostró capacidad para distinguir entre tejidos auriculares (aEHTs) y ventriculares (vEHTs) en términos de fuerza y el parámetro TTP-80%,% F. La respuesta al carbachol también fue validada, mostrando una reducción específica en el DT80% de los tejidos auriculares.

### Evaluación de compuestos y precisión del parámetro DT80%

Se evaluaron dieciocho compuestos clasificados por CiPA en cuatro concentraciones distintas para analizar perfiles de riesgo. Los resultados indican que el parámetro DT80% posee una capacidad de discriminación superior para detectar la prolongación de la repolarización asociada al riesgo de Torsade de Pointes (TdP), alcanzando una sensibilidad y especificidad del 100% (AUC 1.0). Este rendimiento supera significativamente al parámetro RT80%, el cual presentó una sensibilidad de solo el 42.9% y un AUC de 0.714, demostrando que el DT80% es más eficaz para categorizar compuestos de bajo, medio y alto riesgo.

### Conclusión

La plataforma desarrollada permite la evaluación integrada de la función eléctrica y mecánica en tejidos cardíacos de ingeniería. El hallazgo principal destaca al parámetro DT80% como un indicador altamente preciso para la detección de riesgos de TdP, superando a métricas convencionales como el RT80%. No obstante, la eficacia del sistema se centra en la capacidad de distinguir perfiles de riesgo mediante la monitorización de la repolarización en modelos de hiPSC-EHTs.

## Fuentes

- [Integrated assessment of electrophysiology and contractility in human engineered heart tissues](https://doi.org/10.1111/bph.70758)

---

La propuesta queda pendiente de revisión humana y no está publicada. Para aprobarla, revisa este archivo y ejecuta en GitHub Actions el workflow “CHINT — Publicar propuestas aprobadas”, indicando el proposal_id y una puntuación editorial de 85 a 100. Solo esa ejecución manual incorpora el artículo a content/articles.json con estado published.
