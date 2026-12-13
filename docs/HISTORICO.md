# Histórico de contratación y precios de referencia

Qué pasó con la contratación de urgencia manifiesta antes y después del sismo del 10 de agosto de 2026, cuánto cuesta normalmente cada ítem del catálogo y con qué números se calibraron los umbrales. Decisiones en [ADR 0009](adr/0009-umbrales-de-observacion-calibrados-con-el-historico.md); parámetros en [PARAMETROS.md](PARAMETROS.md) §20 (los de §4 y §14 citan estas cifras). Cifras con corte al 12-dic-2026.

## 1. Fuentes

| Fuente | Qué trae | Cómo entra | Costo |
|---|---|---|---|
| SECOP II, datos abiertos `jbjy-vk9h` (contratos electrónicos), filtrado a justificación «Urgencia manifiesta» | 9.295 contratos 2020–2026: entidad, proveedor, objeto, UNSPSC, valor, fechas, departamento, estado, días adicionados, origen de recursos | `db/ingesta_secop.sh` → `contratos_observados` (se agregaron 12 columnas: modalidad, fecha de inicio, días adicionados, orden, sector, origen de recursos, destino del gasto, pyme, valor pendiente, duración, localización, última actualización) | 0 créditos |
| SECOP II `jbjy-vk9h`, entidades del Sistema Nacional de Gestión del Riesgo que contratan por otro régimen (NORMATIVA §7.2) | 7.950 contratos más desde 2023 (o sin fecha): FNGRD, UNGRD, Fiduprevisora como vocera del FNGRD y fondos, unidades, secretarías e institutos territoriales de gestión del riesgo | la segunda consulta de `db/ingesta_secop.sh` (NIT en `hist_sngrd_nits`, nombre con «gestión del riesgo») | 0 créditos |
| Tienda Virtual del Estado, datos abiertos `rgxm-mmea` (órdenes de compra) | 4.324 órdenes desde 2022 con líneas de cantidad, unidad, acuerdo marco y total: **precio unitario** | `db/ingesta_tvec.sh` → `tvec_ordenes` → `v_tvec_lineas` → `precios_referencia` (`fuente = 'TVEC'`) | 0 créditos |
| Decreto Legislativo 1261 de 2026 (y 1348), vía Croma `funcion-publica/norm` | Ámbito territorial del estado de emergencia: 16 departamentos | sembrado en `emergencia_ambito` | 1 crédito |
| SECOP vía Croma `secop/contracts-search` (2 búsquedas) | Comprobar si hay precio unitario en los contratos | no se guarda: ninguno lo trae (objetos tipo «suministro de colchonetas y almohadas…» con un solo valor total) | 2 créditos |

Créditos de Croma: **3 de 20** presupuestados (`hist_croma_presupuesto`), registrados en `croma_llamadas` con `emergencia_id = 'historico'` y motivo (`web/scripts/historico_croma.ts`, que se niega a pasar el presupuesto). Todo se rehace con `db/historico.sh` (idempotente: las tablas son ReplacingMergeTree por su clave natural).

## 2. Calidad del índice de contratos (`db/queries/17_calidad_contratos.sql`)

`contratos_observados` queda como lo publica SECOP. Las cifras de esta sección son de los 9.295 contratos de urgencia manifiesta (antes de sumar los del SNGRD, §9). La estandarización vive en la vista `v_contratos_std` y cada problema deja una marca en `calidad`:

| Marca | Contratos | % | Regla en la vista |
|---|---:|---:|---|
| `NOMBRE_ENTIDAD_VARIANTE` | 2.095 | 22,5 | el nombre publicado difiere del canónico (el más frecuente del NIT): 810 nombres → 668 entidades |
| `VALOR_CERO` | 564 | 6,1 | valor 0: fuera de la línea base |
| `SIN_DEPTO` | 551 | 5,9 | «No Definido» y no se pudo recuperar (Alcaldía de Mocoa 269, Hospital de Candelaria 238…) |
| `NIT_CON_DV` | 456 | 4,9 | NIT publicado con dígito de verificación DIAN pegado (8903990295 → 890399029): 675 NIT → 668 |
| `SIN_FECHA_FIRMA` | 203 | 2,2 | sin fecha de firma; 17 se recuperan con la de inicio (`fecha_ref`), 186 quedan `SIN_FECHA` |
| `DEPTO_RECUPERADO` | 51 | 0,5 | «No Definido» recuperado del departamento más frecuente de la entidad (6) o del nombre de la entidad (45: «Gobernación del Chocó») |
| `FIN_ANTES_DE_INICIO` | 32 | 0,3 | fecha de fin anterior a la de inicio |
| `VALOR_ABSURDO` | 2 | 0,02 | valor ≥ `hist_valor_absurdo_cop` (Quibdó $1,74 billones para mantenimiento de colegios; un convenio de Antioquia de $907.888 millones; los dos con 0 facturado) |

**Apto para línea base**: 8.551 contratos (92 %): valor > 0, no absurdo y con fecha. El UNSPSC nunca viene vacío. Todos son contratación directa por urgencia manifiesta. Estados normalizados en `estado_grupo` (EN_CURSO, CERRADO, SUSPENDIDO, PREVIO) y departamentos en código DANE (`departamento_std`, tabla `divipola_departamentos` con alias sin tildes).

## 3. Contrato público

Dos nombres estables para quien consuma el histórico (p. ej. el puntaje de criticidad por contrato):

| Objeto | Grano | Columnas clave |
|---|---|---|
| `v_contratos_std` | un contrato | `id_contrato`, `nit_entidad_std`, `entidad_std`, `departamento_std` (DANE) y `departamento_fuente`, `estado_grupo`, `unspsc_clase`, `rubro_sugerido`, `fecha_ref`, `plazo_dias`, `calidad` (array), `apto_linea_base`, `periodo` (`PRE_CRISIS` / `CRISIS` / `OTRO`), **`es_crisis`**, `crisis_estado`, **`crisis_motivo`** (texto con la regla y los parámetros) |
| `v_linea_base_unspsc` | (`periodo`, `nivel`, `codigo`, `region`) con `nivel` ∈ UNSPSC, CLASE, RUBRO, TIPO y `region` = código DANE o `NAL` | `n`, `proveedores`, `entidades`, `p10`…`p99` del **valor total por contrato**, `maximo`, `media`, `plazo_p50_dias`, `suficiente` (`n ≥ hist_ref_min_obs` y `proveedores ≥ hist_ref_min_proveedores`) |

Para precio **unitario** (sobreprecio): `precios_referencia` (una fila por observación, `fuente = 'TVEC'`) y `v_precio_referencia_item` (por ítem del catálogo, región y periodo).

## 4. Marca de la crisis (`db/queries/18_crisis_contratos.sql`)

Regla en PARAMETROS §20. Sobre los 9.295 contratos:

| Estado | Contratos | Valor (mil millones) |
|---|---:|---:|
| `PRE_CRISIS` | 8.027 | 8.899 |
| `CONFIRMADO` (desde el 10-ago y el objeto nombra el sismo) | 388 | 255,2 |
| `CANDIDATO` (desde el 10-ago, departamento del ámbito, sin mención) | 552 | 95,6 |
| `DESCARTADO` (otra emergencia, p. ej. lluvias, o fuera del ámbito) | 142 | 835,8 |
| `SIN_FECHA` | 186 | 1.996,8 |

Desde el 10-ago se firmaron 1.082 contratos de urgencia; 347 mencionan el sismo, frente a 4 de 8.010 antes (falsos positivos del patrón en el pasado: 0,05 %).

| Departamento | Confirmados | Candidatos | Descartados | Valor en crisis (mil millones) |
|---|---:|---:|---:|---:|
| Valle del Cauca | 135 | 429 | 0 | 140,1 |
| Risaralda | 111 | 9 | 0 | 128,0 |
| Caldas | 75 | 26 | 0 | 33,3 |
| Quindío | 38 | 10 | 1 | 5,1 |
| Antioquia | 9 | 30 | 12 | 12,6 |
| Chocó | 12 | 4 | 1 | 11,0 |

Los 429 candidatos de Valle son en su mayoría contratos de personal de la Secretaría de Gestión del Riesgo de Cali: por eso `CANDIDATO` es una marca separada y el motivo lo dice. Bogotá, Meta, Casanare y Arauca firmaron urgencias en el periodo, pero están fuera del ámbito del decreto: `DESCARTADO`.

## 5. Precio unitario de referencia (TVEC, `db/queries/21_precios_referencia_item.sql`)

De 26.769 líneas leídas (4.102 órdenes), 1.358 casan con un ítem del catálogo por `precio_item_regla` (patrón, exclusiones y unidad: «colchoneta» sí, «colchoneta de yoga» no). Nacional, pre-crisis:

| Ítem | n | Proveedores | p10 | p50 | p90 | p90/p50 | Techo del catálogo | p50 / techo |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| COBIJA | 227 | 23 | 38.200 | 40.190 | 113.504 | 2,82 | 45.000 | 0,89 |
| COLCHONETA | 422 | 15 | 111.860 | 240.680 | 333.900 | 1,39 | 120.000 | **2,01** |
| FILTRO_AGUA | 47 | 11 | 189.379 | 408.051 | 992.700 | 2,43 | 260.000 | 1,57 |
| KIT_COCINA | 28 | 8 | 201.705 | 587.990 | 1.010.101 | 1,72 | 210.000 | **2,80** |
| KIT_PAUX (botiquín) | 618 | 27 | 50.506 | 258.800 | 947.059 | 3,66 | 95.000 | **2,72** |
| CARPA_4P, MERCADO | 2 y 1 | — | | | | | | insuficiente |

BOLSA_AGUA y FLETE_10T no tienen ventas casables en la TVEC (la bolsa de agua sale en «caja de 6 L»). Sin `suficiente`, la consulta 08 sigue con el techo.

## 6. Línea base pre-crisis contra crisis (`db/queries/19_linea_base_pre_vs_crisis.sql`)

Valor **total** por contrato (no unitario), nacional:

| Tipo de contrato | n pre / crisis | p50 pre | p50 crisis | Razón | Plazo p50 pre → crisis (días) |
|---|---:|---:|---:|---:|---|
| Prestación de servicios | 3.478 / 585 | 16,8 M | 11,3 M | 0,67 | 91 → 49 |
| Suministros | 1.031 / 71 | 83,9 M | 220 M | 2,62 | |
| Compraventa | 978 / 17 | 72,1 M | 190,8 M | 2,65 | |
| Obra | 770 / 67 | 449,9 M | 806,5 M | 1,79 | 105 → 72 |

| Rubro sugerido | n pre / crisis | p50 pre | p50 crisis | Razón |
|---|---:|---:|---:|---:|
| ALB (albergue) | 1.084 / 148 | 300 M | 245,3 M | 0,82 |
| ALI (alimentación) | 270 / 42 | 73 M | 88,2 M | 1,21 |
| LOG (logística) | 414 / 35 | 106,6 M | 45 M | 0,42 |
| SAL (salud) | 809 / 7 | 94,7 M | 100 M | 1,06 |
| AGUA | 123 / 3 | 62 M | 365 M | insuficiente |

Las compras de bienes del sismo son contratos más grandes y más cortos que una urgencia típica; la prestación de servicios es más chica (más contratos de personal por menos tiempo).

## 7. Calibración de umbrales (`db/queries/20_calibracion_umbrales.sql`)

Fracción de casos **normales** (pre-crisis) que dispararía cada regla:

| Regla | Clave | Antes | Alertaba | p90 / p95 / p99 del histórico | Ahora | Alerta |
|---|---|---:|---:|---|---:|---:|
| C2 concentración (entidades-año con ≥ 5 contratos, n = 286) | `oc_concentracion` | 0.30 | 76,6 % | 0,76 / 0,84 / 0,97 | **0.70** | 15,0 % |
| C4 monto atípico (5.303 contratos en 137 UNSPSC con ≥ 10) | `oc_monto_multiplo` | 5 | 12,9 % | 7,3 / 16,5 / 100,2 | **15** | 5,4 % |
| C4 severidad alta | `oc_monto_severidad_alta` | 100 | 1,0 % | = p99 | 100 | 1,0 % |
| C1 fraccionamiento (3 en 7 días, 7.515 contratos) | `oc_fracc_min_contratos` | 3 | 0,69 % | 1 / 1 / 2 | 3 | 0,69 % |
| Sobreprecio alerta (1.019 compras TVEC, cohorte ítem + descripción, n ≥ 5) | `sobreprecio_alerta` | 1,20 | 7,5 % | 1,17 / 1,27 / 1,77 | 1,20 | 7,5 % |
| Sobreprecio retención | `sobreprecio_bloqueo` | 1,50 | 2,6 % | | 1,50 | 2,6 % |

- En crisis, C4 con el umbral nuevo mira 707 contratos: p50 de la razón 0,9 y p90 4,35; los contratos del sismo no son atípicos en monto frente a su UNSPSC.
- C1 en crisis: 0 casos de 3 contratos entidad-proveedor en 7 días (10 pares de 2).
- Sobreprecio sin separar presentaciones (cohorte = ítem del catálogo entero): alertaría al 38,7 %. Los umbrales de §4 solo valen con cohortes equivalentes.
- **Prima de emergencia** (`prima_emergencia` 1,10): 18 productos idénticos comprados en la TVEC el año antes del sismo y después subieron una mediana de +13,5 % (p25 +3,7 %, p75 +17,4 %; solo 1 sobre +20 %), inflación incluida. 1,10 queda dentro de lo observado: no se cambia.

## 8. Hallazgos

1. **Tres precios techo del catálogo están por debajo del mercado**: la mediana TVEC es 2,0× el techo de COLCHONETA, 2,7× el de KIT_PAUX y 2,8× el de KIT_COCINA. Con esos techos, la retención por sobreprecio pararía compras a precio normal (decisión de política, ADR 0009).
2. **Dos umbrales alertaban sobre lo normal**: C2 en el 76,6 % de las entidades-año y C4 en el 12,9 % de los contratos. Calibrados al p85 y p95.
3. **La crisis cabe en 940 contratos y $350.800 millones** (388 confirmados + 552 candidatos), el 70 % del valor en Valle y Risaralda.
4. **El 22,5 % de los contratos tiene el nombre de su entidad escrito distinto** y el 4,9 % el NIT con dígito de verificación: sin estandarizar, la concentración por entidad (C2) se partía.
5. **Las compras del sismo son 2,6× más grandes y la mitad de largas**: mediana de suministros 83,9 M → 220 M, plazo de prestación de servicios 91 → 49 días.

## 9. Régimen de contratación (NORMATIVA §7.2)

`v_contratos_std.regimen` (regla en PARAMETROS §20) sobre los 17.245 contratos:

| Régimen | Contratos | Valor (mil millones) | Desde el 10-ago | Valor desde el 10-ago |
|---|---:|---:|---:|---:|
| `URGENCIA_MANIFIESTA_ORDINARIA` | 8.583 | 11.813,7 | 370 | 917,8 |
| `ORDINARIO` | 6.923 | 427,0 | 505 | 22,2 |
| `ESPECIAL_DESASTRE` | 1.027 | 1.140,6 | 0 | 0 |
| `URGENCIA_MANIFIESTA_DL1420` | 712 | 268,7 | 712 | 268,7 |

- Los 7.950 contratos nuevos suman $1,57 billones; 1.019 no tienen fecha de firma ni de inicio (todos los de Fiduprevisora menos uno: solo publican fecha de fin) y quedan `SIN_FECHA`, fuera de la línea base.
- **El FNGRD no aparece contratando para el sismo en los datos abiertos.** La cuenta de Fiduprevisora como vocera del FNGRD (NIT 860525148, 1.011 contratos, $991.100 millones, el régimen del caso carrotanques) no tiene un solo objeto que nombre el sismo, y su último contrato termina antes de 2027 salvo 10. La cuenta «FNGRD» (NIT 900978341) tiene un contrato (vacunación, mínima cuantía). Lo que el FNGRD contrate en la subcuenta «Sismo 2026» hay que buscarlo fuera de `jbjy-vk9h` (SECOP II procesos o la fiduciaria).
- La UNGRD contrata su funcionamiento por el Estatuto General (307 contratos `ORDINARIO`); el régimen especial es de la fiduciaria.
- Las urgencias del sismo se parten en 712 `DL1420` (firmadas desde el 17-sep en el ámbito) y 370 ordinarias (antes del 17-sep o fuera del ámbito): las segundas necesitan acto propio de urgencia y van a control fiscal automático (Ley 80 art. 43).
- `v_linea_base_unspsc` y la calibración (§7) siguen solo con urgencia manifiesta (`es_urgencia`): sus cifras no cambian. Los agentes C1–C5 leen `v_contratos`, que ahora incluye los contratos del SNGRD.

## 10. Límites

- SECOP no publica precio unitario: la referencia externa sale solo de la TVEC (grandes superficies y acuerdos marco), que es lo que las entidades compran con el Decreto 1420/2026, no del mercado local.
- La TVEC trunca las órdenes largas a 10 líneas («N líneas más»): esas no se leen.
- La consulta 08 rotula la referencia externa como `SECOP` aunque venga de la TVEC (la columna `fuente` de `precios_referencia` lo dice).
- El ámbito es departamental; el decreto no lista los 471 municipios (remite al Reporte Situacional 36 de la UNGRD).
