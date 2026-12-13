# ADR-0023: Reputación de los contratistas de la crisis con Croma, con presupuesto propio

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) · [0014](0014-capacidad-en-la-compuerta.md) · [0015](0015-experiencia-y-precio-unitario-con-datos-abiertos.md) · [PARAMETROS.md](../PARAMETROS.md) §11 y §21 (ampliación ADR 0023) · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md) · [NORMATIVA.md](../NORMATIVA.md) §7

## Contexto

- **Las reglas de contratista cubrían a 20 de unos 275.** A11 (sanción en firme), A12 (matrícula reciente), A16 (representante compartido), A17 y A27 (capacidad), A21 (matrícula no renovada) y A28 (insolvencia) solo se habían evaluado para los 20 mayores contratistas de la crisis: 35 de 985 contratos. El resto quedaba `NO_AUDITADO`.
- **El usuario autorizó gastar créditos de Croma** para revisar la reputación de los contratistas: hasta 5.000, con un saldo de unos 19.400. El único tope que conocía el código era `croma_creditos_tope_demo` (1.000, de toda la cuenta), pensado para la demo en vivo, y la cuenta ya llevaba 701.
- **Contraloría y Procuraduría no aceptan NIT.** Una consulta por NIT a la Procuraduría siempre responde «no registrado»: hay que preguntar por la cédula del representante legal.
- **La cartelización se ve en lo compartido.** Representante legal, socios, teléfono o domicilio repetidos entre contratistas de la misma crisis. Caso conocido: Skyline (901704672) comparte representante con MT5, que no es contratista de la crisis.
- **Hay otro agente armando el ciclo periódico de la auditoría.** Necesita invocar el enriquecimiento como un paso con presupuesto por argumento.

## Decisión

1. **Sin reglas nuevas.** La reputación alimenta las reglas que ya están en §21: S8 → A11 (sanciones SECOP del NIT y de la cédula del representante, responsable fiscal, antecedente disciplinario), S5 → A16 (representante, socio ≥ `aud_socio_participacion_min`, teléfono o domicilio compartidos con otro contratista de la crisis), RUES → A12, A17/A27, A21, Supersociedades → A28 y el perfil SECOP → A15/A22.
2. **Embudo por valor, barato primero** (`web/scripts/auditoria.ts reputacion`, envuelto por `db/reputacion.sh <presupuesto>`). Todos los contratistas de la crisis con NIT, de mayor a menor valor:
   - base (14 créditos): perfil SECOP, sanciones SECOP, insolvencia y socios de Supersociedades (1 c/u) y RUES (10);
   - con lo que sobra, antecedentes de la cédula del representante legal (21 créditos);
   - evaluación desde la caché (0 créditos).

   El que no completa la base no se escribe y queda `NO_AUDITADO`, visible en `v_score_contrato`. El detalle de S8 dice qué fuentes se consultaron y cuáles no.
3. **Presupuesto propio**, `aud_reputacion_croma_presupuesto`, contado sobre el ledger (`croma_llamadas.motivo LIKE 'reputacion%'`) de todas las corridas. No pasa por `croma_creditos_tope_demo`: ese tope sigue protegiendo la demo en vivo (§11). Cada proceso gasta lo menor entre su argumento y lo que queda. Antes de cada contratista se mira si alcanza para completarlo, y si no, se corta ahí.
4. **Caché de una semana** (`aud_reputacion_cache_ttl_horas`): una corrida del ciclo periódico no vuelve a pagar lo consultado esa semana. La corrida es idempotente y reanudable.
5. **Ley 1581.** Cédulas, teléfonos y direcciones se comparan solo por hash (sha256). Los hallazgos nombran el NIT del otro contratista y el tipo de vínculo, nunca a la persona ni el dato compartido. `croma_cache` guarda la respuesta cruda, como ya lo hacía (nunca sale por `/api/v1`).
6. **Uniones temporales y consorcios** no entran en la comparación de vínculos: comparten representante, socios y domicilio con sus integrantes por definición (Ley 80 art. 7). Tampoco se les paga RUES, porque no tienen matrícula propia.
7. **Lenguaje.** A16 sigue `CONDICIONADA` («indicador, no es prueba de un incumplimiento»). Lo que se reporta es «razón para revisar», nunca «irregular» (NORMATIVA §7.8).

## Alternativas descartadas

- **Subir `croma_creditos_tope_demo` a 6.000**: dejaría a la demo en vivo sin freno, y ese tope es de toda la cuenta.
- **Contraloría y Procuraduría para todos**: 275 × 35 créditos pasa los 5.000. Se cortan por valor y lo no consultado se dice.
- **`supersociedades/shareholders` (10 créditos)**: `filing-ownership` (1) trae socios y representante del último estado financiero de las sociedades que reportan a Supersociedades. Es más barato y alcanza.
- **Una regla nueva de «cartel»**: no hay umbral calibrado ni coincidencia de proceso medida (NORMATIVA §7.6, X3). Se amplía A16, que ya era el indicador de vínculos.
- **Comparar teléfono y domicilio en claro**: expondría datos que pueden ser de una persona natural.

## Consecuencias

- La cobertura de las reglas de contratista sube de 20 contratistas al corte que permita el presupuesto (AUDITORIA_CRISIS.md §7). Los de menor valor pueden quedar `NO_AUDITADO`.
- **Teléfono y domicilio compartidos son ruidosos.** Contadores, oficinas compartidas o el mismo edificio dan coincidencias legítimas. Por eso A16 suma 10 puntos como indicador y el texto dice qué se comparte.
- **Supersociedades solo cubre a las sociedades que le reportan.** La mayoría de las SAS pequeñas no tienen socios publicados. Un «no comparte socio» no prueba que no haya socio común.
- El ciclo periódico invoca `db/reputacion.sh <presupuesto>`: con la caché de una semana, una corrida semanal solo paga lo vencido y lo nuevo.
