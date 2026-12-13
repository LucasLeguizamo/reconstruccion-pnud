# Mantenimiento y decisiones

Reconstrucción busca facilitar el control previo del gasto de emergencias con reglas explicables, un libro auditable y observación de datos públicos. El alcance y las prioridades están en [PLAN](docs/PLAN.md) y [SPEC](docs/SPEC.md). El estado de cada integración debe distinguir lo implementado, lo sintético y lo propuesto.

## Responsabilidad

El propietario del repositorio, [@LucasLeguizamo](https://github.com/LucasLeguizamo), conserva la responsabilidad de administrar accesos, moderar y aceptar cambios, con apoyo de colaboradores autorizados. Los agentes de `.claude/agents/` son instrucciones para herramientas; no representan personas ni votos de una junta de gobierno.

No se promete disponibilidad continua ni un calendario de entregas. Las prioridades pueden cambiar con la evidencia y la capacidad del mantenimiento. Si el trabajo se pausa, se comunicará el estado en el README. Las contribuciones se reconocen mediante la autoría e historial de Git.

## Cómo se decide

Las correcciones pequeñas se discuten en el PR. Los cambios de alcance, arquitectura, reglas o contratos empiezan con un issue y, cuando corresponde, un ADR en `docs/adr/`. La decisión recoge el problema, alternativas, consecuencias y la evidencia; no se reescribe un ADR aceptado para ocultar un cambio.

El mantenimiento intenta resolver desacuerdos con argumentos públicos y dejar la decisión en el issue o ADR. La aceptación requiere respetar las invariantes, privacidad, contratos y comprobaciones relevantes. Un cambio incompatible debe explicar su migración y afectar explícitamente a la documentación. No se fusionan cambios solo porque pasen CI ni se aflojan las reglas de la compuerta para facilitar una demo.

La participación sostenida en revisiones y mantenimiento puede dar lugar a nuevos colaboradores, con una decisión explícita del propietario. Los permisos se conceden para el trabajo necesario; ninguna contribución concede acceso automático a secretos, datos o despliegues. Incidentes y conflictos de interés se atienden según el [código de conducta](CODE_OF_CONDUCT.md).

## Entregas y seguimiento

Antes de una entrega se documentan pruebas, límites y cambios visibles; las versiones publicadas usan notas de release en GitHub cuando corresponda. `main` es la referencia de desarrollo, no una garantía de aptitud para producción. Una actualización de dependencia se revisa y verifica antes de fusionar.

Se priorizan errores reproducibles, claridad del primer uso, accesibilidad y estabilidad del control previo. Los issues y PR abiertos/cerrados y sus tiempos de revisión ayudan a detectar cuellos de botella; no se toman estrellas o descargas como prueba de impacto público. No se añade telemetría a la app para medir la comunidad.
