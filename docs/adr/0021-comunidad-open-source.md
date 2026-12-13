# ADR-0021: Licencia MIT y una base de colaboración pública verificable

**Estado**: Aceptada; selección de Lucide y excepciones de antigüedad actualizadas por [0022](0022-actualizaciones-dependencias.md)
**Fecha**: 2026-12-12
**Relacionadas**: [0017](0017-pnpm.md), [0019](0019-indexacion-publica.md), [PARAMETROS §24](../PARAMETROS.md#24-mantenimiento-open-source)

## Contexto

El propietario pidió aplicar [Open Source Guides](https://opensource.guide/), implementar y fusionar los cambios. Eligió explícitamente MIT y autorizó usar los canales privados de GitHub disponibles. El repositorio era público, pero no declaraba licencia, proceso de contribución, convivencia ni política de seguridad. Su suite incluía pruebas que requieren ClickHouse, lo que dificultaba contribuir sin credenciales.

## Decisión

- Publicar el código y la documentación propios bajo MIT, conservando atribuciones y condiciones del material externo. Declarar la licencia en los manifiestos y explicar sus límites en THIRD_PARTY_NOTICES.
- Añadir CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, SUPPORT y GOVERNANCE; enlazarlos desde el README. Aceptar documentación, accesibilidad y pruebas además de código, sin prometer disponibilidad ni soporte de producción.
- Usar plantillas de issues y PR y CODEOWNERS. Mantener decisiones relevantes en issues y ADR, y la aceptación final en el mantenimiento del repositorio.
- Activar reportes privados de vulnerabilidades, alertas y actualizaciones de seguridad de Dependabot, escaneo de secretos y protección de pushes en GitHub. Los reportes de conducta usan las herramientas de reporte de GitHub; no se inventa un buzón de contacto ni se confunden con vulnerabilidades.
- Añadir CI para pruebas sin servicios externos, lint y build con lockfile, permisos de lectura y acciones fijadas por commit. Conservar la suite completa y las pruebas de integración; excluir sus casos del camino unitario no equivale a validarlos.
- Configurar propuestas de actualización de dependencias con revisión humana y describir el repositorio mediante descripción y topics. No se establece un dominio ni se habilita auto-merge de dependencias.
- Fijar Lucide en la versión anterior documentada en PARAMETROS: el primer CI detectó que la versión del lockfile estaba dentro del período de maduración de pnpm. Mantener esa política y el lockfile congelado, sin excepciones para saltarse el control.

## Alternativas descartadas

- Llamar open source al repositorio sin conceder permisos mediante una licencia.
- Exigir credenciales de servicios de pago a toda contribución.
- Publicar un correo no proporcionado, un canal de soporte inexistente o plazos de respuesta no acordados.
- Afirmar que la guía de comunidad o CI certifica seguridad, accesibilidad, resultados de auditoría o preparación para producción.
- Relicenciar datos, marcas o dependencias de terceros con la licencia del proyecto.

## Consecuencias

Las personas pueden conocer permisos, alcance y proceso antes de contribuir, y los PR cuentan con comprobaciones reproducibles sin secretos. El mantenimiento sigue siendo responsable de atender los canales habilitados, evaluar permisos del material externo y ejecutar pruebas de integración cuando el cambio lo requiere. Las protecciones remotas deben verificarse en GitHub; no se asume que la documentación las active.
