# Contribuir a Reconstrucción

Puedes ayudar con documentación, accesibilidad, pruebas, reproducción de errores, datos sintéticos o código. No necesitas conocer todo el proyecto para empezar. Las discusiones y los PR pueden escribirse en español o inglés; la documentación del dominio y los textos de la app se mantienen en español.

Antes de participar, consulta el [código de conducta](CODE_OF_CONDUCT.md). Para errores y propuestas usa las [plantillas de issues](https://github.com/LucasLeguizamo/reconstruccion-pnud/issues/new/choose). Para vulnerabilidades usa el [canal privado](SECURITY.md). Nunca adjuntes credenciales, datos personales, facturas reales ni archivos `.env` a un issue o PR.

## Elegir una contribución

Para una corrección pequeña puedes abrir el PR directamente. Para cambios de arquitectura, reglas, fuentes de datos o alcance, abre primero un issue con el problema y la propuesta para acordar el trabajo. Puedes empezar por aclarar una instrucción del README, mejorar una etiqueta accesible o reproducir un error con datos sintéticos. No se exige experiencia previa ni una contribución de código.

Lee [README](README.md), [PLAN](docs/PLAN.md), [PARAMETROS](docs/PARAMETROS.md), [CONTEXT](docs/CONTEXT.md) y las [instrucciones del repositorio](AGENTS.md). Las decisiones aceptadas están en [docs/adr](docs/adr/README.md); una decisión nueva reemplaza explícitamente a la anterior.

## Preparar el entorno

Necesitas Git, Node.js y pnpm con las versiones documentadas en [PARAMETROS §24](docs/PARAMETROS.md#24-mantenimiento-open-source). `web/` y `video/` son proyectos independientes; ejecuta sus comandos desde cada carpeta. Crea un fork, clónalo y abre una rama desde `main`.

Para cambios de documentación, SEO o lógica pura, no necesitas credenciales ni cargar la base:

```bash
cd web
pnpm install --frozen-lockfile
pnpm test:unit
pnpm lint
pnpm build
```

`test:unit` omite las pruebas cuyo nombre empieza por `en vivo:` y no incluye la suite de integración `test:cola`. La suite completa sigue disponible en `pnpm test`. No se ocultan errores de integración ejecutándola contra una base indisponible: documenta cuáles ejecutaste y cuáles quedaron pendientes.

Para ejecutar la demo con ClickHouse, sigue el [README](README.md#cómo-correr-la-demo). Los scripts de base leen `.env` en la raíz o `ENV_FILE`; la app lee el `.env` de la raíz según `web/next.config.ts`. Usa una instancia de desarrollo y datos sintéticos. Los servicios externos son opcionales para las pruebas unitarias y pueden consumir créditos al ejecutar sus scripts reales.

No reemplaces un `.env` existente ni lo enlaces desde un worktree. Para procesos de prueba usa variables de entorno o una copia temporal privada dentro del worktree, según AGENTS.md. No publiques la demo con sus PIN como si fuera autenticación de producción.

## Reglas que debe conservar el cambio

- Todos los umbrales, pesos y topes se documentan primero en PARAMETROS; las alertas muestran regla y número.
- El libro es append-only y también registra rechazos. No se hace UPDATE ni DELETE de eventos.
- Todo cambio al motor incluye pruebas de las invariantes. Las pruebas de cola y SQL necesitan una base de pruebas; no las ejecutes sobre datos de uso real.
- Usa el glosario de CONTEXT. La observación de SECOP solo alerta; un indicador no prueba fraude.
- La UI sigue las reglas de UI SDK de AGENTS.md. Los componentes de `components/liquid-glass/` se conservan tal como se instalaron.
- Mantén los avisos de terceros y las versiones fijadas de UI SDK. No adjuntes volcados de datos personales ni resultados con secretos.

## Abrir y revisar el PR

Si cambias una interfaz, comprueba navegación con teclado, foco visible, etiquetas comprensibles y estados que no dependan solo del color. Revisa legibilidad de cifras y tablas, contraste, zoom y movimiento reducido cuando haya animaciones. Describe qué comprobaste y qué queda pendiente; no afirmes cumplimiento de accesibilidad sin evaluarlo.

Describe el problema, el comportamiento resultante y cómo lo verificaste. Usa la plantilla del repositorio; añade evidencia visual si cambias la UI y documentación si cambias instrucciones o contratos. Mantén un alcance que pueda revisarse por separado.

CI instala con el lockfile, ejecuta las pruebas unitarias, lint y el build de la app sin secretos. Las comprobaciones de ClickHouse y servicios externos se documentan aparte. Un CI verde no reemplaza las pruebas de invariantes y concurrencia cuando el cambio afecta al motor.

Para actualizar dependencias consulta el [inventario y sus límites de compatibilidad](docs/DEPENDENCIAS.md). CI también verifica `video/` con `pnpm install --frozen-lockfile`, `pnpm exec hyperframes --version` y `pnpm test:smoke`. La prueba necesita Google Chrome instalado y usa solo una página sintética, sin base ni servicios pagos; no genera el video completo.

El mantenimiento revisa alcance, reglas del dominio, privacidad y comprobaciones antes de fusionar. Una propuesta puede devolverse con cambios o cerrarse con una explicación. Consulta [GOVERNANCE.md](GOVERNANCE.md) para decisiones y mantenimiento. No hay un plazo de respuesta garantizado.

## Licencia de las contribuciones

Al enviar una contribución propia aceptas que se distribuya bajo la [licencia MIT](LICENSE) del proyecto. Conservas tu autoría. Envía únicamente material que puedas aportar con esos permisos y conserva las licencias de terceros; no hay cesión de copyright ni CLA adicional.
