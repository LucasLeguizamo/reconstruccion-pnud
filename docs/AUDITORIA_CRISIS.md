# Auditoría de la crisis del sismo del 10 de agosto de 2026

Esta auditoría da un puntaje a **cada** contrato SECOP de la base (17.245, de los cuales 941 son de la crisis según `v_contratos_std.es_crisis`) y revisa a los mayores contratistas de la crisis con datos oficiales consultados por Croma.

- Decisión: [ADR 0010](adr/0010-score-de-auditoria.md), recalibrada por [ADR 0013](adr/0013-recalibracion-de-ruido-del-score.md).
- Criterios, umbrales y puntos: [PARAMETROS §21](PARAMETROS.md), con calibración preliminar.
- Régimen legal: NORMATIVA §7 (PR #32, ADR 0011).
- Datos: PR #30 (`v_contratos_std`, `v_linea_base_unspsc`, `regimen`).

Todas las cifras salen de la corrida `aud-1797135501516` sobre la base `pnud`, del 12-dic-2026, ya con la recalibración de ADR 0013. Las de §2 (último párrafo), §3 y §9 son de la corrida `aud-valores-1797180000` (13-dic-2026), después de corregir los valores con decimales de SECOP ([ADR 0030](adr/0030-valores-con-decimales-de-secop.md)). Para reproducirlas, correr `db/auditoria/correr.sh pnud` y las consultas `db/queries/30`–`37`.

Ningún nivel es prueba de un incumplimiento. CRÍTICO quiere decir **prioridad de revisión alta**: los datos públicos justifican mirar ese contrato primero (NORMATIVA §7.8).

## 1. Método

1. **Reglas A1-A32** (`db/queries/30_auditoria_reglas.sql`). Cada contrato produce una fila por regla que no cumple. Cada fila trae la condición en texto, el valor observado, el umbral, la severidad, los puntos y la fuente (`SECOP_DATOS_ABIERTOS` o `CROMA:<tool>`).
   - `correr.sh` guarda esas filas en `hallazgos_contrato`, que es append-only.
   - `v_score_contrato` lee la última corrida.
   - El score es la suma de puntos, con un tope de 100. El desglose suma exacto, y `verificar.sh` lo comprueba.
2. **Régimen legal.** Lo da `v_contratos_std.regimen`.
   - Las reglas `PROCEDIMIENTO_LEY80` se registran con **0 puntos** en `ESPECIAL_DESASTRE` y en `URGENCIA_MANIFIESTA_DL1420`, con el texto «se habría marcado en régimen ordinario».
   - A18 (contratación directa sobre la menor cuantía) tampoco suma en la urgencia ordinaria.
   - `score_ordinario` es el análisis ingenuo, el que aplica la Ley 80 a todo.
3. **Indicadores frente a incumplimientos.** Las reglas `CONDICIONADA` pesan poco y su texto empieza por «Indicador, no es prueba de un incumplimiento». Son: fraccionamiento, concentración, monto atípico, proveedor nuevo, vigencia (A4), representante compartido (A16), conexidad (A19) e insolvencia (A28). A5 es informativa (0 puntos) y A6 no suma si el contrato ya tiene A19.
4. **Población.** Las reglas que comparan contra la línea base o contra los umbrales de C1-C4 (A3, A5-A10) solo miran contratos de urgencia (`es_urgencia`), que es la población con que se calibraron (ADR 0009). Los agentes C1-C5 (`db/agentes`) ahora también filtran por urgencia manifiesta. A7 y A8 agrupan por el NIT del proveedor sin dígito de verificación (`proveedor_nit_std`): 37 proveedores aparecían dos veces.
5. **Contratistas (Croma).** `web/scripts/auditoria.ts` aplica a los 20 mayores contratistas de la crisis (personas jurídicas):
   - un presupuesto duro por proceso;
   - la caché `croma_cache`;
   - el ledger `croma_llamadas`.

   Las respuestas del análisis de los 15 mayores (R1-R5) se cargaron con `db/auditoria/cargar_croma.sh` sin volver a llamar a Croma.

## 2. Embudo (`db/queries/35`)

| Etapa | Contratos |
|---|---:|
| Ingestados | 17.245 |
| Con fecha y valor válidos | 15.372 |
| De la crisis | 941 |
| Evaluados (crisis) | 941 |
| Con contratista verificado en Croma (crisis) | 35 |
| Con al menos un hallazgo que suma puntos (crisis) | 582 |
| Prioridad de revisión alta, nivel CRÍTICO (crisis) | 2 (1 contratista crítico, 2 contratos) |

Los otros 906 contratos de la crisis tienen el contratista sin verificar: **sin verificar no significa limpio**, solo que las reglas de contratista no se corrieron.

**Nivel MEDIO o más, análisis ingenuo frente al correcto (contratos de la crisis):**

| | Se habría marcado en régimen ordinario (Ley 80 a todo) | Régimen correcto |
|---|---:|---:|
| Con al menos un hallazgo de procedimiento Ley 80 | 56 | 2 (54 están exceptuados por el régimen) |
| **Nivel MEDIO o más** | **26** | **10** |
| Nivel ALTO o más | 4 | 3 |
| CRÍTICO | 2 | 2 |

De los 1.082 contratos de urgencia firmados desde el 10 de agosto, 712 se firmaron bajo el DL 1420 y 370 son urgencias ordinarias. Esos 370 necesitan su propio acto de urgencia y control fiscal automático (Ley 80 art. 43). A26 queda reservada porque no hay fuente que diga si el contrato se envió a la Contraloría.

**Antes y después de la recalibración (ADR 0013).** Con la corrida anterior (`aud-1797133471205`), MEDIO o más eran 126 contratos de la crisis (146 en el análisis ingenuo). Casi todos eran ruido de A5 (rubro `OTRO`, 523 de 685 eran prestación de servicios) y de A19 citando el DL 1420 en urgencias ordinarias. Ahora son 10.

**Niveles (todos los contratos).** Hay 2 CRÍTICO, 1 ALTO, 28 MEDIO, 6.758 BAJO y 10.456 SIN_HALLAZGOS. En la crisis la distribución es: 2 CRÍTICO, 1 ALTO, 7 MEDIO, 572 BAJO y 359 SIN_HALLAZGOS.

**Con los valores con decimales corregidos (ADR 0030, corrida `aud-valores-1797180000`, misma caché de Croma, 0 créditos).** De los 985 contratos de la crisis: 4 CRÍTICO, 9 ALTO, 48 MEDIO, 595 BAJO y 329 SIN_HALLAZGOS (antes 4, 11, 44, 613 y 313). Los dos consorcios `Unidos UM` ($12.065 M) dejan de ser ALTO porque A13 («valor $0») ya no los marca. En todo el universo: 4 CRÍTICO, 9 ALTO, 56 MEDIO, 973 BAJO y 16.251 SIN_HALLAZGOS.

**Con A15 y A22 de datos abiertos (ADR 0015, corrida `aud-1797137335196`).** En la crisis quedan 2 CRÍTICO, 1 ALTO, 11 MEDIO, 627 BAJO y 344 SIN_HALLAZGOS, de 985 contratos. Hay cuatro MEDIO más que en la corrida anterior:

- Innpacta: A15 más A19.
- Criswilh: A22 más A4.
- Easy Soluciones: A10, A15 y A22.
- Fondo Nacional de Vivienda: A13 y A4. Es un contrato que entró a la base entre las dos corridas.

## 3. Cumplimiento por regla (`db/queries/32`)

El universo de cada regla son los contratos de su período. Las reglas que usan Croma cubren solo lo consultado (ver §7).

| Regla | Tipo | No cumplen (todos) | En la crisis | En la crisis que suman |
|---|---|---:|---:|---:|
| A1 adición > 50 % | PROCEDIMIENTO_LEY80 | 4 (de 211 con modificaciones leídas) | 4 | 2 (urgencia ordinaria) |
| A2 facturado/pagado > valor | PRINCIPIO | 2 (antes 50: el valor con decimales se leía como $0) | 0 | 0 |
| A3 plazo > 180 días | PROCEDIMIENTO_LEY80 | 1.776 | 7 | 1 |
| A4 termina después de la vigencia del desastre (indicador) | PRINCIPIO | 3 | 3 | 3 |
| A5 rubro OTRO en obra, suministro o compraventa (informativa) | PRINCIPIO | 1.337 | 52 | 0 |
| A6 objeto sin mención de emergencia | PRINCIPIO | 4.003 | 119 | 25 (94 son el mismo hecho que A19) |
| A7 fraccionamiento (C1) | PROCEDIMIENTO_LEY80 | 73 | 0 | 0 |
| A8 concentración (C2) | CONTRATISTA | 91 | 6 | 6 |
| A9 monto > máx(15 × mediana, p99) | PRINCIPIO | 43 | 22 | 22 |
| A10 monto > p95 | PRINCIPIO | 223 | 20 | 20 |
| A11 sanción en firme | CONTRATISTA | 0 | 0 | 0 |
| A12 matrícula < 90 días | CONTRATISTA | 0 | 0 | 0 |
| A13 calidad del dato (solo la crisis, ADR 0025) | CALIDAD_DATO | 8 (antes 40) | 8 | 8 |
| A15 experiencia (> 10 × su mayor contrato previo; Croma o datos abiertos, ADR 0015) | CONTRATISTA | 26 | 26 | 26 |
| A16 representante compartido (indicador) | CONTRATISTA | 1 | 1 | 1 |
| A17 capacidad (> 10 × patrimonio) | CONTRATISTA | 2 | 2 | 2 |
| A18 contratación directa > 1.000 SMMLV | PROCEDIMIENTO_LEY80 | 852 | 52 | 0 |
| A19 conexidad no documentada en el objeto (solo DL 1420, indicador) | PRINCIPIO | 486 | 486 | 486 (5 puntos) |
| A22 sin historial en SECOP (< 1 año; Croma o datos abiertos, ADR 0015) | CONTRATISTA | 79 | 79 | 79 (5 de Croma, 74 de datos abiertos) |
| A27 capacidad grave (> 50 × patrimonio) | CONTRATISTA | 3 | 3 | 3 |
| A28 insolvencia activa (Ley 1116, indicador) | CONTRATISTA | 2 | 2 | 2 (5 puntos) |
| A29 publicidad por entidad: procesos sin contrato publicado (`db/queries/36`, ADR 0016) | PRINCIPIO | 2 de 9 entidades (FNGRD 99,7 %, Fiduprevisora 100 %) | — | — |
| A23 proceso sin contrato publicado, por proceso (`db/queries/43`, ADR 0016) | PRINCIPIO | 378 procesos, $1,25 billones de precio base | — | — |
| A30 urgencia usada para nómina de servicios, por entidad (`db/queries/37`) | PRINCIPIO | 2 entidades | — | — |
| A31 contratista sin identificación («No Definido», vacío o ceros; solo la crisis, ADR 0028) | CONTRATISTA | 4 (1 de ADR 0028 y 3 consorcios y uniones temporales que ADR 0029 saca de persona natural) | 4 | 4 (30 puntos) |
| A32 persona natural con contrato de cuantía atípica (piso `aud_pn_cuantia_min_cop` $1.000 M; solo la crisis, ADR 0029) | CONTRATISTA | 9 | 9 | 9 (20 puntos) |

**A14, precio unitario, por línea de compra (ADR 0015, `db/queries/41`, tabla `hallazgos_precio`).** De las 87 órdenes de la TVEC desde el 10 de agosto, 15 líneas nombran un producto del Acuerdo Marco de Ayudas Humanitarias 2026 y 11 se pueden evaluar (las otras no tienen departamento). Tres superan el umbral de retención, y las tres son café:

| Orden TVEC | Línea | Precio por 500 g | Referencia ajustada | Veces |
|---|---|---:|---:|---:|
| 170222 (Risaralda) | café Juan Valdez 454 g a $79.630 | $87.698 | $19.234 | 4,56 |
| 169579 (Bolívar) | café Sello Rojo 500 g | $35.070 | $17.328 | 2,02 |
| 167868 (Bogotá) | café Campillo 500 g | $39.167 | $24.607 | 1,59 |

La referencia ajustada es el mínimo regional del AMP × (1 + distribución máxima) × (1 + IVA máximo) × prima 1,1. No compara marca ni calidad. Las facturas del libro de `pnud` solo traen ítems del catálogo y ninguna línea de producto AMP, así que hoy dan 0 hallazgos de A14.

Reglas reservadas en 0, por falta de fuente:

- A20: investigación abierta.
- A24: art. 66 sin FNGRD.
- A25: adición sin justificación.
- A26: envío a la Contraloría.

## 4. Perfil de lo contratado por urgencia: crisis frente a la línea base (`db/queries/33`)

| Tipo | Crisis: % del valor | Pre-crisis: % del valor | Crisis: mediana | Pre-crisis: mediana |
|---|---:|---:|---:|---:|
| Obra | 34,7 | 18,0 | $806 M | $450 M |
| Otro | 23,2 | 21,0 | $75 M | $190 M |
| Prestación de servicios | 20,2 | 38,2 | $11 M | $17 M |
| Suministros | 16,1 | 9,8 | $220 M | $84 M |
| Compraventa | 4,9 | 12,2 | $191 M | $72 M |

- **Peso de la obra.** En la crisis la obra pesa el doble que en la línea base y su mediana casi se duplica. Los suministros suben de 9,8 % a 16,1 % del valor, con una mediana 2,6 veces mayor.
- **Rubro OTRO.** El 52,8 % del valor de la crisis cae en `OTRO` (UNSPSC fuera de los rubros de respuesta), igual que antes (51,8 %). La clasificación por UNSPSC no separa bien lo de la emergencia: por eso A5 es informativa (0 puntos) y solo mira obra, suministro y compraventa.
- **Ejecución.** Facturado y pagado van muy por debajo (obra: 2 % facturado). Es lo esperable en contratos firmados en los últimos cuatro meses.

## 5. Concentración y fichas de los mayores contratistas (`db/queries/34`, Croma)

De los 941 contratos de la crisis, 601 (14 % del valor) son de personas naturales; aquí se muestran agregadas, sin identificarlas. Los 12 mayores proveedores con NIT concentran el 37 %.

| NIT | Proveedor | Crisis | Hallazgos de contratista |
|---|---|---:|---|
| 901829561 | Delta Construcciones e Ingeniería SAS | $15.732 M (4,5 %) | A17: 11,3 × patrimonio ($1.390 M). A22: su primer contrato en SECOP es este (20-nov-2026). Matrícula de 2024. Procuraduría sin registros. |
| 901450894 | ICSSA SAS | $15.378 M (4,4 %) | Sin hallazgos de contratista. Con Delta se reparten los grupos 1 y 2 del proceso CO1.BDOS.11189579 ($31.100 M); queda como dato informativo, 0 puntos. |
| 901477357 | Soluservi SAS | $14.997 M (4,3 %) | A17: 22,6 × patrimonio ($665 M). Atenuante: es una empresa de servicios temporales. |
| 9002765777 | Empresa Regional de Aseo de Candelaria | $13.169 M (3,8 %) | S2 (CIIU 38/81 frente al rubro LOG) y S6 (64,9 % del rubro). Score de proveedor 30. |
| 901704672 | Skyline | $12.222 M (3,5 %) | A16: su representante legal también representa a MT5 Estudio de Arquitectura (NIT 900144171) y figura en el Consorcio CR BIO. A22: primer contrato en SECOP el 1-oct-2026. |
| 901894980 | Fundación Prosperidad y Futuro del Pacífico | $10.100 M (2,9 %) | A27: 113 × patrimonio ($89 M). A15: 24,9 × su mayor contrato previo (41,6 × según el cálculo R1 del coordinador). A22: 0,7 años en SECOP. A19 en sus dos contratos. |
| 900957849 | Hernández Group Ingeniería SAS | $7.054 M (2,0 %) | A15: 117,6 × su mayor contrato previo ($60 M). |
| 901659119 | Inversiones y Construcciones JD | $4.925 M | A27: 336 × patrimonio ($14,7 M). A22: primer contrato en SECOP el 3-dic-2026. |
| 900204640 | Grupo Empresarial del Oriente SAS | $5.603 M | A28: en reorganización (Ley 1116) desde 2017, todavía activa. |
| 830045684 / 890801201 | PMA / Cruz Roja Caldas | $7.270 M / $7.034 M | S7 «sin matrícula». Es un falso positivo: son un organismo internacional y una entidad especial sin matrícula mercantil. |

En ninguno de los 20 hubo sanción SECOP ni registro disciplinario en firme (A11 = 0). Contraloría y Procuraduría no aceptan NIT: se consultaron sobre la cédula del representante legal, que no se guarda en claro.

## 6. Los cinco hallazgos con mayor prioridad de revisión

Ninguno es prueba de un incumplimiento: son los casos que los datos públicos ponen primero en la fila de revisión.

1. **Fundación Prosperidad y Futuro del Pacífico**, score 70, prioridad de revisión alta (1 contratista crítico, 2 contratos).
   - Contratos: [CO1.PCCNTR.9886868](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.10813444&isFromPublicArea=True&isModal=true&asPopupView=true) ($6.050 M) y [CO1.PCCNTR.9884818](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.10809890&isFromPublicArea=True&isModal=true&asPopupView=true) ($4.050 M).
   - Recibió $10.100 M con un patrimonio de $89 M: 113 veces (A27).
   - El monto es 24,9 veces su mayor contrato previo (A15) y tiene 0,7 años en SECOP (A22). Son urgencias ordinarias: A19 ya no aplica.
2. **Inversiones y Construcciones JD**, score 45, ALTO: [CO1.PCCNTR.10220913](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.11276471&isFromPublicArea=True&isModal=true&asPopupView=true).
   - Contrato de $4.925 M con un patrimonio de $14,7 M: 336 veces (A27).
   - Su primer contrato público es este (A22).
3. **Delta Construcciones e Ingeniería**, score 30: [CO1.PCCNTR.10200967](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.11244101&isFromPublicArea=True&isModal=true&asPopupView=true).
   - Es el mayor contrato de la crisis ($15.732 M), adjudicado a una empresa sin contratos públicos previos y con un patrimonio 11 veces menor (A17, A22).
   - Delta e ICSSA se reparten los dos grupos del mismo proceso ($31.100 M).
4. **Secretaría de Gestión del Riesgo de Cali**, hallazgo por entidad (A30).
   - Pasó de 0,5 contratos de prestación de servicios por urgencia al mes a 270 en noviembre de 2026: 405 en la crisis, 394 con personas naturales.
   - La urgencia es para conjurar la crisis, no para la nómina de la entidad. Antes de ADR 0013 esto aparecía disperso en 405 contratos MEDIO por A19.
5. **FNGRD y Fiduprevisora**, razón para revisar por entidad (A29) y por proceso (A23).
   - El FNGRD publica procesos: 355 en la crisis. De los 333 que llevan 30 días, 332 no tienen contrato electrónico en SECOP II ($1,02 billones de precio base). La cuenta de contratación derivada de Fiduprevisora: 17 de 17.
   - La brecha es de siempre: antes de la crisis, el FNGRD tampoco tenía contrato en 1.497 de 1.497 procesos.
   - Casi nada es del sismo. 1 proceso nombra el sismo; la plata del sismo va por transferencias (ADR 0018). Muchos son órdenes de 2017 a 2025 publicadas ahora: 245 de los 332 traen referencia vieja.
   - Una muestra de Croma de 153 créditos no encontró el contrato fuera de `jbjy-vk9h`. Puede estar como documento del proceso (HISTORICO §12).
   - El régimen del art. 66 también está obligado a publicar (Ley 1150 art. 13 inc. 2, mod. Ley 2195 art. 53).

Skyline (score 25) baja de ALTO a MEDIO: compartir representante legal con MT5 y con un consorcio no es una inhabilidad. Solo pesaría como incumplimiento si los vinculados coincidieran en un mismo proceso (NORMATIVA §7.6, X3).

Otros casos reales:

- [CO1.PCCNTR.9886774](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.10813722&isFromPublicArea=True&isModal=true&asPopupView=true) termina el 1-sep-2030, después incluso de la única prórroga posible del desastre (A4).
- [CO1.PCCNTR.9905566](https://community.secop.gov.co/Public/Tendering/OpportunityDetail/Index?noticeUID=CO1.NTC.10840930&isFromPublicArea=True&isModal=true&asPopupView=true) tiene adiciones del 93 % en 5 modificaciones bajo urgencia ordinaria (A1).
- Grupo Empresarial del Oriente contrata en la crisis estando en reorganización desde 2017 (A28).

## 7. Límites

- **Adiciones (A1).**
  - `added_value` de Croma es el valor del contrato **después** de cada modificación, no el monto adicionado. La adición se estima como valor final menos el menor valor reportado: es una **cota inferior**.
  - Se leyeron las modificaciones de 211 contratos: las búsquedas por texto «sismo» y «urgencia manifiesta» más 45 consultas por contrato.
- **Cobertura de Croma.** A11, A12, A16, A17, A21, A27 y A28 solo cubren a los 20 mayores contratistas de la crisis (`cobertura_contratista = AUDITADO`). Un contrato `NO_AUDITADO` no «cumple» esas reglas: no se evaluaron. A15 y A22 cubren 364 de los 365 contratos de la crisis con persona jurídica: los que no tienen perfil de Croma usan `proveedor_historial`, del SECOP Integrado de datos abiertos (ADR 0015). Esa fuente coincide con Croma en 19 de los 20 perfiles. La excepción es Soluservi: los datos abiertos no suman adiciones, así que su mayor contrato previo baja a $1.452 M, frente a $1.766 M en Croma, y queda en 10,3 × en vez de 8,5 ×.
- **Línea base.** Es la misma población de urgencia manifiesta (in-sample). Los cortes de A9 y A10 vienen de `v_linea_base_unspsc` PRE_CRISIS.
- **RUES.** El año de los estados financieros es el de la renovación y reporta el año fiscal anterior. Uniones temporales y consorcios no tienen matrícula (Ley 80 art. 7).
- **Supuestos de puntos.** Los puntos son una calibración preliminar (PARAMETROS §21). Los umbrales de contratista se calibraron con 15 casos.
- **A29 y A23 miden procesos contra contratos** (ADR 0016). Las transferencias se cuentan aparte, y un proceso con menos de 30 días publicado no cuenta. Las entidades territoriales del SNGRD, la UNGRD y el Fondo Milagro cumplen. El precio base del FNGRD trae valores absurdos, así que las sumas sirven para ordenar.
- **Ciclo programado** (ADR 0022). La auditoría se repite sola una vez al día (cron de Vercel `/api/cron/ciclo`, ADR 0032; `db/ciclo.sh` a mano). Cada ciclo verifica con Croma a los contratistas nuevos de mayor valor hasta `ciclo_croma_presupuesto`. El resto sigue `NO_AUDITADO`, y `/auditoria` muestra qué cambió desde la corrida anterior. Las cifras de este documento son de la corrida del 13 de diciembre de 2026: las corridas siguientes pueden moverlas.

## 8. Gasto de Croma

En el ledger `croma_llamadas` (emergencia `auditoria`) hay **534 créditos**:

- 286 de esta auditoría:
  - 54 de modificaciones;
  - 20 de perfiles SECOP;
  - 200 de RUES;
  - 10 de Procuraduría;
  - 2 de Función Pública.
- 248 del análisis de los 15 mayores contratistas (R1-R5): supersociedades, contraloría, procuraduría, bidders, contracts-search y sanciones.

Las evaluaciones siguientes, incluida la recalibración de ADR 0013, se hicieron desde la caché, con 0 créditos. El saldo real de la cuenta es de unos 19.400 créditos.

## 9. Destilado y cobertura por tipo de irregularidad

`/auditoria` responde dos preguntas con cifras de la base, sin números escritos a mano:

1. **¿Cuánto se destiló?** `v_auditoria_destilado` (y `/api/v1/contratos/auditoria/destilado`).
2. **¿Qué irregularidades busca y cuáles no puede ver?** `v_cobertura_irregularidad` y `v_cobertura_regla` (y `/api/v1/contratos/auditoria/cobertura`).

Ninguna de las dos expone contratistas: solo conteos y sumas en COP (Ley 1581, ADR 0024).

### 9.1 Destilado (`v_auditoria_destilado`)

Una fila por etapa de la última corrida, con contratos y valor en total, en la crisis y antes del sismo. Cada etapa filtra la anterior, salvo **COMPUERTA_S10**: son los contratos con nivel ≥ `gate_historial_nivel_min` que la compuerta citaría al asignarle a ese contratista (ADR 0026). No depende de CRÍTICO.

El grupo **SIN_REVISAR** separa lo que no está limpio ni sucio, sino sin revisar:

- `NO_EVALUADO`: ingestado después de la corrida.
- `NO_AUDITADO`: contratista sin verificar con Croma. Sus reglas de contratista no se corrieron. `NO_AUDITADO_PN` es la parte de personas naturales, que no tienen NIT consultable.
- `EVIDENCIA_VENCIDA`: el hallazgo sigue visible, pero no suma (ADR 0025).

Corrida `aud-valores-1797180000` (13-dic-2026), base `pnud`:

| Etapa | Contratos | Valor | Crisis | Valor crisis | Antes del sismo | Valor antes |
|---|---:|---:|---:|---:|---:|---:|
| Ingestados de SECOP II | 17.293 | $14,64 billones | — | — | — | — |
| Estandarizados (`v_contratos_std`) | 17.293 | $14,64 billones | 985 | $410.314 M | 14.453 | $10,44 billones |
| Evaluados en la última corrida | 17.293 | $14,64 billones | 985 | $410.314 M | 14.453 | $10,44 billones |
| Con al menos un hallazgo que suma | 1.042 | $2,99 billones | 656 | $302.049 M | 367 | $2,64 billones |
| MEDIO o más | 69 | $153.543 M | 61 | $152.981 M | 5 | $328 M |
| ALTO o más | 13 | $25.375 M | 13 | $25.375 M | 0 | $0 |
| CRÍTICO | 4 | $13.765 M | 4 | $13.765 M | 0 | $0 |
| En la compuerta: S10 (nivel ALTO o más) | 13 | $25.375 M | 13 | $25.375 M | 0 | $0 |
| *Sin revisar:* contratista sin verificar | 16.857 | $14,28 billones | 646 | $101.298 M | 14.366 | $10,39 billones |
| *Sin revisar:* de ellos, persona natural | 11.443 | $0,83 billones | 607 | $37.380 M | 9.435 | $0,70 billones |
| *Sin revisar:* con evidencia vencida | 2 | $112 M | 2 | $112 M | 0 | $0 |
| *Sin revisar:* sin evaluar | 0 | $0 | 0 | $0 | 0 | $0 |

En la crisis, 339 de 985 contratos tienen al contratista verificado. De los 646 sin verificar, 607 son de personas naturales. Las corridas siguientes mueven estas cifras: la página siempre lee la última.

### 9.2 Cobertura por tipo de irregularidad (`tipos_irregularidad`)

El catálogo `tipos_irregularidad` (semilla en `db/schema.sql`) liga cada tipo de irregularidad a lo siguiente:

- las reglas que lo cubren;
- la fuente de datos;
- un estado declarado: `COBERTURA`, `PARCIAL` (con el motivo) o `SIN_COBERTURA` (con el dato que falta).

El estado es una decisión de este documento y no un número: cambiarlo es una fila nueva con `version` mayor. Las cifras de cada regla salen de `v_cobertura_regla`:

- **Reglas A de contrato:** `v_tasa_regla` sobre todo el universo puntuado.
- **A14:** `hallazgos_precio`, sobre las líneas del Acuerdo Marco que se pueden evaluar.
- **C1-C5:** alertas de observación, sobre los contratos de urgencia.
- **S1-S8:** señales de la reputación (ADR 0023), sobre los contratistas evaluados.
- **D, SOBREPRECIO, R1, S9 y recibido:** la compuerta. Hoy son emergencias de demostración, no gasto real.
- **A23, A29 y A30:** consultas 36 y 37, en la API. No se guardan por corrida.

Una regla `PENDIENTE` sale sin cifra (NULL), no en 0: no se evaluó.

| Tipo | Reglas | Estado | Hallazgos de hoy (13-dic-2026) | Por qué o qué falta |
|---|---|---|---|---|
| Fraccionamiento | A7, C1, D5 | COBERTURA | 59 contratos | Indicador: en la urgencia no hay cuantía que evadir |
| Sobreprecio / precio unitario frente al Gobierno | A14, SOBREPRECIO | PARCIAL | A14: 3 de 11 líneas | Los contratos de SECOP no traen ítems. No hay lista oficial de precios ni APU para la obra del sismo |
| Monto atípico | A9, A10, C4 | COBERTURA | 913 contratos | Compara totales, no precios unitarios |
| Falta de experiencia | A15, A22, S3, S4 | PARCIAL | 103 contratos | Compara montos, no el objeto. Solo personas jurídicas de la crisis |
| Capacidad frente al patrimonio (RUES) | A17, A27, A32, S9 | PARCIAL | 42 contratos (2 vencidos) | Empresas: solo contratistas verificados con Croma. Balance del año anterior a la renovación. Personas naturales: no se consultan (Ley 1581); A32 solo marca la cuantía atípica de su contrato (ADR 0029) |
| Sanciones, antecedentes e investigaciones | A11, A20, S8 | PARCIAL | 0 en firme | A20 sin fuente. No se cuenta el incumplimiento reiterado (Ley 1474 art. 90) |
| Cartelización, vínculos y accionistas | A16, S5 | PARCIAL | 6 contratos | Socios solo de vigiladas por Supersociedades. El RUB no es consultable. No se comparan los oferentes de un proceso |
| Matrícula y existencia | A12, A21, S1, S7 | PARCIAL | 22 contratos | Solo verificados. S7 marca a entidades sin matrícula (falso positivo) |
| Insolvencia | A28 | PARCIAL | 2 contratos | Solo verificados |
| Concentración | A8, C2, S6 | COBERTURA | 356 contratos | Indicador |
| Régimen o urgencia mal usados | A18, A30, A24 | PARCIAL | A18: 770 (1 suma). A30: 2 de 93 entidades | A24 sin fuente: SECOP no dice de qué fondo sale la plata |
| Objeto sin conexidad | A19, A6, A5 | PARCIAL | 1.834 contratos (510 suman) | Solo lee el objeto. Los estudios previos no se ingestan |
| Plazo o vigencia | A3, A4 | COBERTURA | 8 contratos | — |
| Adiciones y modificaciones | A1, A2, A25, C5 | PARCIAL | 56 contratos | Modificaciones leídas para una parte (cota inferior). A25 sin fuente |
| Pagos y procesos sin contrato (FNGRD) | A23, A29 | PARCIAL | A23: 378 de 1.094 procesos. A29: 2 de 9 entidades | El contrato puede estar como documento del proceso. La plata del FNGRD va por transferencias (ADR 0018) |
| Contrato sin fecha o valor | A13 | COBERTURA | 40 contratos | — |
| Contratista no identificable | A31 | PARCIAL | 4 contratos (uno de $1.800 M y tres uniones temporales y consorcios, $19.670 M, $9.067 M y $2.998 M; los dos últimos venían como $0 por el decimal, ADR 0030) | Solo el identificador ausente en la crisis. No verifica que un NIT bien formado exista ni su DV. Los 33 históricos sin identificador no puntúan (alcance CRISIS, ADR 0028) |
| Factura o contrato duplicado | D1-D4, C3 | PARCIAL | C3: 33 contratos | Las facturas de los contratos de SECOP no son públicas |
| Gasto duplicado entre actores | D6 | PARCIAL | 0 | Solo los actores que registran en la compuerta |
| Pago sin entrega comprobada | CONSTANCIA | PARCIAL | 1 rechazo | No hay fuente pública de la entrega en SECOP |
| Objeto social (CIIU) ajeno | S2 | PARCIAL | 25 de 274 contratistas | Solo verificados |
| Separación de funciones | R1 | COBERTURA | 4 alertas | Solo dentro de la compuerta |
| Urgencia sin envío a la Contraloría | A26 | **SIN_COBERTURA** | — | No hay fuente pública del envío (Ley 80 art. 43) |
| Anticipo mayor al 50 % o sin fiducia | — | **SIN_COBERTURA** | — | La ingesta de SECOP no trae el anticipo |
| Conflicto de interés con funcionarios | — | **SIN_COBERTURA** | — | No se cruzan funcionarios (SIGEP, PEP) con socios y representantes |

Resumen: 6 tipos con cobertura, 15 parciales y 3 sin cobertura. Lo que más falta es lo siguiente:

- precios unitarios de la obra;
- los documentos del proceso (estudios previos, justificación de adiciones, envío a la Contraloría);
- la verificación con Croma de los contratistas que siguen `NO_AUDITADO`;
- el cruce con los funcionarios.
