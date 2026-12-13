-- Plantilla de un agente de control de observacion (db/agentes/C*.sql): __CONSULTA__ es la consulta del agente, {regla:String}
-- su codigo (C1..C5) y {v:UInt64} la version de la corrida (epoch ms). La corren db/agentes/correr.sh (SQL_CONSULTA) y el cron
-- de Vercel (web/lib/ciclo, ADR 0032). Idempotente: id = regla:contrato, version = hora de la corrida (ReplacingMergeTree deja la
-- ultima). Una alerta abierta que la corrida ya no produce pasa a RESUELTA (resuelta_por = agente), sin UPDATE.
INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, version, ts)
SELECT concat(regla, ':', entidad_id), 'observacion', regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, {v:UInt64}, now64(3)
FROM (
__CONSULTA__
) AS a;

INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, estado, resuelta_por, version, ts)
SELECT id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, 'RESUELTA', 'agente', {v:UInt64}, now64(3)
FROM alertas FINAL WHERE emergencia_id = 'observacion' AND regla = {regla:String} AND estado = 'ABIERTA' AND version < {v:UInt64};

SELECT concat({regla:String}, ': ', toString(count()), ' alertas abiertas')
FROM alertas FINAL WHERE emergencia_id = 'observacion' AND regla = {regla:String} AND estado = 'ABIERTA';
