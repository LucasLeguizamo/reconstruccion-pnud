-- Variantes con que SECOP publica un NIT (datos abiertos rpmr-utcd, SECOP Integrado): sin digito de verificacion, con el
-- digito pegado, con guion y con puntos (900123456, 9001234567, 900123456-7, 900.123.456-7, 900.123.456). El digito de
-- verificacion es el de la DIAN: pesos 3, 7, 13, ... sobre los digitos de derecha a izquierda, modulo 11.
-- Una fila: pares = Array((variante, NIT)) de los NIT de {nits:Array(String)} (solo digitos, lo garantiza historial_nits.sql).
-- Sin «;» final: historial_lote.sql lo incluye como subconsulta (__INCLUIR) y db/test/verificar.sh lo corre con db/query.sh.
WITH
    (n -> toString(if(arraySum(arrayMap((c, w) -> toUInt32(c) * w, arrayReverse(splitByString('', n)), arraySlice([3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71], 1, length(n)))) % 11 < 2, arraySum(arrayMap((c, w) -> toUInt32(c) * w, arrayReverse(splitByString('', n)), arraySlice([3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71], 1, length(n)))) % 11, 11 - arraySum(arrayMap((c, w) -> toUInt32(c) * w, arrayReverse(splitByString('', n)), arraySlice([3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71], 1, length(n)))) % 11))) AS dv,
    (n -> reverse(arrayStringConcat(extractAll(reverse(n), '[0-9]{1,3}'), '.'))) AS pts,
    (n -> arrayDistinct([n, concat(n, dv(n)), concat(n, '-', dv(n)), concat(pts(n), '-', dv(n)), pts(n)])) AS variantes
SELECT arrayFlatten(arrayMap(n -> arrayMap(v -> (v, n), variantes(n)), {nits:Array(String)})) AS pares
