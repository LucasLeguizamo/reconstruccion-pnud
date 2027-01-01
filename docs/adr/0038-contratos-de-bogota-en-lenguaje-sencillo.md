# ADR-0038: Contratos de Bogotá en lenguaje sencillo, en una tabla aparte

**Estado**: Aceptada
**Fecha**: 2026-12-31
**Relacionadas**: [0003](0003-lectura-publica-y-api-para-agentes.md) · [0024](0024-persona-natural-efectiva-ley-1581.md) · [0030](0030-valores-con-decimales-de-secop.md) · [0032](0032-ciclo-de-auditoria-en-vercel-cron.md) · [PARAMETROS.md](../PARAMETROS.md) §28

## Contexto

- Las pantallas públicas hablan de reglas, scores y rubros. Una persona sin formación en contratación no puede responder con ellas «en qué se gasta la plata de mi ciudad».
- El enfoque por ahora son los contratos de Bogotá. `contratos_observados` solo trae urgencia manifiesta y gestión del riesgo: menos de 200 contratos de Bogotá desde el sismo, contra decenas de miles que publica SECOP.
- Los datos de producción se quedaron en el 2026-12-13: la ruta del cron responde 503 porque falta `CRON_SECRET` en Vercel.

## Decisión

1. **Una página, `/bogota`, primera en el menú y en la portada.** Cada contrato responde cinco preguntas: quién paga, cuánto, para qué, a quién y cómo se escogió. Las cifras y el objeto salen de SECOP; `web/lib/bogota.ts` solo cambia cómo se dicen, con reglas fijas y sin modelo.
2. **Tabla propia, `contratos_bogota`.** La línea base, los agentes C1–C5 y el score de auditoría están calibrados con contratos de emergencia. Mezclar contratos ordinarios los dañaría.
3. **Solo entidades del Distrito**, no toda entidad con sede en Bogotá.
4. **Paso 13 del ciclo diario**, en un carril paralelo de la fase de ingesta.
5. **La página describe, no acusa.** «Sin concurso» explica la modalidad y aclara que es legal en ciertos casos. No muestra score: el score no está calibrado para estos contratos.

## Alternativas descartadas

- Consultar SECOP en cada visita: depende de que datos.gov.co responda y no permite buscar sin tildes.
- Ampliar `contratos_observados`: contamina la auditoría (punto 2).
- Resumir cada objeto con un modelo: cuesta por contrato y puede cambiar el sentido de un texto legal.

## Consecuencias

- Hace falta `CRON_SECRET` en Vercel para que los datos se actualicen solos. Mientras tanto, `db/ingesta_bogota.sh`.
- SECOP publica con días de retraso. La página dice hasta qué fecha hay contratos.
- La clasificación por tema sale del sector y del nombre de la entidad, no del objeto: es aproximada.
