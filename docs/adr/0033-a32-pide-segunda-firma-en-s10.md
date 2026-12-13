# ADR-0033: A32 pide la segunda firma de S10 sin importar el nivel del contrato

**Estado**: Aceptada (amplía [0026](0026-historial-secop-en-la-compuerta.md))
**Fecha**: 2026-12-13
**Relacionadas**: [0026](0026-historial-secop-en-la-compuerta.md) (S10) · [0029](0029-entidad-clasificada-como-persona-natural.md) (A32) · [0024](0024-persona-natural-efectiva-ley-1581.md) (Ley 1581) · [0031](0031-compuerta-en-varias-instancias.md) · [PARAMETROS.md](../PARAMETROS.md) §5, §16 y §21

## Contexto

- S10 (ADR 0026) solo pedía la segunda firma cuando el peor contrato del proveedor en SECOP llegaba a `gate_historial_nivel_min` (`ALTO`, score ≥ 40).
- A32 (ADR 0029) marca a la persona natural con un contrato de la crisis de cuantía atípica (≥ `aud_pn_cuantia_min_cop`). Suma 20 puntos: el contrato queda en `MEDIO`. Para 7 de los 9 contratos es el único hallazgo.
- Resultado: una persona natural con un contrato de la crisis por $2.711 M (`CO1.PCCNTR.10065113`, A32, `MEDIO` 20) recibía una asignación nueva con una sola firma. Es la única señal que ve el contrato de una persona natural, porque no se consulta con Croma (Ley 1581).
- Bajar el umbral a `MEDIO` para todos no sirve: S10 pediría firma por cualquier contrato con 20 puntos de reglas ruidosas o condicionadas.
- Decisión del usuario: A32 dispara la segunda firma.

## Decisión

1. **Una lista de reglas que disparan S10 sin importar el nivel.** Es la clave de texto `gate_historial_reglas_firma` (PARAMETROS §5), sembrada en `A32`. Los códigos van separados por coma. Vacía = ninguna regla, y S10 queda solo por nivel. Un código que no tenga la forma `A<n>` hace fallar `leerEstado`: falla cerrado, igual que `gate_historial_nivel_min`.
2. **`historialSecop()` (pura) dispara si algún contrato cumple el nivel o tiene una regla de la lista.**
   - Si dispara por nivel, cita el peor contrato, igual que antes.
   - Si solo dispara por regla, cita el de mayor score que tiene la regla.
   - El motivo agrega «N contrato(s) con A32 (CO1.PCCNTR.10065113, valor $2.711.270.601), regla que pide segunda firma sin importar el nivel (gate_historial_reglas_firma)».
   - Dice el contrato, la regla y el valor. Nunca la cédula, el nombre ni el hash `PN-` (ADR 0024).
   - La señal guarda `reglas_halladas` y `por_regla`; la alerta los lleva en la evidencia.
3. **Mismo cruce que S10.** `leerHistorial` cruza a la persona natural por el hash `PN-`. Ahora también recibe la lista y mete en `marcados` los contratos que tienen una de esas reglas aunque estén por debajo de `MEDIO`.
4. **Mismo efecto que S10.**
   - Exige `aprobaciones_proveedor_alerta` firmas de un `APROBADOR`.
   - Sin ellas, `RECHAZO` con regla `S10`, registrado antes del modal (#69).
   - 0 puntos, no cambia el estado del proveedor.
   - `13_integridad_libro` (I5) ya exige las firmas a toda `ASIGNACION` con S10 disparada. Las 4 invariantes no cambian.
5. **Dirección.** Quitar una regla de la lista, o dejarla vacía, afloja el control. Sumar una lo endurece. Está escrito en PARAMETROS §16 «Claves de texto» y en `AFLOJA_TEXTO` / `aflojamientoTexto()` de `web/lib/parametros.ts`, y un test compara las dos tablas. Es una clave de texto: no se edita desde `/parametros`, cambia por semilla revisada.
6. **Visible en `/auditoria`.** `db/queries/45_gate_historial.sql` y la etapa `COMPUERTA_S10` de `v_auditoria_destilado` cuentan el nivel o la regla. La consulta 45 separa:
   - `contratistas_s10_nivel`;
   - `contratistas_s10_regla` (los que piden la firma solo por regla);
   - `ejemplos_regla`, con contrato, nivel, score, regla y valor.

   La tarjeta S10 muestra las dos cifras. El detalle de un contrato con A32 dice que asignarle exige segunda firma.

## Alternativas descartadas

- **Bajar `gate_historial_nivel_min` a `MEDIO`.** Pediría firma por cualquier contrato `MEDIO`, aunque sus puntos vengan de reglas que no discriminan (ADR 0025). La lista apunta a la regla que el usuario eligió.
- **Subir los puntos de A32 a 40 para que llegue a `ALTO`.** Mezclaría la prioridad de revisión de la auditoría con la decisión de la compuerta y movería el ranking de `/auditoria`.
- **Una clave booleana `gate_historial_a32`.** Con una lista, la próxima regla no necesita código nuevo, solo una fila en la semilla.

## Consecuencias

- En la corrida `ciclo-1797170960702-dd67-aud`, los contratistas de la crisis que piden segunda firma pasan de **10 a 19 de 897**: 10 por nivel `ALTO` o más, y 9 personas naturales solo por A32, entre $1.001 M y $2.711 M.
- Tests en `web/test/compuerta.test.ts`:
  - «S10 por A32: persona natural con solo un contrato A32 MEDIO se bloquea sin segunda firma y pasa con ella»;
  - «S10 por A32: con gate_historial_reglas_firma vacío no dispara»;
  - «S10 por A32 y por nivel a la vez»;
  - la propiedad de S10 con las 4 invariantes, que ahora también cambia la lista al azar;
  - «en vivo: una persona natural con A32 … cruza por su hash PN-».
- S10 sigue dependiendo de la última corrida: si una auditoría nueva quita A32 de un contrato, la firma deja de pedirse en la siguiente asignación.
