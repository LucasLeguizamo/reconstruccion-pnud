# Fuentes: qué se consulta en vivo y para qué regla

Herramientas del conector MCP de Croma **confirmadas el 12-dic-2026** (listado del servidor `api.croma.run/mcp`, 524 herramientas). La API REST usa los mismos servicios con la forma `POST /co/{fuente}/{endpoint}/v1` (SPEC §1.1). El respaldo legal de cada regla está en [NORMATIVA.md](NORMATIVA.md) y los números en [PARAMETROS.md](PARAMETROS.md).

## 1. Proveedor

| Dato | Herramienta de Croma | Regla | Nota verificada |
|---|---|---|---|
| Matrícula, fecha de creación, CIIU, renovaciones, estados financieros | `rues_entity_by_nit`, `rues_entities_by_name` | S1, S2, S7 | `registration_status: ACTIVA` solo indica que no está cancelada; la renovación al día se ve en `last_renewed_year` (vence el 31 de marzo). |
| Representantes legales | `rues_entity_by_nit` → `related_parties` | S5 | Son **representantes legales, no socios**: RUES no publica accionistas. |
| Socios de empresas vigiladas | `supersociedades_shareholders`, `supersociedades_ownership_search` | S5 (ampliación) | Solo cubre empresas vigiladas por Supersociedades. |
| Historial en compras públicas, mayor contrato, sanciones | `secop_profile` | S3, S4, S8 | Una sola llamada por NIT o cédula; es el punto de partida. |
| Sanciones en SECOP | `secop_sanctions_search` | S8 | |
| Responsabilidad fiscal | `contraloria_fiscal_records` | S8 | |
| Antecedentes disciplinarios | `procuraduria_disciplinary_records` | S8 | |
| Proveedores registrados | `secop_suppliers_search` | S3 | |

## 2. Contratos y precios

| Dato | Herramienta de Croma | Regla |
|---|---|---|
| Contratos y precios de referencia | `secop_contracts_search`, `secop_contract`, `secop_processes_search` | PARAMETROS §4 (sobreprecio), agentes C1 a C5 |
| **Adiciones, prórrogas y modificaciones**, con el valor y los días agregados | `secop_modifications_search` (ordenable por `value_desc`) | Agente candidato **C6**: adiciones > 50 % (NORMATIVA §3.2) |
| Documentos del expediente | `secop_documents`, `secop_document` | Soporte del envío a la Contraloría (NORMATIVA §3.5) |
| Planes anuales de adquisiciones | `secop_plans_search` | Contexto |
| Conceptos de Colombia Compra Eficiente | `ancp_cce_conceptos_search`, `ancp_cce_concepto` | Respaldo jurídico |

## 3. Factura

| Dato | Herramienta de Croma | Regla | Nota verificada |
|---|---|---|---|
| Validar una factura por CUFE | `dian_electronic_document` (CUFE + NIT del emisor o receptor) | D1 y validación de factura | Devuelve emisor, receptor, totales, impuestos, tenedor legítimo y eventos (030, 032, 033…). `found: false` significa que el CUFE no existe con ese NIT. La respuesta se guarda 24 horas. Cuesta 10 créditos (SPEC §1). |

## 4. Normas y territorio

| Dato | Herramienta de Croma | Uso |
|---|---|---|
| Texto vigente de leyes, decretos y resoluciones | `funcion_publica_norms_search`, `funcion_publica_norm` | Verificar NORMATIVA. Ejemplos: Decreto 1422 de 2026 (id `280159`), Decreto 1261 de 2026 (id `280116`), Decreto Legislativo 1420 de 2026 (id `280157`), Ley 1474 de 2011 (id `43292`), Ley 1523 de 2012 (id `47141`), Ley 1150 de 2007 (id `184686`), Ley 80 de 1993 (id `304`), Ley 2195 de 2022 (id `175606`), Constitución (id `4125`). Las páginas `norma.php?i=<id>` se leen sin créditos. |
| Categoría del municipio y otros indicadores | `terridata_indicators_search`, `terridata_series` | Monto del apoyo de la UNGRD por categoría (NORMATIVA §4) [POR VERIFICAR: confirmar que TerriData trae la categoría vigente]. |
| Población y pobreza por municipio | `dane_census_municipalities`, `dane_municipal_ipm` | Contexto del impacto por municipio. |
| Búsqueda y lectura de páginas oficiales | `web_search`, `extract_markdown` | Resoluciones que no están en el Gestor Normativo (UNGRD, MinVivienda). |

## 5. Fuentes oficiales leídas para NORMATIVA

- Función Pública, Gestor Normativo: Decretos 1261 y 1422 de 2026; Ley 1474 de 2011, arts. 83-84.
- UNGRD: [Res. 0765 de 2026](http://portal.gestiondelriesgo.gov.co/Documents/Resoluciones/RESOLUCION_0765_DEL_26_DE_AGOSTO_DEL_2026.pdf). Las 19 resoluciones de transferencia del FNGRD a los FIC del sismo (0767–0954), con la URL de cada una, están en `db/fuentes/fngrd_sismo_transferencias.csv` (ADR 0018); los procesos del operador de pago de cada FIC, en `db/fuentes/fngrd_sismo_operadores.csv` (estado del día desde `p6dx-8zbt`); el índice es el [portal de resoluciones](http://portal.gestiondelriesgo.gov.co/Paginas/Resoluciones.aspx) y el [repositorio](https://repositorio.gestiondelriesgo.gov.co).
- UNGRD, respuesta a la Cámara del 18-oct-2026 (radicado 2026EE19247): [PDF](https://www.camara.gov.co/wp-content/uploads/2026/10/control_politico/respuestas/8049/Respuesta-UNGRD.-Prop-No.-05-oct.-21-26.pdf). Confirma que el FNGRD no ha celebrado contratos del Decreto 1171.
- MinVivienda: [Res. 869 de 2026](https://minvivienda.gov.co/sites/default/files/normativa/0869-2026_.pdf) y la [convocatoria de vivienda nueva](https://minvivienda.gov.co/sala-de-prensa/minvivienda-abre-convocatoria-para-que-familias-damnificadas-por-el-sismo-del-10-de-agosto-accedan-subsidios-para-vivienda-nueva).
- DIAN: [Res. 000165 de 2023](https://www.dian.gov.co/normatividad/Normatividad/Resoluci%C3%B3n%20000165%20de%2001-11-2023.pdf) y el anexo técnico 1.9.
- PNUD: [How we buy](https://www.undp.org/procurement/doing-business-undp/how-we-buy) (umbrales de compra).
- Colombia Compra Eficiente: [Decreto 1420 de 2026](https://www.colombiacompra.gov.co/archivos/30211).
- Régimen especial (NORMATIVA §7): Constitución arts. 29, 209, 215 y 267; Ley 80 arts. 6, 23, 40, 42 y 43; Ley 1150 arts. 2, 6, 13 y 20; Ley 1474 arts. 2, 27 y 90; Ley 1523 arts. 47-48, 50, 55-66; Ley 2195 arts. 12, 13 y 53; Corte Constitucional C-162 de 2020; Consejo de Estado, rad. 76001-23-31-000-2001-03258-01 y 25000-23-36-000-2012-00730-01; CCE C-798 y C-1624 de 2026; Contraloría, [comunicado 058 de 2024](https://www.contraloria.gov.co/w/058.-cgr-declara-de-impacto-nacional-presuntos-hechos-irregulares-en-la-adquisici%C3%B3n-de-40-carrotanques-para-distribuir-agua-potable-en-la-guajira-abre-proceso-de-responsabilidad-fiscal-a-exdirectivos-de-la-ungrd-y-otros-y-decreta-embargos-en-su-contr).

## 6. Pendiente
- Umbral de micro-compra del PNUD aplicable a la oficina de Colombia (POPP v19).
- Artículo vigente de la Ley 1952 de 2019 que recoge la falta por certificar como recibido lo no ejecutado.
- Que TerriData devuelva la categoría municipal vigente.
- Cómo registra SECOP II los contratos del FNGRD por el art. 66 de la Ley 1523 (modalidad o justificación), para ampliar la ingesta.
- Lista oficial de precios o APU para el sismo (UNGRD, MinVivienda, INVÍAS o los catálogos de emergencia de CCE).

## 7. Canal oficial de la Contraloría para la PQR (ADR 0012)

Verificado el 12-dic-2026 en el sitio de la Contraloría General de la República. **El sistema no se conecta a ninguno**: una persona radica.

| Canal | Dato | Fuente |
|---|---|---|
| SIPAR (formulario en línea de denuncias y PQRD; sin cuenta: «usuario no registrado» → «registrar solicitud» → «denuncia»; también desde el celular; sin costo) | `https://denuncie.contraloria.gov.co:8443/sipar/` (respondió HTTP 200). Es `pqr_canal_url` (PARAMETROS §20). | [Denuncias y otras solicitudes PQRD](https://www.contraloria.gov.co/web/guest/denuncias-y-otras-solicitudes-pqrd) |
| Consulta del radicado | página «Consulte su radicado» | [contraloria.gov.co](https://www.contraloria.gov.co/atencion-al-ciudadano/consulte-su-radicado) |
| Correo y teléfonos | `cgr@contraloria.gov.co`; líneas gratuitas 199 y 01 8000 910060; PBX 601 518 7000 | idem |
| Presencial | Carrera 69 No. 44-35, Bogotá; lunes a viernes, 8:00 a 17:00 | idem |

La misma página dice que la CGR «atiende denuncias fiscales relacionadas con recursos nacionales y con entidades del mismo orden» y cita la Ley 1712 de 2014 y la Res. OGZ-0665-2018 como normas del procedimiento. [POR VERIFICAR: una compilación normativa de la JEP indica que la Res. OGZ-0665-2018 fue derogada por la Res. REG-OGZ-0893-2026; no se leyó el texto nuevo. El borrador no cita ninguna de las dos.]

