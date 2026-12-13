# GovTech Hackathon 2026
# Control Previo
![Evento](https://img.shields.io/badge/Evento-GovTech%20Hackathon%202026-4F46E5) ![Lenguaje](https://img.shields.io/badge/Lenguaje-TypeScript-0D9488) ![Rama](https://img.shields.io/badge/Rama-main-1E293B)

> Hackathon presencial de 24 horas para resolver retos públicos críticos de Colombia con soluciones tecnológicas verificables.

- **Demo / Producto desplegado:** https://reconstruccion-pnud.vercel.app
- **Repositorio:** https://github.com/LucasLeguizamo/reconstruccion-pnud (rama `main`)

## 1. Sobre el proyecto y problema que resuelve

Nombre del proyecto: Vigía del Gasto de Emergencia.

Reto elegido: “Reconstrucción: Validar el gasto de emergencia antes de asignar recursos”, del GovTech Hackathon 2026. El proyecto se enfoca en prevenir fraude, sobrecostos y sobregiros antes de liberar recursos públicos en contextos de emergencia.

Integrantes y aporte:
- Camilo Davalos: liderazgo de producto y proyecto, investigación del reto, diseño funcional, desarrollo del prototipo, definición de reglas de validación, análisis de datos, aseguramiento de calidad de la demo y presentación final.

La solución ayuda a funcionarios públicos y auditores que deben aprobar gasto urgente con poco tiempo y alta presión, así como a la ciudadanía que necesita trazabilidad del uso de los recursos. Permite validar proveedores, controlar cupos por rubro, revisar facturas y bloquear solicitudes riesgosas antes de comprometer presupuesto. Durante la hackatón, el equipo alcanzó a diseñar la arquitectura funcional, definir el flujo completo de validación previa y dejar avanzadas las bases del sistema, priorizando el control por rubro y la compuerta de aprobación, que son los criterios más críticos del reto.

El problema lo viven principalmente funcionarios públicos, equipos financieros, supervisores de contratación y auditores que gestionan recursos de emergencia; también afecta a la ciudadanía, porque un control deficiente termina en menor cobertura, retrasos o pérdida de confianza. La situación ocurre cuando una entidad debe comprar rápido agua, albergue, salud u otros insumos críticos y necesita aprobar solicitudes con información incompleta, presión operativa y sin una vista consolidada del presupuesto disponible.

Hoy, según el brief del reto, los controles suelen llegar después del giro o del compromiso del recurso. Eso deja espacio para tres fallas concretas:
- gasto por fuera del tope de un rubro;
- facturas repetidas, sin soporte suficiente o con posibles sobreprecios;
- proveedores sin trayectoria o con señales de riesgo que logran pasar por ausencia de validación previa.

La consecuencia es doble: por un lado, se pueden comprometer recursos de manera indebida; por otro, la entidad pierde capacidad para responder oportunamente a la emergencia porque debe corregir errores cuando el daño ya ocurrió. En la práctica, esto significa menos recursos útiles para atender personas afectadas y más carga posterior de auditoría, investigación o reversión.

Caso ilustrativo: una entidad recibe una solicitud urgente para compra de kits de albergue. El funcionario registra el gasto y adjunta una factura. Si el sistema actual no compara el valor contra el cupo del rubro, no revisa si esa factura ya fue usada y no alerta sobre un proveedor atípico, la solicitud puede avanzar aunque ya no exista saldo suficiente o aunque el precio sea inconsistente. El control aparece después, cuando el recurso ya fue comprometido o pagado.

Fuentes que sustentan el diagnóstico:
- Los retos · GovTech Hackathon 2026: define explícitamente el problema de compras con sobreprecio, proveedores sin trayectoria, pagos sin soporte y ausencia de una vista única del gasto en emergencia (https://latamgovtech.com/hackathon/retos).
- Brief del reto: resume que hoy “los controles llegan cuando el dinero ya se giró” y que hace falta un mecanismo que valide antes de asignar e impida gastar por fuera de lo acordado.
- Análisis profundo del reto registrado por el equipo: descompone el problema en control de cupos, validación de proveedor, validación de facturas y monitoreo centralizado, alineado con las expectativas del jurado.

**Público objetivo:** Funcionarios públicos, coordinadores de emergencia, entidades de control, donantes, ciudadanos afectados y proveedores.

## 2. Solución y funcionalidades clave

La propuesta consiste en una plataforma de control preventivo del gasto de emergencia centrada en el funcionario que registra y solicita aprobación de un gasto. El usuario ingresa información del proveedor, rubro presupuestal, monto solicitado, factura y constancia de recibido; con esos datos, el sistema evalúa si la solicitud puede continuar o debe detenerse.

Desde la perspectiva del usuario, el flujo es el siguiente:
- registra o consulta un proveedor para revisar su estado de riesgo;
- selecciona el rubro presupuestal y el monto de la solicitud;
- carga la factura y la constancia de recibido;
- envía la solicitud a validación previa;
- recibe una decisión clara: apta, observada o bloqueada, junto con la razón.

Con esa información, la solución ejecuta reglas de negocio y controles automáticos:
- compara el monto contra el cupo disponible del rubro y bloquea sobregiros;
- verifica si el proveedor cumple condiciones mínimas o presenta alertas;
- revisa si la factura ya fue cargada antes o si hay señales de inconsistencia;
- marca posibles sobreprecios frente a referencias configuradas;
- registra cada decisión en una bitácora auditable para seguimiento posterior.

El resultado que recibe el usuario es un reporte comprensible y accionable. En lugar de descubrir el problema después del pago, ve en tiempo real qué regla se incumplió, qué evidencia la respalda y qué acción puede tomar: corregir, pedir revisión reforzada o detener la operación.

La mejora frente a la forma actual está en tres frentes:
- prevención: el control sucede antes de comprometer recursos;
- visibilidad: el estado de rubros y alertas se concentra en un mismo flujo;
- trazabilidad: cada aprobación o bloqueo queda sustentado y puede auditarse.

La propuesta de valor para la entidad es reducir errores evitables y fraude oportunista sin exigir cambios radicales al proceso, sino agregando compuertas y señales claras en el punto donde hoy más se necesita decidir rápido.

### Módulos principales

- **Gestor de Actores y Proveedores** — *Validar la existencia, antecedentes y experiencia de actores y proveedores antes de permitir asignaciones.*: El actor se registra con documentos verificables; el sistema consulta antecedentes legales, RUT, beneficiarios finales y experiencia; asigna límites de monto a proveedores recientes o atípicos; registra cada validación con trazabilidad y permite auditoría.
- **Administrador de Rubros y Cupos Dinámicos** — *Definir, actualizar y controlar topes presupuestales por rubro, bloqueando asignaciones que excedan el cupo.*: El coordinador define rubros y topes; cada asignación descuenta del cupo disponible; si se modifica el presupuesto, el sistema recalcula topes y registra cada cambio; bloquea asignaciones que superan el límite y alerta a los responsables.
- **Validador de Facturas y Recibidos** — *Garantizar que cada gasto tenga soporte documental antes del giro.*: El usuario carga la factura electrónica y constancia de recibido; el sistema verifica la autenticidad (simulada en demo), cruza datos con registros públicos y valida que no existan duplicados; solo permite avanzar si todo cuadra.
- **Motor de Alertas y Prevención de Fraude** — *Detectar y alertar sobre sobrecostos, facturas duplicadas y proveedores atípicos antes de comprometer recursos.*: El sistema compara precios con referencias históricas, detecta facturas repetidas por identificador, evalúa el perfil del proveedor y genera alertas automáticas; bloquea la operación hasta revisión y registro de justificación.
- **Tablero de Cuadre y Transparencia Pública** — *Mostrar en tiempo real la ejecución, el cuadre por rubro y las alertas activas, garantizando trazabilidad y transparencia.*: Agrega datos de todas las operaciones, muestra ejecución por rubro, alertas activas y estado de validación; permite descarga de reportes agregados y consulta pública sin exponer datos personales.

## 3. Pantallas y recorridos del prototipo

| Ruta | Pantalla |
| :--- | :--- |
| `/pantalla-1` | Valor agregado: Píldoras informativas en video |
| `/pantalla-2` | Motor de reglas y alertas |
| `/pantalla-3` | Panel Ciudadano |
| `/pantalla-4` | Panel Proveedores |
| `/pantalla-5` | Panel Validador |
| `/pantalla-6` | Panel Contratistas |

### Paneles por actor (spec v2, ADR 0037)

Validador, contratista, proveedor, ciudadano y público sobre **la misma compuerta**: ningún panel escribe en el libro por su cuenta. Decisión en [ADR 0037](docs/adr/0037-plataforma-por-actor.md); números en [PARAMETROS §25](docs/PARAMETROS.md); glosario en [CONTEXT](docs/CONTEXT.md).

| Ruta | Quién | Qué |
|---|---|---|
| `/` | todos | portada: emergencias activas, accesos por rol, PQRS y píldoras |
| `/transparencia` | público | cuadre tope / asignado / ejecutado / saldo, alertas, bloqueos, excepciones, línea de tiempo, donaciones, hallazgos confirmados, huella diaria y CSV sin PII. Se actualiza cada 15 s |
| `/tenant` → `/tenant/panel` | validadores (PNUD, UNGRD; Contraloría solo lectura) | proveedores y antecedentes, rubros y topes, solicitudes con compra similar lado a lado, alertas con justificación, reportes ciudadanos, bitácora y «sincronizar ahora» |
| `/tenant/presupuesto` | `COORDINADOR` + `APROBADOR` de otra entidad | adición, reducción, traslado y cambio de % con vista previa; ningún rubro queda bajo lo comprometido |
| `/tenant/donaciones` | `COORDINADOR` | anunciada → recibida (evidencia) → conciliada (donante validado + `ADICION` por la compuerta) |
| `/contractors` | `CONTRATISTA` | solicitud de gasto, cotizaciones, asignar por la compuerta, factura (CUFE en la DIAN) + recibido, derecho de respuesta |
| `/providers`, `/login/registro` | `PROVEEDOR` / empresas nuevas | convocatorias abiertas por rubro, postulación con cotización; registro con RUT y Cámara de Comercio |
| `/ciudadano/registro`, `/login`, `/reportes` | ciudadanía | cédula + celular únicos, OTP, CAPTCHA, Ley 1581; reporte con evidencia, EXIF, geolocalización, radicado y hash |
| `/pildoras/guion` | comunicaciones | guion de 45 s (gancho, contexto, hallazgo, respuesta, estado) para revisión humana |
| `POST /api/sync` | cron (`SYNC_TOKEN`) o `SUPERVISOR` | cruce con SECOP y huellas diarias |

```bash
db/apply.sh                       # esquema: tablas nuevas, roles CONTRATISTA/PROVEEDOR/CONTROL, usuarios demo, parámetros §25
db/escena_r08.sh                  # emergencia r08-<fecha-hora> con R01–R08; imprime las URL
cd web && CROMA_MOCK=1 pnpm dev
```

Variables nuevas en el `.env` de la raíz: `CROMA_MOCK=1` usa el respaldo **simulado y rotulado** de Croma (DIAN, antecedentes, OFAC) cuando no hay `CROMA_API_KEY` o la fuente no responde. Sin esa variable, la app falla cerrado. `SYNC_TOKEN` es el bearer del cron que llama `POST /api/sync` cada 6 h. Para la demo **sin conexión** hacen falta, además, ClickHouse local (`CLICKHOUSE_URL=http://localhost:8123`) y `CROMA_MOCK=1`.

**Usuarios de demo (PIN 1234)**: `coord1`, `aprob1`, `compras1`, `pagador1` y `super1` son de PNUD; `coord2`, `aprob2` y `receptor1` son de UNGRD. `control1` es de Contraloría (solo lectura). `contratista1` y `contratista2` son contratistas. `proveedor1` es Agua Vital y `proveedor2` es Suministros Express.

**Demo de 2 minutos** (escena `r08-*`):

1. **Validar proveedor.** `compras1` → `/tenant/panel?v=proveedores` → «Revisar» en *Logística Express Ya*: el RUT está suspendido, así que queda `NO_VALIDADO`. *Agua Vital* sigue `VALIDADO`.
2. **Aprobar.** `coord1` → «Solicitudes de gasto»: la de agua muestra **compra similar ALTA** lado a lado con la anterior (es una alerta, no bloquea). Aprobar la de agua y la de carpas, con justificación y evidencia.
3. **Asignar e intentar el sobrecupo.** `contratista1` → `/contractors` → «Asignar por la compuerta» en la de agua: se aprueba. En la de carpas: **BLOQUEADO por CUPO** (`R06` está lleno).
4. **Cargar soportes.** En la asignación de agua: factura `FE-2002`, un CUFE nuevo, 2.900 bolsas a $6.500, PDF de factura y constancia de recibido. Queda aceptada y causada.
5. **Factura duplicada o sobreprecio.** Repetir con el CUFE de `FE-2001` (lo imprime la escena): **D1 bloquea**. Con un precio de $9.750 se acepta, pero con **alerta de sobreprecio** que retiene el pago. Un CUFE con `NOEXISTE` lo **bloquea la DIAN**.
6. **Ver el cuadre.** `/transparencia`: el cuadre por rubro ya está actualizado, y cada bloqueo aparece con su regla y su monto.

## 4. Stack tecnológico y arquitectura

Distribución de lenguajes detectada en el repositorio:

- **TypeScript**: 93.6%
- **Shell**: 5.7%
- **Python**: 0.4%
- **CSS**: 0.2%
- **JavaScript**: 0.1%

## 5. Cómo ejecutar el proyecto localmente

```bash
# 1. Clonar el repositorio
git clone https://github.com/LucasLeguizamo/reconstruccion-pnud
cd reconstruccion-pnud

# 2. Instalar dependencias y levantar servidor local
npm install
npm run dev
```

## 6. Alcance del prototipo y entregables

- **Qué incluye el MVP:** Validación de proveedores, asignación de recursos con control de cupos por rubro, carga y validación de facturas con constancia de recibido, monitoreo en tiempo real y alertas sobre irregularidades.
- **Qué queda fuera de esta fase:** Auditorías post-gasto, integración real con sistemas financieros, análisis de impacto posterior a la emergencia.

### Entregables

- [x] Video de presentación (máximo 2 minutos).
- [x] Link del producto/prototipo funcional.
- [x] Pitch deck (opcional).
- [x] Documentos de investigación (opcional).

**Avance del Plan:** 0/20 tareas completadas.

## 7. Equipo

| Integrante | Roles | GitHub |
| :--- | :--- | :--- |
| Camilo Davalos | investigador, desarrollador, datos_ia, ux_ui, analista, presentador, pm_lider, qa_demo | [@BEXHO-plus](https://github.com/BEXHO-plus) |
| Lucas | ux_ui, desarrollador, presentador, analista, pm_lider, datos_ia, investigador | [@lucasleguizamo](https://github.com/lucasleguizamo) |
| Oriana Rodríguez | datos_ia, analista, investigador, desarrollador, presentador | [@orirod2](https://github.com/orirod2) |
| Sofia | ux_ui, analista, presentador, qa_demo | [@sofia-londono](https://github.com/sofia-londono) |

## 8. Referencias y fuentes

- [Los retos · GovTech Hackathon 2026](https://latamgovtech.com/hackathon/retos)
- [Base de conocimiento · Reto Reconstrucción · Hackathon GovTech 2026](https://reto-reconstruccion-conocimiento.vercel.app/)
- [Reto: Gasto de la emergencia con control previo · GovTech Hackathon](https://hack.usecroma.com/retos/gasto-de-la-emergencia)
- [https://www.datos.gov.co](https://www.datos.gov.co)
- [https://hack.usecroma.com/retos/gasto-de-la-emergencia/md](https://hack.usecroma.com/retos/gasto-de-la-emergencia/md)
- [Busqueda de facturas por cufe y nit](https://catalogo-vpfe.dian.gov.co/User/SearchDocument)
- [Portal datos gobierno](https://www.datos.gov.co/resource/jbjy-vk9h.json)
- [Rubros y %](https://humanitairejobs.org/en/3w/colombia/?utm_source=chatgpt.com)
