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
| **Decreto 1171 de 2026** (11-ago) | Declaratoria de **situación de desastre** nacional por 12 meses, prorrogables (Ley 1523, arts. 56 y 61 y ss.); crea la subcuenta «Sismo 2026» del FNGRD [NORMA, según los considerandos del Decreto Legislativo 1420]. Activa el régimen especial de contratación de la Ley 1523, art. 66, y fija la vigencia de las medidas del Decreto Legislativo 1420. Ver §7. |
| **Decreto Legislativo 1261 de 2026** (19-ago), adicionado por el **1348** | Estado de emergencia económica, social y ecológica [NORMA]. Define el ámbito territorial de las medidas. |
| **Decreto Legislativo 1420 de 2026** (17-sep) | Medidas de contratación para el sismo [NORMA]: (a) la urgencia manifiesta se entiende comprobada, sin acto por entidad, y las entidades exceptuadas también pueden contratar directo (art. 2); (b) las **adiciones pueden superar el 50 %** con conexidad y justificación técnica, jurídica y financiera (art. 3); (c) los catálogos de emergencia **admiten proveedores nuevos**, previa verificación de requisitos habilitantes (art. 4); (d) compras en grandes superficies hasta la menor cuantía de la entidad (art. 5). Aplica en el ámbito territorial del Decreto 1261 y solo a contratos con conexidad directa. [Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=280157) · [CCE](https://www.colombiacompra.gov.co/archivos/30211). Ver §7. |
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
- Ojo: dentro del ámbito del Decreto Legislativo 1420, una adición mayor al 50 % **es legal** si tiene conexidad y justificación publicada. C6 no alerta por el porcentaje; alerta por la falta de justificación (§7.6).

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

---

## 7. Régimen especial de emergencia: qué cambia y qué no

Verificado el 12-dic-2026 con fuentes primarias: Gestor Normativo de Función Pública (Constitución, Leyes 80, 1150, 1474, 1523 y 2195, Decreto Legislativo 1420 de 2026), relatorías de la Corte Constitucional, del Consejo de Estado y de Colombia Compra Eficiente (CCE), y el comunicado 058 de 2024 de la Contraloría. Decisión de diseño en [ADR 0011](adr/0011-regimen-especial-de-emergencia.md).

### 7.1 Respuesta corta

La premisa es **correcta a medias**, y la parte incorrecta es la que convierte un análisis ordinario en una lluvia de falsos positivos:

- **Correcto.** En el sismo se puede contratar directo, sin licitación ni pluralidad de ofertas; las adiciones pueden pasar del 50 %; no se exige RUP; pueden entrar proveedores nuevos; y los contratos del Fondo Nacional de Gestión del Riesgo de Desastres (FNGRD) se rigen por el **derecho privado**. Un sistema que aplique la Ley 80 como en tiempos normales marcaría como irregulares contratos que son legales.
- **Incorrecto.** La Ley 80 **no deja de aplicar en bloque**. El Decreto Legislativo 1420 exceptúa cinco reglas puntuales y dice que «las demás disposiciones de dichas leyes conservan plena vigencia y aplicación». Y aun en el régimen de derecho privado siguen los principios de los arts. 209 y 267 de la Constitución, el régimen de **inhabilidades e incompatibilidades**, la **publicación en SECOP II** y el **control fiscal**.
- **El cuarto principio.** No hay una sola lista de cuatro. La lista que obliga en el régimen especial es la del art. 13 de la Ley 1150: los principios de la **función administrativa** (art. 209 CP: igualdad, moralidad, eficacia, economía, celeridad, imparcialidad y publicidad) y de la **gestión fiscal** (art. 267 CP: eficiencia, economía, equidad, desarrollo sostenible y valoración de costos ambientales). La Ley 80 (art. 23), que rige la urgencia manifiesta, nombra transparencia, economía y responsabilidad. **Economía** es el único que está en las tres listas; si la lista recordada es la de la Ley 80, el que falta es **responsabilidad**. «Transparencia» y «eficiencia» no están en el art. 209: la primera es de la Ley 80 y la segunda del art. 267.

### 7.2 Tres figuras distintas

| | (a) Estado de emergencia económica, social y ecológica | (b) Situación de desastre o calamidad pública | (c) Urgencia manifiesta |
|---|---|---|---|
| Norma | CP art. 215; Ley 137 de 1994 | Ley 1523 de 2012, arts. 55-66 | Ley 80, arts. 41-43; Ley 1150, art. 2, num. 4, lit. a |
| En el sismo | **Decreto Legislativo 1261** (19-ago), modificado por el 1348; medidas de contratación en el **Decreto Legislativo 1420** (17-sep) | **Decreto 1171** (11-ago): desastre nacional por 12 meses, prorrogables; subcuenta «Sismo 2026» del FNGRD | **Comprobada por el Decreto Legislativo 1420**, art. 2, para todas las entidades del ámbito |
| Quién la declara | Presidente con la firma de todos los ministros, por periodos de hasta 30 días que no suman más de 90 al año | Presidente, previa recomendación del Consejo Nacional (art. 56); gobernador o alcalde en la calamidad (art. 57) | Cada entidad, con acto administrativo motivado (art. 42). En el sismo no hace falta ese acto |
| Rango y efecto | Decretos **con fuerza de ley** que pueden modificar la Ley 80 | Facultades ordinarias: no pueden excepcionar normas con rango de ley (lo dice el propio Decreto Legislativo 1420) | Causal de contratación directa **dentro** del Estatuto General de Contratación |
| Quién contrata | Todas las entidades estatales del ámbito, incluidas las exceptuadas de la Ley 80 (Decreto Legislativo 1420, art. 2, inc. 2) | La fiduciaria del FNGRD, las entidades ejecutoras que reciben recursos del FNGRD y las entidades territoriales y sus fondos de gestión del riesgo (art. 66). Ordena el gasto del FNGRD el director de la UNGRD (art. 48, par. 1) | Cualquier entidad sometida al Estatuto |
| Régimen del contrato | Estatuto General con cinco excepciones (§7.4) | **Derecho privado** «con sujeción al régimen especial dispuesto en el artículo 13 de la Ley 1150 de 2007»; puede pactar cláusulas excepcionales | Estatuto General |
| Control | Control **automático** de la Corte Constitucional (CP art. 215, par.) | Fiscal general (CP art. 267); para entidades territoriales, el de la urgencia manifiesta (art. 66, par.) | **Control fiscal automático**: el contrato y el expediente van al órgano de control fiscal, que se pronuncia en 2 meses (art. 43) |

**Cuál aplica al sismo: las tres, al mismo tiempo, según quién contrata y con qué plata.** El Decreto Legislativo 1420 lo dice: la emergencia y el desastre son «dos respuestas jurídicas concurrentes frente a un mismo hecho». En la práctica:

| Quién contrata y con qué recursos | Régimen |
|---|---|
| Fiduciaria del FNGRD, subcuenta «Sismo 2026» (ordena el gasto la UNGRD) | Ley 1523, art. 66: derecho privado + art. 13 de la Ley 1150 |
| Entidad ejecutora que recibe recursos del FNGRD | Ley 1523, art. 66 |
| Municipio o departamento con recursos **de su fondo** de gestión del riesgo | Ley 1523, art. 66, y control fiscal de la urgencia (art. 66, par.). Con recursos de su presupuesto que no estén en el fondo, **no** aplica el art. 66 (CCE, C-1624 de 2026) |
| Cualquier entidad estatal del ámbito, con cualquier fuente, para un objeto con conexidad directa | Decreto Legislativo 1420: contratación directa por urgencia manifiesta comprobada, sin acto propio |
| Entidad fuera del ámbito o sin conexidad directa | Urgencia manifiesta ordinaria: hacen falta la declaratoria de desastre **y** un acto propio de urgencia (CCE, C-798 de 2026) |
| Convenio financiado en 50 % o más por un cooperante (p. ej. el PNUD) | Ley 1150, art. 20: puede seguir el reglamento del organismo, pero la entidad reporta la ejecución a SECOP y a los órganos de control (par. 2) y las contralorías hacen control fiscal (par. 3) |

**Vigencia.** Las medidas del Decreto Legislativo 1420 valen mientras dure la situación de desastre del Decreto 1171 (art. 2, par.), no solo los 30 días del estado de emergencia. **Control constitucional:** en la relatoría de la Corte consultada el 12-dic-2026 no aparece sentencia sobre el Decreto Legislativo 1420 [POR VERIFICAR: estado del expediente]. Su precedente directo es la C-162 de 2020 (§7.5).

### 7.3 Principios que siguen obligando: texto literal

1. **Constitución, art. 209.** «La función administrativa está al servicio de los intereses generales y se desarrolla con fundamento en los principios de igualdad, moralidad, eficacia, economía, celeridad, imparcialidad y publicidad, mediante la descentralización, la delegación y la desconcentración de funciones.»
2. **Constitución, art. 267** (gestión fiscal). «[…] el control financiero, de gestión y de resultados, fundado en la eficiencia, la economía, la equidad, el desarrollo sostenible y el cumplimiento del principio de valoración de costos ambientales.» El mismo artículo admite control **preventivo y concomitante** «en tiempo real a través del seguimiento permanente de los ciclos, uso, ejecución, contratación e impacto de los recursos públicos, mediante el uso de tecnologías de la información, con la participación activa del control social». Es la descripción constitucional de lo que hace este sistema.
3. **Ley 1150 de 2007, art. 13, inc. 1.** «Las entidades estatales que por disposición legal cuenten con un régimen contractual excepcional al del Estatuto General de Contratación de la Administración Pública, aplicarán en desarrollo de su actividad contractual, acorde con su régimen legal especial, los principios de la función administrativa y de la gestión fiscal de que tratan los artículos 209 y 267 de la Constitución Política, respectivamente según sea el caso y estarán sometidas al régimen de inhabilidades e incompatibilidades previsto legalmente para la contratación estatal.»
4. **Ley 1150, art. 13, inc. 2** (adicionado por la Ley 2195 de 2022, art. 53). «En desarrollo de los anteriores principios, deberán publicar los documentos relacionados con su actividad contractual en el Sistema Electrónico para la Contratación Pública (SECOP II) o la plataforma transaccional que haga sus veces. Para los efectos de este artículo, se entiende por actividad contractual los documentos, contratos, actos e información generada por oferentes, contratista, contratante, supervisor o interventor, tanto en la etapa precontractual, como en la contractual y la poscontractual.»
5. **Ley 1523 de 2012, art. 66.** «[…] los contratos que celebre la sociedad fiduciaria para la ejecución de los bienes, derechos e intereses del Fondo Nacional de Gestión del Riesgo o los celebrados por las entidades ejecutoras que reciban recursos provenientes de este fondo o los celebrados por las entidades territoriales y sus fondos de gestión del riesgo, relacionados directamente con las actividades de respuesta, de rehabilitación y reconstrucción de las zonas declaradas en situación de desastre o calamidad pública, se someterán a los requisitos y formalidades que exige la ley para la contratación entre particulares, con sujeción al régimen especial dispuesto en el artículo 13 de la Ley 1150 de 2007, y podrán contemplar cláusulas excepcionales de conformidad con lo dispuesto en los artículos 14 a 18 de la Ley 80 de 1993.» **Parágrafo:** «Los contratos celebrados por las entidades territoriales en virtud del artículo anterior se someterán al control fiscal dispuesto para los celebrados en el marco de la declaratoria de urgencia manifiesta contemplada en los artículos 42 y 43 de la Ley 80 de 1993 […]».
6. **Ley 80 de 1993, art. 23** (rige la urgencia manifiesta del Decreto Legislativo 1420). «Las actuaciones de quienes intervengan en la contratación estatal se desarrollarán con arreglo a los principios de transparencia, economía y responsabilidad y de conformidad con los postulados que rigen la función administrativa.»
7. **Decreto Legislativo 1420, considerandos.** Las medidas se aplican «conservando los principios y controles esenciales aun cuando se acuda a la contratación directa», garantizando «el acceso público y permanente a la información de los procesos de contratación a través del SECOP y su sometimiento a los controles fiscal, disciplinario y penal, incluido el control fiscal automático previsto en el artículo 43 de la Ley 80 de 1993». Y la entidad motiva, en los estudios previos o en el contrato, «el objeto, la necesidad concreta y la conexidad», «en concordancia, con el deber de selección objetiva, planeación y los principios que rigen la contratación pública».

### 7.4 Qué norma sigue y cuál no

«EGCAP» es el Estatuto General de Contratación (Ley 80, Ley 1150 y Decreto 1082).

| Tema | Urgencia del Decreto Legislativo 1420 (EGCAP) | Art. 66 de la Ley 1523 (derecho privado) | Fuente |
|---|---|---|---|
| Licitación, selección abreviada, concurso, pluralidad de ofertas | **No**: contratación directa | **No**: rige el manual de contratación de la entidad | DL 1420 art. 2; Ley 1523 art. 66 |
| Acto administrativo de urgencia por entidad | **No**: la urgencia se entiende comprobada | No aplica | DL 1420 art. 2; Ley 80 art. 42 |
| Estudios previos con necesidad y conexidad | **Sí** | **Sí**: motivar la relación directa con respuesta, rehabilitación o reconstrucción | DL 1420, considerando 3.1; CCE C-1624 de 2026 |
| Selección objetiva | **Sí**, como deber | Por los principios del art. 209 (igualdad, imparcialidad, moralidad) | DL 1420, considerando 3.1; Ley 1150 art. 13 |
| Tope del 50 % en adiciones | **No**, con conexidad y justificación técnica, jurídica y financiera previa | No aplica la Ley 80 [POR VERIFICAR: tope del manual de la fiduciaria] | DL 1420 art. 3; Ley 80 art. 40, par. |
| Anticipo hasta el 50 % | **Sí**: el decreto no lo exceptúa | [POR VERIFICAR] | Ley 80 art. 40, par.; DL 1420, considerando 4 |
| RUP (experiencia, capacidad financiera) | **No** se exige en contratación directa; la entidad verifica las condiciones del contratista | No se exige | Ley 1150 art. 6 |
| Garantías | No obligatorias en contratación directa | Según el manual [POR VERIFICAR] | CCE C-691; Decreto 1082 |
| **Inhabilidades e incompatibilidades** | **Sí** | **Sí** | Ley 80 art. 8; Ley 1474 arts. 2 y 90; Ley 1150 art. 13 |
| **Publicación en SECOP II** | **Sí**, todos los documentos del proceso | **Sí**, etapas pre, contractual y poscontractual | Ley 1150 arts. 3 y 13; comunicado de CCE sobre el DL 1420 |
| **Control fiscal automático** (envío a la Contraloría) | **Sí**. El DL 1420 modula los arts. 42 y 43 solo en la declaratoria entidad por entidad: no hay acto de urgencia que enviar, pero se envían el contrato y el expediente | Entidades territoriales: **sí** (art. 66, par.). Fiduciaria del FNGRD: control fiscal general [POR VERIFICAR si envía como en el art. 43] | Ley 80 art. 43; DL 1420, considerando 4 |
| Cláusulas excepcionales | Sí | Pueden pactarse | Ley 80 arts. 14-18; Ley 1523 art. 66 |
| Supervisión o interventoría y recibido | Sí | [POR VERIFICAR] | Ley 1474 arts. 83-84 |
| Liquidación | Sí | Según el derecho privado [POR VERIFICAR] | Ley 80 art. 60; Ley 1150 art. 11 |
| Seguridad social para cada pago | Sí | [POR VERIFICAR] | Ley 1150 art. 23 |
| Grandes superficies | Hasta la menor cuantía de la entidad | No aplica | DL 1420 art. 5 |

### 7.5 Jurisprudencia y doctrina

- **Control automático.** «El Gobierno enviará a la Corte Constitucional al día siguiente de su expedición los decretos legislativos […]. Si el Gobierno no cumpliere con el deber de enviarlos, la Corte Constitucional aprehenderá de oficio y en forma inmediata su conocimiento» (CP art. 215, par.).
- **C-162 de 2020** (Decreto Legislativo 440 de 2020, contratación en la pandemia): exequible. La relatoría lo resume así: aplicar reglas de derecho privado a la contratación estatal para enfrentar la crisis cumple la Constitución, pero «ello no significa que la contratación no se guíe por los principios de la función administrativa previstos en el artículo 209 de la Carta Política, ni que esté exenta de controles». El Decreto Legislativo 1420 cita además la C-181 de 2020 y la C-172 de 2020 [citadas por el decreto; no leídas en la sesión].
- **Consejo de Estado, Sección Tercera, 27-may-2015, rad. 76001-23-31-000-2001-03258-01** (EMCALI): «todas las entidades públicas, sin excepción, deben acatar estos postulados de origen constitucional, al margen […] de si están exceptuadas o no del régimen de contratación de la Ley 80 de 1993», y el art. 13 de la Ley 1150 «constituye una limitante al ejercicio desbordado del poder». En el mismo sentido, **6-jul-2017, rad. 25000-23-36-000-2012-00730-01**: el régimen exceptuado vincula «dos ordenamientos», el privado y los principios de la función administrativa y la gestión fiscal más el régimen de inhabilidades.
- **CCE, C-798 de 2026**: para contratar por urgencia manifiesta ordinaria hacen falta dos actos (declaratoria de desastre o calamidad y declaratoria de urgencia); en el art. 66 basta la declaratoria. Advierte que los principios «no prescriben una conducta, sino que buscan el cumplimiento de un fin»: la entidad exceptuada elige cómo cumplirlos en su manual, «sin perjuicio del control judicial, fiscal o disciplinario».
- **CCE, C-1624 de 2026**: el art. 66 es excepcional y se interpreta en forma restrictiva por tres elementos (sujeto, objeto y ámbito territorial); solo cubre recursos que estén en el fondo de gestión del riesgo; el control fiscal del parágrafo recae también sobre contratos que salieron de procesos competitivos.
- **Control fiscal de la urgencia** (Ley 80, art. 43): «Inmediatamente después de celebrados los contratos originados en la urgencia manifiesta, éstos y el acto administrativo que la declaró, junto con el expediente […], se enviará al funcionario u organismo que ejerza el control fiscal […], el cual deberá pronunciarse dentro de los dos (2) meses siguientes […]. El uso indebido de la contratación de urgencia será causal de mala conducta.»
- **Caso UNGRD, carrotanques de La Guajira** (Contraloría, [comunicado 058 del 12-mar-2024](https://www.contraloria.gov.co/w/058.-cgr-declara-de-impacto-nacional-presuntos-hechos-irregulares-en-la-adquisici%C3%B3n-de-40-carrotanques-para-distribuir-agua-potable-en-la-guajira-abre-proceso-de-responsabilidad-fiscal-a-exdirectivos-de-la-ungrd-y-otros-y-decreta-embargos-en-su-contr)). Una orden de proveeduría del FNGRD bajo la declaratoria de desastre del Decreto 2113 de 2022, es decir, **el mismo régimen del art. 66**. La Contraloría abrió proceso de responsabilidad fiscal por un presunto sobrecosto de $7.760.009.410 en 40 carrotanques. Sus hallazgos son, uno a uno, las reglas que siguen valiendo en el régimen especial:
  - sin estudios previos ni estudio de mercado;
  - objeto social de los tres cotizantes sin venta de carrotanques;
  - vínculos entre los tres cotizantes (relación conyugal; una pagaba la seguridad social del representante de otra);
  - la adjudicataria tenía un patrimonio de unos $207 millones para un contrato de $46.800 millones;
  - invitación, ofertas y orden de proveeduría firmadas el mismo día;
  - nueve carrotanques recibidos a satisfacción y pagados con menos capacidad que la contratada;
  - vehículos sin uso durante tres meses después del recibido.
- **Ley 2195 de 2022** (transparencia): art. 12, debida diligencia para identificar al **beneficiario final** de quien celebra un contrato estatal; art. 13, el **Registro Único de Beneficiarios Finales (RUB)** solo lo consultan siete entidades (Contraloría, DIAN, Fiscalía, Supersociedades, Superfinanciera, Procuraduría y UIAF). **Este sistema no puede leer el RUB.** Art. 51: agrega a la Ley 1474, art. 90, el literal sobre el PAE. Art. 53: obligación de publicar en SECOP II para las entidades exceptuadas.

### 7.6 Cinco reglas nuevas del contratista: base legal y fuente

Ninguna bloquea por sí sola, salvo la inhabilidad en firme (X2). Los umbrales van a PARAMETROS antes de implementarse; aquí no se fija ningún número.

| Regla | Base legal | Qué puede afirmar | Fuente de datos | Nivel propuesto |
|---|---|---|---|---|
| **X1. Sin experiencia comprobable** en el objeto | El RUP no se exige en contratación directa, pero «corresponderá a las entidades contratantes cumplir con la labor de verificación de las condiciones de los proponentes» (Ley 1150 art. 6). Principios de eficacia y economía | «No encontramos contratos previos de este objeto»; no que el contratista sea incapaz | `secop_profile` (contratos firmados, UNSPSC); RUP si está inscrito | ALERTA; segunda firma por encima de un monto |
| **X2. Antecedentes de incumplimiento** | **Inhabilidad por incumplimiento reiterado** (Ley 1474 art. 90): cinco o más multas en tres años; dos declaratorias de incumplimiento en tres años; o dos multas y un incumplimiento en una misma vigencia, con una o varias entidades. Rige en todos los regímenes (Ley 1150 art. 13). Además: caducidad, responsabilidad fiscal y sanción disciplinaria en firme | Inhabilidad en firme: **bloquea**. Multas sueltas o investigaciones abiertas: solo informan (presunción de inocencia, CP art. 29) | `secop_sanctions_search`, `secop_profile` (multas e incumplimientos), RUP (la inhabilidad «se hará explícita» allí), `contraloria_fiscal_records`, `procuraduria_disciplinary_records` | BLOQUEA solo con inhabilidad en firme; si no, ALERTA o INFO |
| **X3. Posible colusión entre oferentes** | Principios de igualdad, imparcialidad y moralidad (CP art. 209). La SIC es la autoridad única de competencia (Ley 1340 de 2009); la colusión en procesos de contratación es práctica restrictiva [POR VERIFICAR: Decreto 2153 de 1992, art. 47, num. 9, no leído]. El delito de la Ley 1474 art. 27 (Código Penal art. 410A) nombra licitación, subasta, selección abreviada y concurso, **no** la contratación directa | «Los cotizantes comparten representante legal, dirección o socios»; no que haya cartel | RUES `related_parties` (representantes, no socios); `supersociedades_shareholders` (solo vigiladas); registro propio. El RUB no está disponible (Ley 2195 art. 13) | ALERTA; segunda firma si las cotizaciones de un mismo proceso están vinculadas |
| **X4. Capacidad financiera insuficiente** | La capacidad financiera es parte del RUP (Ley 1150 art. 6), exento en directa; queda el deber de verificar y el principio de economía. Caso carrotanques: patrimonio de $207 M frente a $46.800 M | «El contrato equivale a N veces el patrimonio reportado»; no que no pueda cumplir | RUES (estados financieros), `supersociedades_financial_statements`, `supersociedades_company` | ALERTA; segunda firma si supera el múltiplo de PARAMETROS |
| **X5. Precio unitario sobre el precio de referencia oficial** | Principios de economía y eficiencia (CP art. 267). La Contraloría calcula el sobrecosto con un análisis de costo unitario (comunicado 058) | «El precio unitario supera la referencia en X %» | Catálogos e instrumentos de agregación de demanda de CCE (TVEC; el DL 1420 art. 4 crea los de emergencia), SECOP, techo cargado a mano. **No se encontró una lista oficial de precios ni de APU de la UNGRD, MinVivienda o INVÍAS para el sismo** [POR VERIFICAR: CCE anunció «orientaciones y los instrumentos operativos»]. Vivienda: el subsidio nuevo es de 30 SMMLV, hasta 90 con el Fondo Milagro (§4); es un tope de subsidio, no un precio | Lo que ya dice PARAMETROS §4 (retiene el pago contra el precio techo) |

### 7.7 Reglas actuales bajo el régimen especial

| Regla | Veredicto | Fundamento y ajuste |
|---|---|---|
| D1, D2, D3: factura repetida | **Aplica** | Pagar dos veces la misma factura viola la economía en cualquier régimen. CUFE (DIAN, Res. 165 de 2023) |
| D4: casi duplicado | **Aplica** | Igual que D1. Ya retiene sin rechazar |
| D5: fraccionamiento de facturas y asignaciones | **Condicionada** | En contratación directa por urgencia no hay cuantía que evadir: partir una compra no es ilegal en sí. D5 sigue valiendo como **control interno** del PNUD y del máximo por asignación de PARAMETROS §5; el texto de la alerta no debe decir «evade la modalidad». Única excepción legal: partir compras en grandes superficies para pasar la menor cuantía (DL 1420 art. 5) |
| Sobreprecio y precio techo | **Aplica** | Economía y eficiencia (CP art. 267); el caso carrotanques es un sobreprecio unitario. La prima de emergencia (PARAMETROS §4) ya reconoce que en emergencia los precios suben |
| Constancia de recibido | **Aplica** en la urgencia; **condicionada** en el art. 66 | Ley 1474 arts. 83-84 [POR VERIFICAR para los contratos de derecho privado]. En la compuerta es un control propio y no depende del régimen. Carrotanques: se recibieron a satisfacción vehículos que no cumplían |
| S1: empresa creada hace menos de 90 días | **Condicionada** | El DL 1420 art. 4 admite proveedores nuevos. Limita el monto, no excluye (ya así en §2) |
| S2: CIIU no relacionado con el rubro | **Aplica** | Capacidad para contratar (Ley 80 art. 6) y objeto social de la empresa; es un hallazgo del caso carrotanques |
| S3: sin contratos públicos previos | **Condicionada** | No hay requisito legal de experiencia en directa. Se reemplaza por X1, que pondera el objeto |
| S4: monto mayor a 5 veces su mayor contrato | **Aplica** como señal de capacidad | Complementa X4 |
| S5: comparte dirección, teléfono o representante | **Aplica** | Principios de imparcialidad y moralidad. Base de X3 |
| S6: concentración en el rubro | **Condicionada** | Contratar directo con un mismo proveedor es legal; es un indicador de riesgo, no una falta |
| S7: matrícula no renovada o cancelada | **Aplica** | Capacidad jurídica |
| S8: sanciones, responsabilidad fiscal, antecedentes disciplinarios | **Condicionada, y hoy pesa de más** | Las inhabilidades rigen en todo régimen (Ley 1150 art. 13). Pero 100 puntos por cualquier antecedente bloquea por una investigación abierta. Se separa: inhabilidad o sanción en firme bloquea (X2); investigación abierta solo informa |
| C1: fraccionamiento de contratos observados | **Condicionada** (falso positivo probable) | Mismo argumento que D5: tres contratos al mismo proveedor en 7 días es lo normal en la primera semana de un sismo. Mostrar como INFO y no como irregularidad |
| C2: concentración de la urgencia | **Condicionada** | Igual que S6 |
| C3: posible contrato duplicado | **Aplica** | Economía; doble pago |
| C4: monto total atípico | **Condicionada** | Sirve para priorizar la revisión; compara totales y no precios unitarios (AGENTES_CONTROL, «Límites») |
| C5: facturado mayor que el valor del contrato | **Condicionada** | Dentro del ámbito, adicionar más del 50 % es legal (DL 1420 art. 3). Antes de alertar hay que cruzar con `secop_modifications_search` [POR VERIFICAR: si el `valor_del_contrato` de los datos abiertos ya incluye las adiciones] |
| C6 (candidata): adiciones mayores al 50 % | **No aplica** por el porcentaje | Pasa a ser «adición sin justificación técnica, jurídica y financiera publicada» o «adición fuera del ámbito o sin conexidad» |
| Cuantías de §3.1 como tope del proveedor sin historial | **Condicionada** | Es una regla de diseño, no de ley: en directa la cuantía no define la modalidad |
| Garantías (§3.4) | **Condicionada** | No son obligatorias en contratación directa: solo informan, nunca bloquean (ya así) |
| Anticipo hasta el 50 % y fiducia (§3.3) | **Aplica** en la urgencia; [POR VERIFICAR] en el art. 66 | El DL 1420 no lo exceptúa |
| Envío a la Contraloría (§3.5) | **Aplica** | Ley 80 art. 43; DL 1420, considerando 4; Ley 1523 art. 66, par. Es la alerta más firme del régimen especial |

**Faltan:**

- **R-SECOP**: contrato o documento sin publicar en SECOP II dentro del plazo [POR VERIFICAR: plazo de publicación en el Decreto 1082].
- **R-CONEXIDAD**: contrato bajo el régimen especial cuyo objeto o municipio no tiene conexidad con el sismo, o cae fuera del ámbito del Decreto 1261.
- **R-REGIMEN**: el contrato invoca el art. 66 sin recursos del FNGRD o del fondo territorial (CCE C-1624).
- **R-ADICION**: adición sin justificación publicada (reemplaza a C6).
- Las cinco reglas del contratista (X1 a X5, §7.6).
- La ingesta de SECOP trae la urgencia manifiesta y lo que el SNGRD contrata por «Contratación régimen especial» (`db/ingesta_secop.sh`, HISTORICO §9). Verificado el 12-dic-2026: el FNGRD no tiene en SECOP contratos ni procesos del sismo; su plata del sismo salió por 19 resoluciones de transferencia a FIC territoriales ($343.513 millones), que el sistema lee aparte (HISTORICO §11, ADR 0018). El caso carrotanques fue una orden de proveeduría del FNGRD.

### 7.8 Lo que el sistema no puede afirmar

- **Una alerta no prueba corrupción ni irregularidad.** «Toda persona se presume inocente mientras no se la haya declarado judicialmente culpable» (CP art. 29). La alerta dice qué regla saltó y con qué número, y que hay **una razón para revisar**.
- **Nadie viola un principio por una regla del sistema.** Los principios son finalistas (CCE C-798 de 2026): el sistema muestra un indicador **asociado** a un principio («economía: precio 89 % sobre la referencia»), no «violó el principio de economía».
- **Solo bloquea lo que la ley prohíbe o lo que la compuerta decidió como control propio.** Por ley: la inhabilidad en firme. Por diseño: cupo, factura repetida, recibido, precio techo. Todo lo demás alerta o pide segunda firma.
- **Quién califica:** la Contraloría (fiscal), la Procuraduría (disciplinario), la Fiscalía (penal) y la SIC (colusión). El sistema prepara el expediente; una persona decide y radica.
- **Vocabulario de la UI:** «a revisar», «presunto», «no encontramos». Nunca «irregular», «corrupto» ni «ilegal» sin decisión de autoridad.

### 7.9 Créditos de Croma usados en esta revisión

49 créditos: Función Pública ×5 (1 c/u), Corte Constitucional ×3 (1 c/u), Consejo de Estado ×1 (1), CCE búsqueda ×1 y concepto ×1 (10 c/u), `web_search` ×2 (10 c/u). Los textos largos de las leyes y el concepto C-1624 se leyeron directo de las páginas oficiales, sin créditos.
## 8. Fundamento de la PQR a la Contraloría (ADR 0012)

Lo que cita el borrador de una PQR (`web/lib/pqr/borrador.ts`, `BASE_COMUN` y `BASE_REGLA`). Textos leídos el 12-dic-2026 en el Gestor Normativo de Función Pública.

| Norma | Qué dice y por qué la citamos |
|---|---|
| **Constitución Política, art. 23** | Derecho de petición ante las autoridades [NORMA]. Es la base de toda PQR; la Ley 1755 lo desarrolla. |
| **Constitución Política, art. 267** | «La vigilancia y el control fiscal son una función pública que ejercerá la Contraloría General de la República, la cual vigila la gestión fiscal de la administración y de los particulares o entidades que manejen fondos o bienes públicos» [NORMA]. Por eso el destinatario es la CGR (recursos nacionales; los territoriales, a la contraloría territorial: override de `pqr_destinatario`). [Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=4125) |
| **Ley 1755 de 2015, art. 13** | Mediante el derecho de petición se pueden «formular consultas, quejas, denuncias y reclamos» [NORMA]. [Función Pública](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=65334) |
| **Ley 1755 de 2015, art. 16** | Contenido mínimo: autoridad a la que se dirige, identificación del solicitante, objeto, razones, documentos que se anexan [NORMA]. El borrador sigue ese orden y deja la identificación del peticionario a quien radica (el sistema no guarda datos personales). |
| **Ley 1755 de 2015, art. 14** | Término general de 15 días para resolver [NORMA]. Contexto para el seguimiento del radicado; el sistema no lo vigila todavía. |
| Ley 80 de 1993, art. 43 · Res. CGR 0075 de 2026 | Ya en §3.5 y §1: los contratos de urgencia van al control fiscal y la CGR tiene un plan especial de vigilancia del sismo. |
| Norma de la regla | D1 → DIAN Res. 000165 de 2023 (§2); D6 → Decreto 1422 de 2026, art. 7 (§2); recibido y cantidades → Ley 1474, arts. 83-84 (§2). Las demás reglas son **[DISEÑO]** y el borrador cita su parámetro, no una norma. |
