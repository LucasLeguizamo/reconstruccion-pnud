# ADR-0035: Reputación de las empresas contratistas de antes del sismo con Croma, con tope propio

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [0023](0023-reputacion-de-contratistas-con-croma.md) (reputación de la crisis, mismo embudo) · [0024](0024-persona-natural-efectiva-ley-1581.md) (Ley 1581) · [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) (`aud_alcance_Axx`, evidencia vencida) · [0029](0029-entidad-clasificada-como-persona-natural.md) · [0030](0030-valores-con-decimales-de-secop.md) · [PARAMETROS.md](../PARAMETROS.md) §21 (ampliación ADR 0035)

## Contexto

- ADR 0023 cubre a los contratistas de la crisis. Los que solo firmaron antes del sismo o sin fecha (`crisis_estado` `PRE_CRISIS` y `SIN_FECHA`) seguían `NO_AUDITADO`: 3.190 empresas sin ningún dato de Croma, $11,7 billones.
- A11 (sanción en firme), A12 (matrícula reciente a la firma) y A21 (matrícula no renovada a la firma) no tienen alcance de crisis: leen `proveedores` (emergencia `auditoria`) y se aplican a cualquier contrato. A15, A17/A27, A22 y A28 sí se limitan a la crisis. Con datos del contratista, los contratos históricos pueden cambiar de nivel.
- El usuario decidió el alcance el 13-dic-2026: las **100 empresas históricas de mayor valor**, sin personas naturales, con un techo de seguridad de 10.000 créditos.
- Procuraduría y Contraloría a veces responden `202` con un job (fuente lenta). El cliente lo trataba como error: el contratista quedaba sin esos antecedentes.
- La red se caía (`ENOTFOUND`) y otro agente gastaba a la vez sobre la misma cuenta.

## Decisión

1. **Mismo embudo, otro universo.** `web/scripts/auditoria.ts historico` toma las `aud_reputacion_historico_top_empresas` mayores por valor histórico, sin contratos de la crisis, con NIT de sociedad. Un NIT con guion o puntos se normaliza para Croma; las reglas siguen cruzando con el `proveedor_id` de la base. Las que ya estaban auditadas o tenían perfil en `croma_cache` por otra corrida cuentan como cubiertas y no se pagan.
2. **Embudo completo por empresa antes de pasar a la siguiente** (base y antecedentes del representante legal, ADR 0023), en varios hilos porque las fuentes live tardan decenas de segundos.
3. **Tope propio** `aud_reputacion_historico_croma_presupuesto`, contado sobre el ledger con el motivo `reputacion-historico-2026-12` de todas las corridas. Antes de cada empresa se reserva su embudo; cuenta también lo que aún pueden gastar las que están en curso. Si no cabe, para ahí y lo dice. Un `402` para todo el proceso.
4. **Reanudable**: lo que trajo esta corrida sigue en el universo y sale de caché a 0 créditos. Los errores de red se reintentan con espera creciente.
5. **Jobs `202`**: el cliente consulta `job.status_url` (gratis) hasta un estado terminal. `completed` devuelve los datos; `failed`, `canceled` y `expired` son error y no se cobran en el ledger.
6. **Evaluación** (`--evaluar`, 0 créditos) con la misma función que la crisis. S4, S5 y S6 quedan «no aplica» porque miden la crisis: no hay contrato de la crisis que comparar, ni participación en un rubro de la crisis. Los vínculos de A16 se siguen comparando solo entre contratistas de la crisis.
7. **Sin personas naturales.** Ley 1581 y decisión del usuario: ninguna cédula de contratista persona natural se consulta.

## Alternativas descartadas

- **Base para todas y antecedentes después** (el orden de ADR 0023): con el techo, alcanzaba para la base de unas 700 empresas, pero ninguna con antecedentes del representante. El usuario pidió el embudo completo para las de mayor valor.
- **Contar contra `aud_reputacion_croma_presupuesto`**: ese tope es de la crisis, y el gasto histórico le quitaría cupo.
- **A16 entre históricas**: el umbral y el texto de A16 hablan de contratistas de la misma crisis. Comparar empresas de años distintos no tiene calibración.

## Consecuencias

- Ver «Resultado» abajo: cobertura, créditos y cambios de nivel de la corrida.
- Los representantes, socios, patrimonio e insolvencia de estas empresas quedan en `croma_cache`, internos, para A16 o A17 cuando alguna firme en una crisis.
- Las empresas que no alcanzaron siguen `NO_AUDITADO`, visibles.

## Resultado (corrida del 13-dic-2026, auditoría `aud-historico-0035` desde la caché, 0 créditos, después de rebasar sobre #79)

- **Créditos**: 1.750 con motivo `reputacion-historico-2026-12` (171 de una primera pasada antes de fijar el alcance en 100), muy por debajo del techo de 10.000. Saldo de la cuenta al empezar: unos 13.370.
- **Cobertura de las 100 mayores**: 1 ya estaba cubierta por otra corrida; de las 99 restantes, **79 quedaron con base completa** y evaluadas, y 20 siguen `NO_AUDITADO` (la corrida se paró por hora límite a las 11:05 de Bogotá; reanudar las paga sin repetir lo hecho). Antecedentes del representante legal: 46 consultas a Contraloría y 45 a Procuraduría.
- **Señales de las 79**: S7 (matrícula no activa o no renovada hoy) 14, S3 5, S8 1; 60 sin señales.
- **Hallazgos que cambian por estos datos**: A11 en 1 contrato (`CO1.PCCNTR.1524943`, antecedente disciplinario del representante legal en la Procuraduría): pasa de `SIN_HALLAZGOS` a `CRITICO`. A21 en 8 contratos de una sola empresa con matrícula cancelada hoy, todos con evidencia vencida (la consulta a RUES está a más de `aud_evidencia_vigencia_meses` de la firma): 0 puntos, sin cambio de nivel.
- **200 contratos históricos** pasan de `NO_AUDITADO` a `AUDITADO`. Ningún otro cambia de nivel: A15, A17/A27, A22 y A28 se limitan a la crisis, y A16 compara solo contratistas de la crisis.
