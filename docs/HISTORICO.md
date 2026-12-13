# Histórico de contratación y precios de referencia

Qué pasó con la contratación de urgencia manifiesta antes y después del sismo del 10 de agosto de 2026, cuánto cuesta normalmente cada ítem del catálogo y con qué números se calibraron los umbrales. Decisiones en [ADR 0009](adr/0009-umbrales-de-observacion-calibrados-con-el-historico.md); parámetros en [PARAMETROS.md](PARAMETROS.md) §20 (los de §4 y §14 citan estas cifras). Cifras con corte al 12-dic-2026.

## 1. Fuentes

| Fuente | Qué trae | Cómo entra | Costo |
|---|---|---|---|
| SECOP II, datos abiertos `jbjy-vk9h` (contratos electrónicos), filtrado a justificación «Urgencia manifiesta» | 9.295 contratos 2020–2026: entidad, proveedor, objeto, UNSPSC, valor, fechas, departamento, estado, días adicionados, origen de recursos | `db/ingesta_secop.sh` → `contratos_observados` (se agregaron 12 columnas: modalidad, fecha de inicio, días adicionados, orden, sector, origen de recursos, destino del gasto, pyme, valor pendiente, duración, localización, última actualización) | 0 créditos |
| SECOP II `jbjy-vk9h`, entidades del Sistema Nacional de Gestión del Riesgo que contratan por otro régimen (NORMATIVA §7.2) | 7.950 contratos más desde 2023 (o sin fecha): FNGRD, UNGRD, Fiduprevisora como vocera del FNGRD y fondos, unidades, secretarías e institutos territoriales de gestión del riesgo | la segunda consulta de `db/ingesta_secop.sh` (NIT en `hist_sngrd_nits`, nombre con «gestión del riesgo») | 0 créditos |
| SECOP II `jbjy-vk9h`, régimen especial que nombra el sismo (ADR 0016) | 45 contratos más, firmados desde el 10-ago por cualquier entidad, por $32.158,7 millones: gobernaciones y alcaldías del ámbito, ESE, empresas de servicios públicos, convenios con ESAL y el Fondo Milagro | la tercera consulta de `db/ingesta_secop.sh` | 0 créditos |
| SECOP II, datos abiertos `p6dx-8zbt` (procesos), del SNGRD y del Fondo Milagro desde 2023 (ADR 0016) | 17.049 procesos: referencia, unidad de contratación, descripción, precio base, modalidad, estado, adjudicatario y `id_portafolio`, que cruza con `proceso_de_compra` de los contratos | `db/ingesta_procesos_secop.sh` → `procesos_observados` → `v_procesos_std` (§12) | 0 créditos |
| Tienda Virtual del Estado, datos abiertos `rgxm-mmea` (órdenes de compra) | 4.324 órdenes desde 2022 con líneas de cantidad, unidad, acuerdo marco y total: **precio unitario** | `db/ingesta_tvec.sh` → `tvec_ordenes` → `v_tvec_lineas` → `precios_referencia` (`fuente = 'TVEC'`) | 0 créditos |
| Decreto Legislativo 1261 de 2026 (y 1348), vía Croma `funcion-publica/norm` | Ámbito territorial del estado de emergencia: 16 departamentos | sembrado en `emergencia_ambito` | 1 crédito |
| SECOP vía Croma `secop/contracts-search` (2 búsquedas) | Comprobar si hay precio unitario en los contratos | no se guarda: ninguno lo trae (objetos tipo «suministro de colchonetas y almohadas…» con un solo valor total) | 2 créditos |

Créditos de Croma: **3 de 20** presupuestados (`hist_croma_presupuesto`) para la muestra de precios y **153 de 300** (`hist_procesos_croma_presupuesto`) para la muestra de procesos sin contrato (§12), registrados en `croma_llamadas` con `emergencia_id = 'historico'` y motivo (`web/scripts/historico_croma.ts`, que se niega a pasar el presupuesto). Todo se rehace con `db/historico.sh` (idempotente: las tablas son ReplacingMergeTree por su clave natural).

## 2. Calidad del índice de contratos (`db/queries/17_calidad_contratos.sql`)

`contratos_observados` queda como lo publica SECOP. Las cifras de esta sección son de los 9.295 contratos de urgencia manifiesta (antes de sumar los del SNGRD, §9). La estandarización vive en la vista `v_contratos_std` y cada problema deja una marca en `calidad`:

| Marca | Contratos | % | Regla en la vista |
|---|---:|---:|---|
| `NOMBRE_ENTIDAD_VARIANTE` | 2.095 | 22,5 | el nombre publicado difiere del canónico (el más frecuente del NIT): 810 nombres → 668 entidades |
| `VALOR_CERO` | 169 | 1,8 | valor 0: fuera de la línea base (antes 564: la ingesta leía como 0 los valores con decimales, ADR 0030) |
| `SIN_DEPTO` | 551 | 5,9 | «No Definido» y no se pudo recuperar (Alcaldía de Mocoa 269, Hospital de Candelaria 238…) |
| `NIT_CON_DV` | 456 | 4,9 | NIT publicado con dígito de verificación DIAN pegado (8903990295 → 890399029): 675 NIT → 668 |
| `SIN_FECHA_FIRMA` | 203 | 2,2 | sin fecha de firma; 17 se recuperan con la de inicio (`fecha_ref`), 186 quedan `SIN_FECHA` |
| `DEPTO_RECUPERADO` | 51 | 0,5 | «No Definido» recuperado del departamento más frecuente de la entidad (6) o del nombre de la entidad (45: «Gobernación del Chocó») |
| `FIN_ANTES_DE_INICIO` | 32 | 0,3 | fecha de fin anterior a la de inicio |
| `VALOR_ABSURDO` | 2 | 0,02 | valor ≥ `hist_valor_absurdo_cop` (Quibdó $1,74 billones para mantenimiento de colegios; un convenio de Antioquia de $907.888 millones; los dos con 0 facturado) |

**Apto para línea base**: 8.941 contratos (96 %): valor > 0, no absurdo y con fecha. El UNSPSC nunca viene vacío. Todos son contratación directa por urgencia manifiesta. Estados normalizados en `estado_grupo` (EN_CURSO, CERRADO, SUSPENDIDO, PREVIO) y departamentos en código DANE (`departamento_std`, tabla `divipola_departamentos` con alias sin tildes).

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
| `PRE_CRISIS` | 8.027 | 9.641,3 |
| `CONFIRMADO` (desde el 10-ago y el objeto nombra el sismo) | 388 | 267,9 |
| `CANDIDATO` (desde el 10-ago, departamento del ámbito, sin mención) | 551 | 110,1 |
| `DESCARTADO` (otra emergencia, p. ej. lluvias, o fuera del ámbito) | 143 | 847,0 |
| `SIN_FECHA` | 186 | 2.006,0 |

Desde el 10-ago se firmaron 1.082 contratos de urgencia; 347 mencionan el sismo, frente a 4 de 8.010 antes (falsos positivos del patrón en el pasado: 0,05 %).

| Departamento | Confirmados | Candidatos | Descartados | Valor en crisis (mil millones) |
|---|---:|---:|---:|---:|
| Valle del Cauca | 145 | 429 | 0 | 173,5 |
| Risaralda | 122 | 9 | 0 | 131,8 |
| Caldas | 77 | 26 | 0 | 34,7 |
| Quindío | 39 | 10 | 1 | 8,1 |
| Antioquia | 24 | 30 | 12 | 17,2 |
| Chocó | 13 | 4 | 1 | 11,6 |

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
| Prestación de servicios | 3.551 / 588 | 17,2 M | 11,3 M | 0,66 | 90 → 49 |
| Suministros | 1.072 / 77 | 89,6 M | 200 M | 2,23 | |
| Compraventa | 1.016 / 17 | 74,5 M | 190,8 M | 2,56 | |
| Obra | 883 / 82 | 450 M | 667,5 M | 1,48 | 101 → 69 |

| Rubro sugerido | n pre / crisis | p50 pre | p50 crisis | Razón |
|---|---:|---:|---:|---:|
| ALB (albergue) | 1.195 / 165 | 300 M | 245,3 M | 0,82 |
| ALI (alimentación) | 287 / 43 | 87,7 M | 84,8 M | 0,97 |
| LOG (logística) | 428 / 35 | 108,8 M | 45 M | 0,41 |
| SAL (salud) | 835 / 8 | 97,6 M | 104,3 M | 1,07 |
| AGUA | 131 / 3 | 63,2 M | 365 M | insuficiente |

Las compras de bienes del sismo son contratos más grandes y más cortos que una urgencia típica; la prestación de servicios es más chica (más contratos de personal por menos tiempo).

## 7. Calibración de umbrales (`db/queries/20_calibracion_umbrales.sql`)

Fracción de casos **normales** (pre-crisis) que dispararía cada regla:

| Regla | Clave | Antes | Alertaba | p90 / p95 / p99 del histórico | Ahora | Alerta |
|---|---|---:|---:|---|---:|---:|
| C2 concentración (entidades-año con ≥ 5 contratos, n = 310) | `oc_concentracion` | 0.30 | 76,6 % | 0,76 / 0,81 / 0,93 | **0.70** | 14,2 % |
| C4 monto atípico (5.591 contratos en UNSPSC con ≥ 10) | `oc_monto_multiplo` | 5 | 12,9 % | 7,6 / 17,5 / 108,3 | **15** | 5,7 % |
| C4 severidad alta | `oc_monto_severidad_alta` | 100 | 1,0 % | = p99 | 100 | 1,1 % |
| C1 fraccionamiento (3 en 7 días, 7.865 contratos) | `oc_fracc_min_contratos` | 3 | 0,69 % | 1 / 1 / 2 | 3 | 0,84 % |
| Sobreprecio alerta (1.019 compras TVEC, cohorte ítem + descripción, n ≥ 5) | `sobreprecio_alerta` | 1,20 | 7,5 % | 1,17 / 1,27 / 1,77 | 1,20 | 7,5 % |
| Sobreprecio retención | `sobreprecio_bloqueo` | 1,50 | 2,6 % | | 1,50 | 2,6 % |

- En crisis, C4 con el umbral nuevo mira 707 contratos: p50 de la razón 0,9 y p90 4,35; los contratos del sismo no son atípicos en monto frente a su UNSPSC.
- C1 en crisis: 0 casos de 3 contratos entidad-proveedor en 7 días (10 pares de 2).
- Sobreprecio sin separar presentaciones (cohorte = ítem del catálogo entero): alertaría al 38,7 %. Los umbrales de §4 solo valen con cohortes equivalentes.
- **Prima de emergencia** (`prima_emergencia` 1,10): 18 productos idénticos comprados en la TVEC el año antes del sismo y después subieron una mediana de +13,5 % (p25 +3,7 %, p75 +17,4 %; solo 1 sobre +20 %), inflación incluida. 1,10 queda dentro de lo observado: no se cambia.

## 8. Hallazgos

1. **Tres precios techo del catálogo están por debajo del mercado**: la mediana TVEC es 2,0× el techo de COLCHONETA, 2,7× el de KIT_PAUX y 2,8× el de KIT_COCINA. Con esos techos, la retención por sobreprecio pararía compras a precio normal (decisión de política, ADR 0009).
2. **Dos umbrales alertaban sobre lo normal**: C2 en el 76,6 % de las entidades-año y C4 en el 12,9 % de los contratos. Calibrados al p85 y p95.
3. **La crisis cabe en 939 contratos y $378.000 millones** (388 confirmados + 551 candidatos), el 81 % del valor en Valle y Risaralda (ADR 0030 corrigió los valores con decimales).
4. **El 22,5 % de los contratos tiene el nombre de su entidad escrito distinto** y el 4,9 % el NIT con dígito de verificación: sin estandarizar, la concentración por entidad (C2) se partía.
5. **Las compras del sismo son 2,2× más grandes y la mitad de largas**: mediana de suministros 89,6 M → 200 M, plazo de prestación de servicios 90 → 49 días.

## 9. Régimen de contratación (NORMATIVA §7.2)

`v_contratos_std.regimen` (regla en PARAMETROS §20) sobre los 17.293 contratos (valores corregidos por ADR 0030):

| Régimen | Contratos | Valor (mil millones) | Desde el 10-ago | Valor desde el 10-ago |
|---|---:|---:|---:|---:|
| `URGENCIA_MANIFIESTA_ORDINARIA` | 8.583 | 12.596,9 | 370 | 949,6 |
| `ORDINARIO` | 6.926 | 431,4 | 508 | 22,9 |
| `ESPECIAL_DESASTRE` | 1.030 | 1.304,4 | 10 | 3,6 |
| `URGENCIA_MANIFIESTA_DL1420` | 712 | 275,5 | 712 | 275,5 |
| `ESPECIAL_PROPIO` | 42 | 30,1 | 35 | 28,6 |

- **ADR 0016.** Antes el art. 66 tenía 0 contratos en la crisis porque la ingesta no traía el régimen especial fuera del SNGRD. Ahora tiene 10, por $3.591 millones: Gobernación del Quindío 1 ($2.312 M), Departamento de Antioquia 7 ($931 M), Neira 1 ($288 M) y Ciudad Bolívar 1 ($60 M). Es presunto: el art. 66 solo cubre los recursos del fondo de gestión del riesgo, y eso lo verifica A24.
- **`ESPECIAL_PROPIO`** es el régimen especial que no es el art. 66:
  - convenios con ESAL del Decreto 092 (Gobernación de Caldas «Primero la Gente», $986 M; Cali, Yotoco, San Pedro, Guacarí, Pitalito);
  - ESE, empresas de servicios públicos y de desarrollo y la Lotería de Risaralda;
  - el Fondo Milagro (DL 1379), con un convenio de $0.

- Los 7.998 contratos nuevos suman $1,77 billones; 1.019 no tienen fecha de firma ni de inicio (todos los de Fiduprevisora menos uno: solo publican fecha de fin) y quedan `SIN_FECHA`, fuera de la línea base.
- **El FNGRD no aparece contratando para el sismo en los datos abiertos** (sí publica procesos: §12). La cuenta de Fiduprevisora como vocera del FNGRD (NIT 860525148, 1.011 contratos, $1,15 billones, el régimen del caso carrotanques) no tiene un solo objeto que nombre el sismo. La plata del FNGRD para el sismo se movió por transferencias, no por contratos: ver §11 y ADR 0018.
- La UNGRD contrata su funcionamiento por el Estatuto General (307 contratos `ORDINARIO`); el régimen especial es de la fiduciaria.
- Las urgencias del sismo se parten en 712 `DL1420` (firmadas desde el 17-sep en el ámbito) y 370 ordinarias (antes del 17-sep o fuera del ámbito): las segundas necesitan acto propio de urgencia y van a control fiscal automático (Ley 80 art. 43).
- `v_linea_base_unspsc` y la calibración (§7) siguen solo con urgencia manifiesta (`es_urgencia`): sus cifras no cambian. Los agentes C1–C5 leen `v_contratos`, que ahora incluye los contratos del SNGRD.

## 10. Límites

- SECOP no publica precio unitario: la referencia externa sale solo de la TVEC (grandes superficies y acuerdos marco), que es lo que las entidades compran con el Decreto 1420/2026, no del mercado local.
- La TVEC trunca las órdenes largas a 10 líneas («N líneas más»): esas no se leen.
- La consulta 08 rotula la referencia externa como `SECOP` aunque venga de la TVEC (la columna `fuente` de `precios_referencia` lo dice).
- Las transferencias del FNGRD (§11) son un CSV curado a mano de los PDF de la UNGRD: una resolución nueva hay que agregarla. El vínculo FIC → operador también es manual, pero la ingesta avisa cuando SECOP tiene un proceso de dispersión sin vincular.
- El ámbito es departamental; el decreto no lista los 471 municipios (remite al Reporte Situacional 36 de la UNGRD).

## 11. FNGRD: la plata del sismo va por transferencias (`db/queries/22_fngrd_sismo.sql`, ADR 0018)

**Hallazgo de transparencia.** Al 12-dic-2026 el FNGRD no tiene en SECOP un solo contrato, proceso ni orden de la TVEC del sismo:

| Fuente | FNGRD, Fiduprevisora vocera y UNGRD desde el 10-ago |
|---|---|
| SECOP II contratos (`jbjy-vk9h`) | 0 del sismo |
| SECOP II procesos (`p6dx-8zbt`) | 363 del FNGRD por $3,48 billones de precio base, 0 del sismo, 0 adjudicados. Los mayores son del Frente Frío (`9677-PPAL022`, Decreto 464): $1,32 billones a Fonvivienda (4-dic) y $974.192 millones al MEN (15-oct) |
| SECOP I (`f789-7hwg`) | 0 |
| TVEC (`rgxm-mmea`) | 2 órdenes del patrimonio autónomo FNGRD (software, aseo), 0 del sismo |
| UNGRD a la Cámara, 18-oct (radicado 2026EE19247) | «no se han celebrado contratos directos, órdenes de proveeduría ni convenios de emergencia derivados del Decreto 1171 de 2026 para publicar en el SECOP II» |

**Lo que sí hay: 19 resoluciones de la UNGRD** (ordenadora del gasto del FNGRD) que transfieren a 7 Fondos de Inversión Colectiva de Fiduprevisora, uno por territorio, para el apoyo económico temporal de la Res. 0765 (3 meses, 45–60 % del SMMLV por hogar). Leídas una a una, con la URL de cada cifra en `db/fuentes/fngrd_sismo_transferencias.csv`:

| Territorio | FIC | Actos | Transferido | Hogares en la última adición | Control |
|---|---|---:|---:|---:|---|
| Risaralda | 001001067628 | 2 | $108.888.256.679,25 | 35.512 (2.º y 3.er mes) + 21.970 (1.er mes pendiente) | CUADRA |
| Valle del Cauca | 001001067610 | 4 | $86.484.114.024,75 | 32.693 | CUADRA |
| Santiago de Cali | 001001067586 | 3 | $65.301.752.880,00 | 20.720 | CUADRA |
| Quindío | 001001067602 | 3 | $36.166.518.589,50 | 12.934 | CUADRA |
| Chocó | 001001067636 | 3 | $25.094.845.913,25 | 10.052 | CUADRA |
| Caldas | 001001067594 | 3 | $20.288.611.687,25 | 7.109 | CUADRA |
| Cauca | 001001067800 | 1 | $1.289.541.532,50 | — | CUADRA |
| **Total** | | **19** | **$343.513.641.306,50** | | |

«CUADRA» = la suma de los actos es igual, al centavo, a lo que la última resolución dice que suma el FIC. El total coincide con los $343.515 millones que la UNGRD anunció el 11-dic al completar el tercer giro (cifras por territorio redondeadas).

Hallazgos:

1. **Una corrección de $60 millones.** La Res. 0769 (Valle, 27-ago) dice $5.993.466.864 en el artículo 1; la 0887 (8-oct) lo corrige a $5.933.466.864.
2. **La subcuenta SISMO 2026 casi no se usa.** De los actos que citan rubro, solo la 0945 (Chocó, 27-oct) se carga a `6W-SISMO 2026 9677023`. Las anteriores (0769, 0774, 0889, 0898) se cargan a `6A-PPAL9677001`, con fuente «Decreto de liquidación 1477 de 2025»: presupuesto ordinario del FNGRD. El 18-oct la UNGRD dijo que a la subcuenta no se habían trasladado recursos para reconstrucción. 14 de 19 actos no citan rubro en el texto leído.
3. **La contratación derivada es territorial.** Cada gobernación o alcaldía contrata el operador de pago (Risaralda: SuperGIROS, 74 % de cobro en el primer ciclo) y legaliza ante Fiduprevisora. Esos contratos entran por la ingesta normal si son de urgencia o de un fondo de gestión del riesgo.
4. **La reconstrucción va por el Fondo Milagro** (Decreto Legislativo 1379, vocera Fiducoldex, NIT 830054060). En SECOP II aparece como «PATRIMONIO AUTONOMO FONDO MILAGRO»: 9 procesos (demoliciones e interventorías en Pereira y Cali, gerente, convenio con Fonvivienda), **todos con adjudicación $0**; en `jbjy-vk9h` un solo contrato (convenio 011 con Fonvivienda, $0). La prensa suma $7.225 millones en esos contratos con base en los documentos. Su manual de contratación (art. 74) permitió 20 días hábiles sin publicación previa en SECOP. ADR 0016 lo ingesta (contratos y procesos) con régimen `ESPECIAL_PROPIO`: §12.

### Cruce con el operador de pago (`db/queries/23_fngrd_operadores.sql`)

Cada territorio contrata un operador que entrega el apoyo a los hogares. El contrato del operador **paga el servicio de dispersión, no la plata de los hogares**. Por eso un contrato en $0 no prueba nada por sí solo: el servicio puede ser gratuito o cobrarse por comisión. La consulta mide otra cosa: cuánto de la plata girada queda escrito en SECOP y en qué campo, sea el precio base del proceso o el valor del contrato.

Cómo se arma el cruce:
- El vínculo FIC → proceso de SECOP II se cura a mano en `db/fuentes/fngrd_sismo_operadores.csv`.
- `db/ingesta_fngrd.sh` relee el estado de cada proceso en `p6dx-8zbt`. Falla si alguno no vuelve en esa corrida. También avisa si aparece un proceso de dispersión del apoyo económico temporal sin vincular, publicado desde `hist_crisis_desde`.
- `db/ingesta_secop.sh` trae los contratos de esos procesos, sea cual sea su modalidad.

La trazabilidad de cada FIC es la primera regla que se cumple, en este orden:
- `CONTRATO`: hay contrato con valor.
- `CONTRATO_SIN_VALOR`: hay contrato, pero todos valen 0.
- `PROCESO_CON_PRECIO`: no hay contrato y el proceso publica un precio base.
- `PROCESO_SIN_PRECIO`: no hay contrato y el proceso tiene precio base 0.
- `SIN_PROCESO_HALLADO`: no aparece ningún proceso del operador.

`visible` = min(transferido, max(precio base, contratado)). Corte del 12-dic-2026:

| Territorio | Transferido | Visible en SECOP | Operador en SECOP II | Trazabilidad |
|---|---:|---:|---|---|
| Risaralda | $108.888 M | $13.695 M (precio base) | SuperGIROS, contrato CO1.PCCNTR.9964246 «Modificado», valor $0 | `CONTRATO_SIN_VALOR` |
| Valle del Cauca | $86.484 M | $0 | SuperGIROS, proceso CO1.REQ.11032727 en «Evaluación» | `PROCESO_SIN_PRECIO` |
| Santiago de Cali | $65.302 M | $0 | SuperGIROS y MOVii «a título gratuito», 2 procesos «Publicado» | `PROCESO_SIN_PRECIO` |
| Quindío | $36.167 M | $36.167 M (precio base) | SuperGIROS, 2 procesos «Publicado» | `PROCESO_CON_PRECIO` |
| Chocó | $25.095 M | $0 | — | `SIN_PROCESO_HALLADO` |
| Caldas | $20.289 M | $0 | SuperGIROS, contrato CO1.PCCNTR.10049270 «Modificado» (+87 días), valor $0 | `CONTRATO_SIN_VALOR` |
| Cauca | $1.290 M | $0 | — | `SIN_PROCESO_HALLADO` |
| **Total** | **$343.514 M** | **$49.861 M (14,5 %)** | 7 procesos, 2 contratos | |

5. **$293.652 millones (85,5 %) de lo girado no aparecen en ningún campo de valor de SECOP**: ni como precio base ni como valor de contrato. Los únicos dos contratos con el operador valen $0 y siguen en $0 después de sus modificaciones. Quién recibió cuánto solo se puede seguir con los reportes de legalización ante Fiduprevisora (Res. 0898, art. 7: base de pagos y soportes de dispersión por hogar). Esos reportes no están en datos abiertos.
6. **Los precios base de Quindío calcan las resoluciones de la UNGRD.** El primer proceso es exactamente la Res. 0767 ($1.282.713.003). El segundo ($34.883.805.586) es la suma de la 0890 y la 0952 sin los 50 centavos. Esto confirma el vínculo FIC → operador. El precio base de Risaralda queda $1 por debajo de la Res. 0770, la primera transferencia; la adición de la Res. 0943 ($95.193 M) no aparece en SECOP.
7. **En Chocó y Cauca no se halló ningún proceso ni contrato del operador ($26.384 millones).** Se buscó así el 12-dic-2026, desde el 10-ago:
   - SECOP II procesos (`p6dx`) y contratos (`jbjy`), por departamento, con «APOYO ECON» o «DISPERS» en el objeto, o con un operador conocido como proveedor (SuperGIROS, Efecty, MOVii, Apostar, Matrix, SuperPagos);
   - SECOP I (`f789`), por objeto.
   
   Lo único que salió fueron obras de vivienda «dispersa», kits, maquinaria y evaluaciones de viviendas. Nada de dispersión del apoyo económico.
8. Los contratos de Pereira con Apostadores de Risaralda (CO1.PCCNTR.9915421 y 10214340, también en $0) dispersan ayudas municipales a vendedores informales y artistas. No usan plata del FNGRD y quedan fuera del cruce.

## 12. Procesos contra contratos (`v_procesos_std`, consultas 36 y 43, ADR 0016)

Un proceso publicado en SECOP II tiene contrato si alguno de `contratos_observados` trae `proceso_de_compra` igual a su `id_portafolio`. El cruce es exacto: un proceso en estado «Publicado» nunca tiene contrato (4.357 de 4.357). El rezago de proceso a firma, en 7.440 pares, tiene p50 0, p90 4, p95 23 y p99 69 días. Por eso un proceso se cuenta como «sin contrato» solo después de 30 días publicado (`aud_proceso_sin_contrato_dias`).

**Clasificación**, con reglas explicables (PARAMETROS §20):

| Ámbito | Clase | Procesos de la crisis | Sin contrato | Antes de la crisis | Sin contrato |
|---|---|---:|---:|---:|---:|
| `SNGRD` | `COMPRA` | 1.246 | 381 | 11.738 | 4.240 |
| `SNGRD` | `CONVENIO` | 22 | 16 | 170 | 84 |
| `SNGRD` | `TRANSFERENCIA` (aparte) | 9 | — | 6 | — |
| `SNGRD` | `NO_CONTRACTUAL` | 13 | — | — | — |
| `FONDO_SISMO` (Fondo Milagro) | compra y convenio | 9 | 8, todos en plazo | — | — |
| `AJENO` (Fiduprevisora: FOMAG, PPL, FONECA, obras por impuestos, su funcionamiento) | fuera | 178 | — | 3.370 | — |

- **Transferencias.** Los nueve procesos de transferencia de la crisis suman $2,53 billones de precio base y **no son del sismo**. Los de $1,32 billones a Fonvivienda y $974.000 M al MEN son del Frente Frío (Decreto 464 de 2026). Hay también $221.000 M a la UAPA (PAE) y la entrega a título gratuito de carrotanques a Defensa Civil, bomberos, Riohacha y Maicao. Las transferencias del sismo son las de §11, que no pasan por SECOP.
- **Del sismo, casi nada.** De los 355 procesos de la crisis del FNGRD, 1 nombra el sismo, 41 nombran otra emergencia ($2,60 billones) y 313 no nombran ninguna.

**A29, por entidad** (`db/queries/36_publicidad_entidades.sql`). Procesos de la crisis que esperan contrato y ya llevan 30 días, y la fracción sin contrato frente al umbral de 0,50:

| Entidad | Vencidos | Sin contrato | Tasa en la crisis | Tasa antes | Resultado |
|---|---:|---:|---:|---:|---|
| FNGRD (900978341) | 333 | 332 ($1,02 billones de precio base) | 99,7 % | 100 % (1.497 de 1.497) | razón para revisar; la brecha es de siempre |
| Fiduprevisora, contratación derivada del FNGRD | 17 | 17 ($227.300 M) | 100 % | 71,7 % (2.359 de 3.291) | razón para revisar |
| UNGRD | 6 | 0 | 0 % | 25,9 % | cumple |
| IDIGER | 96 | 13 | 13,5 % | 10,8 % | cumple |
| Cali, Secretaría de Gestión del Riesgo | 440 | 15 | 3,4 % | 2,4 % | cumple |
| Casanare, Valle, Cundinamarca | 202 | 1 | 0–1,4 % | 0,9–9,2 % | cumple |
| Fondo Milagro | 0 | — | — | — | cumple: sus 8 procesos sin contrato aún están en plazo |

Es una **razón para revisar** la publicidad (Ley 1150 art. 13 inc. 2), no una conclusión. No encontramos el contrato electrónico. Puede estar como documento del proceso, o el FNGRD formaliza por fuera del módulo de contratos.

**A23, por proceso** (`db/queries/43_procesos_sin_contrato.sql`): 378 procesos por $1,25 billones de precio base.
- FNGRD: 293 sin mención de emergencia ($933.800 M), 38 de otra emergencia ($87.100 M) y 1 del sismo ($500 M).
- Fiduprevisora: 17.
- Cali: 15.
- IDIGER: 13.
- Casanare: 1.

Muchos son publicaciones de órdenes viejas, no contratación nueva:
- 245 de los 332 del FNGRD tienen una referencia de 2025 o antes ($877.700 M). 18 son «RATIFICACIÓN» de órdenes de proveeduría previas, como los carrotanques SMD-GS-CTQ-023-2024.
- Los 17 de Fiduprevisora tienen referencias desde 2017.
- El mayor, CO1.REQ.10941218 ($358.400 M), es una orden de proveeduría de carrotanques por la sequía de 2024 en Santander, publicada el 28-ago-2026.

**Muestra con Croma (153 de 300 créditos)**, ledger `croma_llamadas` con motivo `procesos: …`, para saber si el contrato está fuera de `jbjy-vk9h`:
- 20 `contracts-search` y 20 `awards-search` por referencia, sobre los 20 de mayor precio base: 0 resultados.
- 10 `secop/process` en vivo, sobre los 10 mayores: todos existen, 0 adjudicaciones, 0 contratos.
- 1 `secop/documents` (10 créditos): 0 documentos.
- 2 `contracts-search` por NIT desde el 10-ago en SECOP I y II: el FNGRD tiene 1 contrato (vacunación, $43,95 M), Fiduprevisora 0.
- 1 `processes-search`.
- Gratis: ninguna de las 20 referencias está como `referencia_del_contrato` en `jbjy-vk9h`.

No encontramos contrato para ninguno de los procesos de la muestra.

**Límites.**
- El precio base del FNGRD trae valores absurdos (un convenio de 2025 por $44,8 billones): las sumas sirven para ordenar, no para totalizar.
- `nombre_del_procedimiento` y el nombre del adjudicador no se ingestan. Un adjudicatario persona natural se guarda como hash (Ley 1581).
- Los contratos de Fiduprevisora en `jbjy-vk9h` no traen la unidad de contratación: sus contratos de FOMAG siguen como `ESPECIAL_DESASTRE` (límite de ADR 0009).
