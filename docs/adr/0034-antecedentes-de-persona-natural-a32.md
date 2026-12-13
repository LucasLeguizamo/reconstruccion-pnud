# ADR-0034: Antecedentes de la persona natural de A32 con Croma, sin publicarla; corrida nombrada de la reputación

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [0023](0023-reputacion-de-contratistas-con-croma.md) (reputación) · [0024](0024-persona-natural-efectiva-ley-1581.md) (Ley 1581) · [0029](0029-entidad-clasificada-como-persona-natural.md) (A32; este ADR reemplaza su «la persona no se consulta con Croma») · [0030](0030-valores-con-decimales-de-secop.md) (14 NIT nuevos) · [PARAMETROS.md](../PARAMETROS.md) §21

## Contexto

- A32 marca 9 contratos de la crisis de personas naturales por $1.000 M o más. ADR 0029 dijo que «la persona no se consulta con Croma (Ley 1581)», así que ninguna regla de contratista los veía: A11 (sanción en firme) nunca podía disparar para ellos.
- Sanciones SECOP, responsabilidad fiscal (SIBOR) y antecedentes disciplinarios (SIRI) son registros públicos que cualquiera consulta por cédula, y verificarlos es parte de la debida diligencia de quien contrata (Ley 80 art. 8, Ley 610, Ley 1952). La Ley 1581 (art. 10) no pide autorización para datos de naturaleza pública ni para su uso por entidades públicas en ejercicio de sus funciones. Lo que la ley protege es que el documento y el nombre no se publiquen (ADR 0024), y eso no cambia.
- ADR 0029 y 0030 dejaron 22 contratistas de la crisis con NIT en `NO_AUDITADO`: 7 reclasificados de persona natural a empresa, 14 que tenían valor $0 por los decimales, y `800215370-6`, que `topProveedores` saltaba por el guion.
- El presupuesto de la reputación (`aud_reputacion_croma_presupuesto`, 5.000) ya estaba gastado (4.989). El usuario autorizó primero 600 créditos más para esta corrida. Después levantó el tope: tener en la base todos los datos de los contratistas de la crisis aunque se acaben los créditos.

## Decisión

1. **Antecedentes de la persona natural de A32** (`reputacion --pn`). Para cada contrato de la crisis de persona natural efectiva con valor ≥ `aud_pn_cuantia_min_cop`, de mayor a menor: `secop/sanctions-search` (1), `contraloria/fiscal-records` (10) y `procuraduria/disciplinary-records` (10) sobre su documento.
   - El documento no está en la base (la ingesta guarda `PN-<hash>`). Se lee en el momento de SECOP datos abiertos (gratis) por `id_contrato` y solo se usa si su hash es el `proveedor_id`. Vive en memoria y en `croma_cache` (interna, igual que la cédula del representante legal de ADR 0023).
   - El resultado va a la tabla interna **`pn_antecedentes`**, cuya llave es el seudónimo `PN-<hash>`, sin documento ni nombre. El texto dice «el contratista».
   - **A11** dispara si hay antecedentes en firme («El contratista (persona natural): …»). **A32** dice si los antecedentes se consultaron. `v_score_contrato` cuenta a la persona como `AUDITADO`.
   - En consola y en el ledger la persona aparece por contrato (`reputacion-pn-2026-12: persona natural CO1.PCCNTR.…`).
2. **Corrida nombrada.** `reputacion --motivo reputacion-<nombre>` cuenta su gasto en el ledger sobre su motivo contra **`aud_reputacion_corrida_presupuesto`** (parámetro nuevo de §21). Valió 600 en la versión 1. En la versión 2 vale 15.000, más que el saldo de la cuenta: el freno real es el 402 de Croma, terminal para el proceso. La corrida por defecto cuenta solo `reputacion: …` contra los 5.000 de siempre.
3. **`--antecedentes procuraduria`** limita la fase 2 a la Procuraduría del representante legal (10 créditos), en orden de valor, con lo que sobre.
4. **`--supersociedades`**: último estado financiero reportado (`supersociedades/filing-statements`) y ficha de la sociedad (`supersociedades/company`), datasets de 1 crédito, para todos los contratistas con base completa. Se usan en lugar de `financial-statements` (consulta en vivo, 10 créditos). Las uniones temporales y los consorcios no reportan: no se consultan. Por ahora ninguna regla los lee: quedan en `croma_cache` para las reglas de capacidad que vengan.
5. **`--estimar`** calcula el costo de la corrida contra la caché sin llamar a Croma (skill croma: estimar antes de gastar).
6. **NIT con guion o puntos.** `800215370-6` se consulta como `800215370`. `nit` sigue siendo el `proveedor_id` de los contratos, para que A11, A12, A17 y A28 crucen. A17 y A28 normalizan igual en `db/queries/30`.
7. Al primer contratista que no cabe en el presupuesto se corta el gasto de la fase 1, pero los que siguen y ya están en caché se siguen evaluando. Antes se cortaba todo: quedaban fuera de la evaluación de vínculos (S5).

Uniones temporales y consorcios con NIT «No Definido» no se pueden consultar: siguen con A31.

## Consecuencias

- Una persona natural con contrato atípico puede quedar en ALTO o más por A11. El público ve la regla y el texto, nunca quién es. `db/test/verificar.sh` (§ Ley 1581) y `web/test/publico.test.ts` siguen verdes.
- `croma_cache` guarda la respuesta cruda de la consulta por cédula, con el nombre que devuelva la fuente. Es interna, nunca sale por `/api/v1`, y se rige por lo mismo que las consultas del representante legal.
- La cifra de la corrida está en AUDITORIA_CRISIS y en el PR (#, corrida `aud-*`).
