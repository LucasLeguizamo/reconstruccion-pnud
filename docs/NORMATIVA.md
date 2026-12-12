# Normativa: respaldo legal de las reglas

Este documento dice **de dónde sale cada regla**. No es fuente de parámetros: según `AGENTS.md`, los números viven solo en [PARAMETROS.md](PARAMETROS.md). Un valor de aquí se aplica únicamente cuando el equipo lo pasa a PARAMETROS (ver §5).

Etiquetas:
- **[NORMA]**: texto oficial leído y verificado el 12-dic-2026 (Gestor Normativo de Función Pública vía Croma, o el sitio de la entidad). Puede bloquear.
- **[DISEÑO]**: decisión nuestra, configurable. Se dice así en el pitch.
- **[POR VERIFICAR]**: sin texto oficial leído en la sesión. No se cita como norma.

Valor base 2026: **SMMLV = $1.750.905** [NORMA: Decreto 1469 de 2025].

---

## 1. Marco del sismo del 10 de agosto de 2026

| Norma | Qué dice y por qué nos importa |
|---|---|
| **Decreto 1171 de 2026** (11-ago) | Declaratoria de desastre nacional [NORMA, citado en la Res. UNGRD 0765, art. 2]. Es el marco de la urgencia manifiesta. |
| **Decreto Legislativo 1261 de 2026** (19-ago), adicionado por el **1348** | Estado de emergencia económica, social y ecológica [NORMA]. Define el ámbito territorial de las medidas. |
| **Decreto 1420 de 2026** | Medidas de contratación para el sismo [NORMA]: (a) la urgencia se entiende probada; (b) las **adiciones pueden superar el 50 %** si tienen conexidad con el sismo; (c) los catálogos de emergencia **admiten proveedores nuevos**, previa verificación de requisitos; (d) compras en grandes superficies hasta la menor cuantía de la entidad. Aplica en los municipios de la emergencia. [Fuente: CCE](https://www.colombiacompra.gov.co/archivos/30211) |
| **Decreto Legislativo 1422 de 2026** (17-sep) | Medidas de vivienda [NORMA]. Art. 2: cubre a personas **naturales y jurídicas** con afectación acreditada; la ausencia inicial en un registro no impide acreditarla por otros medios. **Art. 7: los subsidios de distintas fuentes pueden concurrir hasta el 100 % de la solución, sin doble financiación de un mismo componente.** [Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=280159) |
| **Ley 1523 de 2012** | Sistema Nacional de Gestión del Riesgo. Los recursos y prioridades de la respuesta se ordenan en el **plan de acción específico** de quien coordina la emergencia (art. 61) [NORMA]. Ninguna ley fija pesos por rubro. |
| **Contraloría, Res. 0075 de 2026** | Plan especial de vigilancia de los recursos del sismo, 2026-2030 [NORMA]. Es el auditor que recibirá lo que el libro registra. |

## 2. Reglas del repo y su respaldo

| Regla (PARAMETROS) | Respaldo | Qué sugerimos |
|---|---|---|
| §1 Pesos por rubro | **[DISEÑO]**. Salen del plan de acción específico (Ley 1523, art. 61), no de una ley. | En el pitch: "los pesos los fija quien coordina; el sistema los hace cumplir y registra cada cambio". |
| §2 Reprogramación y cambio de topes | **[DISEÑO]** sobre la Ley 1523: el plan de acción se ajusta durante la emergencia. | Sin cambios. |
| §5 S1, empresa creada hace menos de 90 días | El Decreto 1420 **admite** proveedores nuevos [NORMA]. | Aclarar en la UI que S1 **limita** el monto; no excluye al proveedor. |
| §5 Inscripción tardía (10 % / 3 % del tope) | **[DISEÑO]**. El reto pide "monto máximo menor" para quien llega tarde. | Anclarlo además a las cuantías de ley (§3.1): proveedor sin contratos en SECOP hasta la mínima cuantía, salvo segunda firma. |
| §5 S5, vínculos por representante legal | RUES vía Croma devuelve `related_parties`, que son **representantes legales, no socios**: el registro no publica accionistas [verificado en la descripción de la herramienta]. | S5 funciona para el representante legal. Para socios, solo empresas vigiladas por Supersociedades (`supersociedades_shareholders`). |
| §5 S8, sanciones y antecedentes | Ley 1474, art. 2: inhabilidad de quienes financiaron campañas con aportes superiores al 2,0 % [NORMA]. | Señal candidata, si se consigue la fuente de aportantes. |
| §3 D1, CUFE repetido | **[NORMA]** DIAN, Res. 000165 de 2023 (compilada en la Res. 227 de 2025), arts. 1.8 y 30: el CUFE identifica **de manera inequívoca** cada factura electrónica y se calcula con SHA-384 sobre sus datos (anexo técnico 1.9). Un CUFE repetido es la misma factura. [DIAN](https://www.dian.gov.co/normatividad/Normatividad/Resoluci%C3%B3n%20000165%20de%2001-11-2023.pdf) | Sin cambios: es la regla con el respaldo más fuerte. |
| §6 Constancia de recibido | **[NORMA]** Ley 1474, art. 83: la entidad debe vigilar la ejecución con un **supervisor o interventor**. Art. 84, par. 1: es falta gravísima "certificar como recibida a satisfacción" obra no ejecutada a cabalidad. [Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=43292) | El recibido lo firma el supervisor o interventor designado, no cualquier usuario. Encaja con los roles de PARAMETROS §17. [POR VERIFICAR: la falta se incorporó a la Ley 734 de 2002, hoy reemplazada por la Ley 1952 de 2019; falta ubicar el artículo vigente.] |
| §3 D5, fraccionamiento: `fracc_umbral_cop` ≈ USD 5.000, "tope de micro-compra del PNUD" | **Desactualizado.** La página oficial del PNUD ["How we buy"](https://www.undp.org/procurement/doing-business-undp/how-we-buy) dice: micro-compra **por debajo de USD 15.000**; RFQ de USD 15.000 a 299.999; ITB o RFP desde USD 300.000. | Actualizar el umbral. [POR VERIFICAR: según una fuente secundaria, la política POPP v19 (sep-2025) fija USD 7.000 por defecto y hasta 15.000 con aprobación regional; confirmar con Tomás o en el POPP cuál aplica a la oficina de Colombia.] Convertir con la TRM del día. |
| §9 D6, gasto duplicado entre actores | **[NORMA]** Decreto 1422, art. 7: las fuentes pueden sumarse hasta el 100 % **sin doble financiación de un mismo componente**. | Citarlo: D6 deja de ser solo diseño y pasa a hacer cumplir una regla del decreto. |
| SPEC §5, Ley 1581 | [NORMA] Ley 1581 de 2012. La Res. 869 de 2026, art. 35, exige cruzar datos de hogares con sujeción a ella. | Sin cambios. |

## 3. Topes de ley que el motor aún no revisa

Son reglas candidatas. Cada una se puede alimentar con SECOP vía Croma (ver [FUENTES.md](FUENTES.md)).

### 3.1 Cuantías 2026 [NORMA]
- Menor cuantía según el presupuesto de la entidad: 1.000 / 850 / 650 / 450 / 280 SMMLV (Ley 1150, art. 2, núm. 2, lit. b).
- Para una entidad con presupuesto inferior a 120.000 SMMLV (por ejemplo, un municipio pequeño): **menor cuantía = $490.253.400** y **mínima cuantía (10 % de la menor) = $49.025.340**.

### 3.2 Adiciones ≤ 50 % del valor inicial [NORMA]
- Ley 80, art. 40, par.: las adiciones no pueden superar el 50 % del valor inicial, expresado en SMMLV.
- Excepción del sismo: el Decreto 1420 permite superarlo si hay conexidad con la emergencia.
- **Agente candidato C6**: contratos de urgencia con adiciones acumuladas mayores al 50 %. Fuente: `secop_modifications_search` (Croma), que devuelve el valor y los días agregados por cada modificación. Si no hay conexidad documentada, alerta.

### 3.3 Anticipo ≤ 50 % [NORMA]
- Ley 80, art. 40, par.: anticipo o pago anticipado hasta el 50 % del valor del contrato.
- Ley 1474, art. 91: en obra, concesión y salud por encima de la menor cuantía, el anticipo se maneja en una **fiducia**.
- Ley 1474, art. 85: la interventoría no tiene el límite del 50 % en adiciones.

### 3.4 Garantías [NORMA]
Decreto 1082 de 2015, sección de garantías:

| Amparo | Mínimo |
|---|---|
| Buen manejo del anticipo | 100 % del anticipo |
| Cumplimiento | 10 % del valor del contrato |
| Salarios y prestaciones | 5 %, por el plazo más 3 años |
| Estabilidad de la obra | 5 años |
| Responsabilidad civil extracontractual | 200 a 500 SMMLV según el valor del contrato |

En contratación directa las garantías **no son obligatorias** (CCE, concepto C-691). Por eso solo alertan, nunca bloquean.

### 3.5 Urgencia manifiesta [NORMA]
- Ley 80, art. 43: el contrato y el acto de urgencia se envían **inmediatamente** al órgano de control fiscal, que se pronuncia en 2 meses. El uso indebido es causal de mala conducta.
- Decreto 1082, art. 2.2.1.2.1.4.2: el acto de urgencia reemplaza los estudios previos.
- **Alerta candidata**: contrato de urgencia sin constancia de envío a la Contraloría.

### 3.6 Pagos [NORMA]
Ley 1150, art. 23: cada pago al contratista exige acreditar sus aportes a seguridad social. Es un soporte candidato para el estado `PAGADO`.

## 4. Apoyos a hogares (contexto y siguiente paso; fuera de la demo)

Los apoyos se entregan **por hogar**, no por persona. Las empresas afectadas acceden a crédito (por ejemplo, la línea Turismo Milagro de Bancóldex), no a subsidios de vivienda.

| Apoyo | Monto máximo | Requisitos clave | Fuente |
|---|---|---|---|
| **Apoyo económico temporal** (UNGRD, FNGRD) | Por mes, durante 3 meses, según la categoría del municipio: **1, 2 y distritos: 60 % del SMMLV ($1.050.543)**; 3 y 4: 50 % ($875.452,50); 5 y 6: 45 % ($787.907,25) | Jefe del hogar en el RUD, incluido en la certificación de residencia del alcalde y con vivienda registrada como destruida o no habitable. Estar en el RUD no basta. La identidad se cruza con la Registraduría. | [NORMA] [Res. UNGRD 0765 de 2026, arts. 3-9](http://portal.gestiondelriesgo.gov.co/Documents/Resoluciones/RESOLUCION_0765_DEL_26_DE_AGOSTO_DEL_2026.pdf) |
| **Arriendo temporal** (cajas de compensación; Fonvivienda si el hogar no está afiliado) | **0,5 SMMLV por mes ($875.453)**, igual en todos los municipios y nunca mayor al canon; hasta 12 meses; asignable hasta el 31-dic-2027 | Estar en el RUD u otro registro oficial. Ingresos < 4 SMMLV. Certificado territorial de la afectación. No ser propietario de otra vivienda. Vivienda arrendada fuera de zona de alto riesgo. Sin otro subsidio de arriendo ni alojamiento temporal en el mismo periodo. Pago directo al arrendador. **Compatible** con los demás subsidios. | [NORMA] [Res. 869 de 2026, arts. 28-30](https://minvivienda.gov.co/sites/default/files/normativa/0869-2026_.pdf) y Decreto 1422, art. 6 |
| **Vivienda nueva** (Fonvivienda) | **30 SMMLV**; hasta **90 SMMLV** con el aporte del Fondo Milagro, sujeto a aprobación | Vivienda destruida o inhabitable en Caldas, Chocó, Quindío, Risaralda o Valle. Ser propietario, poseedor durante 5 años o más, o tener leasing. Ingresos ≤ 4 SMMLV. No tener otra vivienda ni otra solución por el sismo (salvo arriendo). 4.700 cupos. | [NORMA] [MinVivienda, convocatoria del 1-dic-2026](https://minvivienda.gov.co/sala-de-prensa/minvivienda-abre-convocatoria-para-que-familias-damnificadas-por-el-sismo-del-10-de-agosto-accedan-subsidios-para-vivienda-nueva) |

Reglas candidatas si se modela el beneficiario:
- **B1**: hogar fuera del RUD u otro registro oficial: bloqueo.
- **B2**: ingresos > 4 SMMLV: bloqueo.
- **B3**: arriendo por encima del tope, del canon o de 12 meses: bloqueo.
- **B4**: dos subsidios de arriendo, o arriendo más alojamiento, en el mismo periodo; o el mismo componente pagado por dos fuentes: bloqueo (Res. 869, art. 29; Decreto 1422, art. 7).
- **B5**: apoyo de la UNGRD por encima del valor de la categoría del municipio: bloqueo (Res. 0765, art. 5).
- **B6**: el mismo documento en dos hogares: alerta [DISEÑO].

## 5. Propuestas para PARAMETROS (para decidir en equipo; no aplicadas)

1. Actualizar `fracc_umbral_cop` al umbral vigente de micro-compra del PNUD (§2).
2. Monto máximo para proveedor sin contratos en SECOP: hasta la mínima cuantía, salvo segunda firma (§3.1).
3. Agente **C6** de adiciones mayores al 50 %, con excepción por conexidad con el sismo (§3.2).
4. Recibido firmado por el rol de supervisor o interventor (§2, Ley 1474, arts. 83-84).
5. Subir la reserva del 5 % al 8 %: en la demo, el recorte de $400 M agota la reserva de $100 M. [DISEÑO]
6. Más adelante: rubro de apoyos a hogares con las reglas B1 a B6 (§4).

## 6. Otras fuentes útiles para el pitch
- DIAN, Res. 164 de 2021: beneficiario final desde el 5 % de participación.
- Open Contracting Partnership, guía de banderas rojas (2024): 73 indicadores; los umbrales los calibra cada país.
