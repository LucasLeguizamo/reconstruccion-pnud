-- FNGRD, paso 1 (ADR 0018, docs/HISTORICO.md §11): los actos de la UNGRD que transfieren al FIC de cada territorio,
-- leidos a mano de cada resolucion. {csv:String} = contenido de db/fuentes/fngrd_sismo_transferencias.csv (lo pasan
-- db/ingesta_fngrd.sh y web/lib/ciclo/pasos.ts). Idempotente: ReplacingMergeTree por (resolucion, tipo).
INSERT INTO transferencias_fngrd (resolucion, tipo, fecha, modifica, territorio, departamento, fic, valor, acumulado_declarado,
  hogares, cdp, rubro, fuente_url)
SELECT * FROM format(CSVWithNames, 'resolucion String, tipo String, fecha Date, modifica String, territorio String,
  departamento String, fic String, valor Decimal(18, 2), acumulado_declarado Nullable(Decimal(18, 2)), hogares Nullable(UInt32),
  cdp String, rubro String, fuente_url String', {csv:String});

SELECT concat('OK: ', toString(count()), ' actos en transferencias_fngrd') FROM transferencias_fngrd FINAL;
