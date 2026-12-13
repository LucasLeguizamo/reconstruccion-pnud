-- S5 (vinculos) de la auditoria que no salen de comparar proveedores auditados entre si (web/scripts/auditoria.ts), sino de
-- buscar en SECOP (Croma secop/contracts-search y bidders-search, ya en croma_cache) los contratos del documento del
-- representante legal que da RUES. Solo NIT y razon social, nunca el documento de la persona (Ley 1581).
-- Se cuelga de la ULTIMA evaluacion del proveedor (proveedores FINAL); correr despues de web/scripts/auditoria.ts proveedores.
-- Idempotente: no inserta si esa evaluacion ya tiene esta senal (S5 de secop/contracts-search). A16 la lee junto con la S5 de
-- la reputacion (RUES, Supersociedades, SECOP; ADR 0023), que puede estar en la misma evaluacion. Calibracion: PARAMETROS §21.
INSERT INTO proveedor_senales (emergencia_id, nit, evaluacion_id, codigo, disparada, puntos, valor, umbral, fuente, croma_endpoint, detalle)
SELECT 'auditoria', p.nit, p.evaluacion_id, 'S5', 1, 25, v.valor, 'representante legal compartido', 'SECOP', 'secop/contracts-search', v.detalle
FROM proveedores AS p FINAL
INNER JOIN (SELECT * FROM values('nit String, valor String, detalle String',
    ('901704672', 'NIT 900144171, consorcio CR BIO (NIT 900954414)',
     'Dispara: su representante legal principal (RUES) tambien representa en SECOP a MT5 Estudio de Arquitectura SAS (NIT 900144171, 4 contratos, $1.334 M) y figura en el Consorcio CR BIO (NIT 900954414, $723 M)'))) AS v
    ON v.nit = p.nit
WHERE p.emergencia_id = 'auditoria'
  AND (p.nit, p.evaluacion_id) NOT IN (SELECT nit, evaluacion_id FROM proveedor_senales WHERE emergencia_id = 'auditoria' AND codigo = 'S5' AND disparada = 1 AND croma_endpoint = 'secop/contracts-search');
