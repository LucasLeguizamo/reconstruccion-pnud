# ADR-0029: Entidades que SECOP llama persona natural van por la ruta de empresa; A32 para la persona natural con contrato de cuantía atípica

**Estado**: Aceptada (calibración preliminar)
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) (disciplina de ruido) · [0024](0024-persona-natural-efectiva-ley-1581.md) (persona natural efectiva) · [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) (`aud_alcance_Axx`) · [0028](0028-contratista-sin-identificacion-a31.md) (A31) · [PARAMETROS.md](../PARAMETROS.md) §18 y §21

## Contexto

El jurado señaló que `CO1.PCCNTR.10163039` ($19.670 M, Secretaría de Gestión del Riesgo de Cali) salía `SIN_HALLAZGOS`. Es un convenio del Decreto 092 de 2017 («Aunar esfuerzos técnicos, humanos, administrativos y financieros…»), cuya contraparte debe ser una entidad sin ánimo de lucro, y quedaba como persona natural: saltaba todas las reglas de contratista.

**Causa.** SECOP no tiene un campo «es persona natural». La ingesta hacía `persona_natural = tipodocproveedor != 'NIT'`, y guardaba el proveedor como `PN-<hash>` y `Persona natural` antes de que ninguna regla viera el nombre o el documento. Toda entidad que firma con otro tipo de documento (`No Definido`, `Otro`, o `Cédula de Ciudadanía` mal elegido) se volvía persona natural. `pn_efectiva` (ADR 0024) solo corregía el caso contrario, la cédula escrita como NIT, y nunca podía rescatar a quien ya estaba hasheado.

## Medición (SECOP jbjy-vk9h leído contra la base, el 13-dic-2026; sin Croma)

Contratos de la crisis (985) con `persona_natural_efectiva = 1`: **634 contratos, $74.285 M** (620 con `persona_natural = 1`, $73.115 M, y 14 que `pn_efectiva` ya detectaba como cédula-NIT). De ellos, 14 por encima de $1.000 M suman $51.388 M; 10 estaban en `SIN_HALLAZGOS` y 4 en `BAJO`.

Para los 14 se leyó de SECOP el tipo de documento, el largo y el primer dígito del documento, `es_grupo` y la modalidad (no se guardó ningún nombre ni documento):

| Contrato | Valor | Tipo de documento en SECOP | Documento | Qué es |
|---|---:|---|---|---|
| `CO1.PCCNTR.10163039` | $19.670 M | `No Definido` | sin documento | unión temporal (`es_grupo = Si`), Decreto 092, «aunar esfuerzos» |
| `CO1.PCCNTR.9940710` | $8.000 M | `Otro` | NIT 901…, 9 dígitos | sociedad (SAS) |
| `CO1.PCCNTR.9940902` | $3.000 M | `Cédula de Ciudadanía` | NIT 901…, 9 dígitos | nombre «CONSTRUCTORA», sin sufijo |
| `CO1.PCCNTR.10236727` y `9995131` | $2.932 M y $2.400 M | `Cédula de Ciudadanía` | 10 dígitos que empiezan por 9, con DV válido | una misma sociedad (SAS) |
| otros 9 | $1.001 M a $2.711 M | `Cédula de Ciudadanía` | 7 u 8 dígitos | persona natural real, nombre de persona |

Patrón en los 11.454 contratos con `persona_natural = 1` del histórico (crisis y antes): el 98,5 % son cédulas con nombre de persona; **177 (1,5 %, $765.936 M) son una entidad con el tipo de documento equivocado**. Clasificados por la primera señal que los saca de persona natural (las señales se solapan: la mayoría de los grupos también trae forma de sociedad en el nombre):

| Señal | Contratos | Valor | En la crisis |
|---|---:|---:|---:|
| `GRUPO`: SECOP dice `es_grupo = Si` (consorcio, unión temporal); tipo `No Definido` 47, `Otro` 13, `Cédula` 3 | 63 | $690.015 M | 3 ($19.670 M) |
| `RAZON_SOCIAL`: nombre con forma de sociedad o ESAL (SAS, S.A., LTDA, fundación, corporación…), con documento de cédula, NIT o `Otro` | 102 | $69.728 M | 8 ($14.497 M) |
| `NIT_SOCIEDAD`: documento de 10 dígitos que empieza por 8 o 9, o de 9 dígitos 900 a 902 | 12 | $6.193 M | 2 ($3.608 M) |
| **Total reclasificado** | **177** | **$765.936 M** | **13 ($37.775 M)** |

Lo que no se reclasifica porque no hay evidencia de que no sea una persona: 3 contratos con tipo `Otro` o `No Definido` y sin otra señal ($87 M), 3 con documento de 9 dígitos que empieza por 8 o 9 fuera de 900-902, cédula y nombre sin forma de sociedad ($25 M), y 2 convenios del Decreto 092 con cédula y nombre de persona ($197 M).

## Decisión

### 1. Clasificar antes de hashear

La ingesta decide con `pn_entidad_motivo` (función de `db/schema.sql`, patrones en PARAMETROS §18) **antes** de convertir al proveedor en `PN-<hash>`. Una sola señal basta, en este orden:

1. `GRUPO`: SECOP dice `es_grupo = Si`.
2. `RAZON_SOCIAL`: el nombre trae una forma de sociedad o ESAL (`pub_pn_razon_social_patron`, la misma de `pn_efectiva`).
3. `NIT_SOCIEDAD`: el documento coincide con `pub_pn_nit_sociedad_patron` (**parámetro nuevo**): 10 dígitos que empiezan por 8 o 9, o 9 dígitos 900 a 902.
4. `DECRETO_092`: el contrato es de «Decreto 092» (`hist_regimen_esal_justificacion`, §20) y el documento no es una cédula.

Con señal: `persona_natural = 0`, el NIT y la razón social quedan como los publica SECOP, y el contrato sigue la ruta de empresa en todas las reglas (A7, A8, A15, A22, A31, Croma…). Sin señal, sigue como hasta ahora. La señal queda en `contratos_observados.proveedor_entidad_motivo`, y SECOP en `tipo_doc_proveedor` y `es_grupo`: ninguna columna es PII y `v_contratos_std` las expone, para que cada reclasificación se pueda explicar.

El patrón de NIT es deliberadamente más estricto que `pub_pn_nit_empresa_patron`: un documento de 9 dígitos que empieza por 8 (por ejemplo 80…) puede ser la cédula de una persona más su dígito de verificación. Ante la duda, sigue oculto (ADR 0024, punto 5).

`persona_natural_efectiva` y las vistas públicas no cambian: una entidad reclasificada ya tiene `persona_natural = 0` y un NIT que no coincide con la cédula, así que sus NIT y razón social se publican, como los de cualquier empresa. Las pruebas de Ley 1581 (`db/test/verificar.sh`, `web/test/publico.test.ts`) siguen verdes.

### 2. A32, persona natural con contrato de cuantía atípica

Para la persona natural que queda no hay Croma (Ley 1581): su contrato solo se ve por la cuantía.

- **A32** (`CONTRATISTA`, `CONDICIONADA`, severidad `ALTA`, 20 puntos): contrato de la crisis (`aud_alcance_A32 = CRISIS`) de una persona natural efectiva y de valor ≥ `aud_pn_cuantia_min_cop` ($1.000 M, 571 SMMLV). El texto dice el valor, los SMMLV, las veces la mediana de las personas naturales de la crisis y «razón para revisar: pedir la capacidad técnica y financiera». No lleva documento ni nombre.
- **Discrimina (ADR 0013).** Mediana de una persona natural en la crisis: $11,3 M (616 contratos con valor); la de una empresa, $263 M. A32 marca **9 contratos, 1,5 % de las personas naturales y 0,9 % de los 985 de la crisis** (0,05 % del universo), lejos del 10 % de `aud_regla_ruidosa_pct`; de ellos, 7 estaban en `SIN_HALLAZGOS` antes y ninguna otra regla los veía. Entre $1.001 M y $2.711 M; el siguiente es de $823 M, y los cinco que siguen son arriendos de inmuebles de la Alcaldía de Pereira, que una persona firma como arrendador: sin A32, un piso más bajo mezclaría contratos normales.
- **20 puntos** son justo el corte de MEDIO (`aud_nivel_medio_min`): la persona queda en «prioridad de revisión media», no en ALTO. Con 30 como A31 sería un nivel que el dato (cuantía, sin capacidad medible) no justifica.
- Cobertura: `CAPACIDAD` suma A32 (versión 2 del tipo, 42 contratos de crisis, 40 con puntos).

## Antes y después (misma caché de Croma, 0 créditos; corrida `aud-pn-1797170000`)

**Contratos que pasan a la ruta de empresa: 13 en la crisis, $37.775 M** (GRUPO 3, $19.670 M; RAZON_SOCIAL 8, $14.497 M; NIT_SOCIEDAD 2, $3.608 M); en todo el histórico, 177 contratos y $765.936 M.

| Nivel | Antes (13 contratos) | Después |
|---|---|---|
| SIN_HALLAZGOS | 9 ($32.443 M) | 3 ($939 M) |
| BAJO | 4 ($5.332 M) | 7 ($17.166 M: A22 en las sociedades sin historial, A9, A19, A15) |
| MEDIO | 0 | 1 ($19.670 M, `CO1.PCCNTR.10163039`: A31, sin identificador) |
| ALTO | 0 | 2 (los consorcios `Unidos UM` y `UM-2`: A31, A13 y A19 o A6; en SECOP el valor viene con decimales y la ingesta lo lee como $0, ver «Hallazgo aparte») |

Los 9 contratos de personas naturales sobre $1.000 M pasan de 7 `SIN_HALLAZGOS` y 2 `BAJO` a `MEDIO` (A32; uno suma A19).

Crisis (985): CRITICO 4 → 4, ALTO 9 → 11, MEDIO 34 → 44, BAJO 611 → 613, SIN_HALLAZGOS 327 → 313.

**Quedan en `NO_AUDITADO` los 13**: ninguno de los NIT tiene perfil de Croma ni está en `proveedores` (emergencia `auditoria`). Para dejarlos `AUDITADO` el ciclo (`web/scripts/auditoria.ts nuevos`, ADR 0022) necesita:

- 7 NIT con forma de NIT (`^[89][0-9]{8,9}$`): perfil SECOP (1) + RUES (10) = 11 créditos por NIT, **77 créditos** (Procuraduría, 10 más por NIT, solo si se pide). El octavo (`800215370-6`, con guion) no cumple la forma que filtra `topProveedores` y no se consultaría; con el guion quitado serían 88.
- Las 3 uniones temporales y consorcios traen «No Definido» como NIT: no se pueden consultar. Quedan con A31.

No se gastó ningún crédito: la corrida lee `proveedor_senales` y `croma_cache`, y el historial de A15 y A22 de los 7 NIT nuevos salió de SECOP Integrado (datos abiertos).

## Hallazgo aparte (no se corrige aquí)

La ingesta lee `valor_del_contrato` con `toInt64OrZero`, que devuelve 0 si SECOP lo publica con decimales («2997526019.11»). En la base, 748 contratos tienen valor 0; de ellos, **566 traen un valor mayor que cero en SECOP, por $956.199 M** en total; esos contratos no entran a A9, A10, A18 ni a ningún total, y los dos consorcios de arriba (SECOP: $3.000 M y $9.067 M) se ven como $0. No es parte de este cambio: mover los valores mueve casi todas las cifras de los ADR anteriores. **Resuelto en [ADR 0030](0030-valores-con-decimales-de-secop.md)**: con el valor corregido, los dos consorcios pasan de ALTO a MEDIO (A13 ya no los marca) y la crisis queda en 4 CRÍTICO, 9 ALTO, 48 MEDIO.

## Alternativas descartadas

- **Reclasificar en la vista (`pn_efectiva`)**: el nombre ya no existe, la ingesta lo cambia por `Persona natural` antes de guardarlo. Se necesitaba la señal en la fuente.
- **Guardar el nombre y el documento de toda persona natural**: contradice ADR 0024 (las tablas internas guardan el hash). Solo se guarda lo que ya es público: el NIT y la razón social de una entidad.
- **Tomar como empresa todo documento de 9 dígitos que empieza por 8 o 9**: incluye cédulas con DV (8 de 8 dígitos, 80…89 millones). Con 900-902 y los 10 dígitos no se pierde ninguno de los 14 casos grandes.
- **Tomar como entidad todo `Otro` o `No Definido`**: solo 3 contratos, $87 M, sin otra señal; ante la duda se oculta.
- **Reclasificar el convenio del Decreto 092 con cédula**: dos contratos con nombre de persona ($197 M). Un convenio del Decreto 092 con una persona es una rareza que merece mirarse, pero no hay evidencia de que sea una entidad; queda persona natural y oculta.
- **A32 con un piso por percentil de las personas naturales**: depende de la muestra de la crisis y se mueve con cada ingesta. Un piso en pesos es un parámetro que se puede discutir.

## Consecuencias

- Una entidad cuyo tipo de documento está mal y que no trae ninguna de las cuatro señales sigue como persona natural y oculta. Se ve menos, no se publica a nadie por error.
- Una persona con un NIT de 10 dígitos que empieza por 8 o 9 (cédula + DV son 9 dígitos; no existe en 10) o con 900-902 en 9 dígitos se publica como empresa. No se encontró ninguna entre las 11.454.
- Reingestar es idempotente: `ingesta_secop.sh` vuelve a decidir con los patrones vigentes. Un patrón nuevo se agrega como versión nueva de `pub_pn_razon_social_patron` o `pub_pn_nit_sociedad_patron`, sin tocar código.
- El histórico de la base quedó con las nuevas columnas; los contratos que no se vuelvan a leer de SECOP conservan el valor por defecto (`''`).
