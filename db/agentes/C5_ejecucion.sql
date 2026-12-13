-- C5 · Ejecucion por encima de lo contratado (ALERTA). Invariantes 2 y 3 de PARAMETROS §2 vistas desde fuera:
-- Solo contratos de urgencia manifiesta (justificacion = 'Urgencia manifiesta'): la poblacion con que se calibraron sus umbrales (ADR 0009); v_contratos
-- tambien trae los contratos ORDINARIO de las entidades del SNGRD (PR #30).
-- facturado <= valor del contrato y pagado <= valor del contrato. Sin umbral: es una invariante.
-- Incluye contratos publicados con valor $0 que ya facturan o pagan. valor = exceso en COP, umbral = 0.
-- Columnas calificadas (k.): en ClickHouse el alias `valor` de la salida taparia la columna en el WHERE.
WITH (x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop
SELECT
    'C5' AS regla, 'ALERTA' AS nivel, 'CONTRATO' AS entidad_tipo, k.id_contrato AS entidad_id,
    greatest(k.valor_facturado, k.valor_pagado) - k.valor AS valor, 0 AS umbral, 'COP sobre el valor del contrato' AS unidad,
    concat(if(k.valor = 0, 'Publicado con valor $0', concat('Contrato por $', cop(k.valor))),
           ' y ya tiene $', cop(k.valor_facturado), ' facturado y $', cop(k.valor_pagado), ' pagado: $',
           cop(greatest(k.valor_facturado, k.valor_pagado) - k.valor), ' por encima de lo contratado') AS detalle,
    '' AS evidencia
FROM v_contratos AS k
WHERE k.justificacion = 'Urgencia manifiesta' AND (k.valor_facturado > k.valor OR k.valor_pagado > k.valor)
