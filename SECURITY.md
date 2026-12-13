# Política de seguridad

Reconstrucción es un prototipo de hackathon. No ofrece garantías de seguridad para producción. La revisión se concentra en `main`; no hay ramas de versiones anteriores con mantenimiento de seguridad comprometido. Los PIN de demo no son autenticación de producción.

## Reportar una vulnerabilidad

Usa **Report a vulnerability** en [Security Advisories](https://github.com/LucasLeguizamo/reconstruccion-pnud/security/advisories/new) para enviar el reporte privado al mantenimiento. No publiques el exploit ni secretos en issues o PR. Si GitHub no te permite usar ese canal, no publiques evidencia sensible: abre una consulta de soporte sin detalles técnicos sensibles para solicitar un canal alternativo.

Incluye el commit afectado, impacto, pasos de reproducción y evidencia mínima con datos sintéticos. Indica si afecta a roles, separación de funciones, invariantes del libro, redacción de datos personales, inyección de consultas, credenciales o dependencias. Omite información que no haga falta para reproducirlo.

El mantenimiento revisará el reporte, coordinará los cambios y acordará la divulgación cuando sea posible. No hay un SLA, programa de recompensas ni autorización para probar infraestructura ajena. Evita pruebas destructivas o consultas pagas contra servicios reales; reproduce en una instancia propia aislada.

Si se expone una credencial, su titular debe revocarla o rotarla; borrar el texto de un commit no invalida la credencial. Los datos personales o las credenciales nunca deben incluirse en fixtures, capturas o logs públicos.

## Comprobaciones del proyecto

CI se ejecuta sin secretos, con permisos de lectura y acciones fijadas por commit. Las actualizaciones de dependencias se proponen para revisión; no se fusionan automáticamente. Las pruebas de base y proveedores externos se ejecutan aparte en entornos de desarrollo. La existencia de estas medidas no equivale a una auditoría de seguridad.

Los incidentes de convivencia tienen un canal separado en [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
