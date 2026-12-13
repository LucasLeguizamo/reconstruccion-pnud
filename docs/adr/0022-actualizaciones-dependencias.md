# ADR-0022: Actualizaciones verificadas de dependencias y parejas compatibles

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Reemplaza parcialmente**: [0017](0017-pnpm.md), únicamente su congelamiento inicial de versiones. Se conservan pnpm, proyectos independientes, lockfiles y ausencia de hoisting.
**Actualiza parcialmente**: [0021](0021-comunidad-open-source.md), únicamente la selección de Lucide y la ausencia inicial de excepciones de antigüedad; las excepciones exactas se deciden aquí y se documentan en PARAMETROS.
**Relacionadas**: [0021](0021-comunidad-open-source.md), [PARAMETROS §24](../PARAMETROS.md#24-mantenimiento-open-source).

## Contexto

El propietario pidió revisar y fusionar los PR de Dependabot y comprobar todas las dependencias, más allá de aceptar sus propuestas. El registro ya ofrece revisiones superiores a las de algunos PR. Actualizar cada componente de UI SDK por separado deja sus peers en versiones incompatibles. El loader Tailwind se había actualizado en main antes que su compilador.

## Decisión

- Actualizar las parejas de UI SDK y Tailwind juntas, conservando versiones exactas y sin editar los componentes Liquid Glass instalados.
- Agrupar esas parejas en Dependabot para que las próximas propuestas no vuelvan a separarlas. La revisión y el merge siguen siendo manuales.
- Revisar ambos manifiestos y registros, engines, peers, lockfiles y avisos de vulnerabilidad. Usar las últimas versiones compatibles; las seleccionadas y sus límites viven en PARAMETROS y en el inventario de dependencias.
- Mantener TypeScript y ESLint en las ramas que admiten los plugins actuales. El compilador más nuevo puede funcionar con Next, pero el parser de lint no declara soporte. Un build verde no elimina ese límite. La rama compatible de ESLint está marcada obsoleta por upstream: queda como deuda de actualización del conjunto de plugins, no como una afirmación de soporte indefinido.
- Añadir excepciones de antigüedad solo para las versiones exactas de Lucide y Hyperframes documentadas en PARAMETROS. Lucide vuelve a la versión previamente utilizada por el proyecto y Hyperframes conserva su versión existente. Se verificaron sus metadatos e integridad en npm y sus repositorios oficiales; la instalación conserva los demás controles. No se amplía la excepción a versiones futuras ni se presenta como una auditoría del código de esos paquetes.
- CI verifica web y también la instalación y APIs de captura de video con Chrome y datos sintéticos. Las pruebas no usan la base ni consumen APIs de modelos.
- Consolidar en el PR del bot las propuestas que queden superadas por versiones posteriores y cerrar las redundantes tras comprobar la actualización efectiva. Los PR de funcionalidades de personas no forman parte de esta tarea.

## Alternativas descartadas

- Fusionar versiones beta por separado o asumir que el CI web prueba la captura de video.
- Instalar versiones con peers incompatibles o desactivar globalmente la política de antigüedad para obtener una lista sin pendientes.
- Afirmar que todas las versiones son latest cuando existe un límite concreto de compatibilidad.

## Consecuencias

Las dependencias directas quedan inventariadas con fecha y criterios reproducibles. Las excepciones exactas requieren mantenimiento y no garantizan ausencia de fallos; las auditorías detectan solo vulnerabilidades publicadas. Las pruebas de interfaz y captura complementan build y tipos. Las pruebas de negocio con servicios reales siguen separadas.
