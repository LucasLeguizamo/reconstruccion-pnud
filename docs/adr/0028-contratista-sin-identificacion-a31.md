# ADR-0028: A31, contratista sin identificación

**Estado**: Aceptada (calibración preliminar)
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) (disciplina de ruido) · [0024](0024-persona-natural-efectiva-ley-1581.md) (seudónimos `PN-`) · [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) (`aud_alcance_Axx`) · [PARAMETROS.md](../PARAMETROS.md) §21

## Contexto

`CO1.PCCNTR.10017107` ($1.800 M, Secretaría de Gestión del Riesgo de Cali, una unión temporal para alimentación de la Policía) trae en SECOP el NIT «No Definido». Puntuaba BAJO 5 (solo A19). Sin identificador no se puede consultar RUES, sanciones ni historial: nadie puede verificar quién recibió el pago. Ninguna regla lo veía, porque todas las de contratista parten del NIT.

## Medición (corrida `aud-1797155357179`, 17.290 contratos, 985 de la crisis)

Valores de `proveedor_id` que no son un identificador usable (ni `PN-` ni 5 o más dígitos tras quitar puntos, guion y espacios, o solo ceros):

| Valor | Contratos | Valor | En la crisis |
|---|---:|---:|---:|
| `No Definido` | 32 | $153.556 M | 1 ($1.800 M) |
| vacío | 1 | $281 M | 0 |
| `000000000` | 1 | $291 M | 0 |
| **Total** | **34 (0,20 %)** | **$154.127 M** | **1 (0,10 % de 985)** |

No hay otros formatos: `PN-…` son los 11.454 seudónimos de persona natural (ADR 0024) y `89844800-2` es un NIT con DV. La regla no es ruidosa en el universo (0,2 % < `aud_regla_ruidosa_pct` 10 %). 31 de los 34 son anteriores al sismo y 2 de periodo OTRO; mediana $1.316 M, 17 por encima de $1.000 M. No hizo falta un piso de valor.

## Decisión

1. **A31** (`CONTRATISTA`, `CONDICIONADA`, severidad `ALTA`, 30 puntos): contrato cuyo `proveedor_id` no es un identificador usable. El texto dice el valor en SECOP, el monto sin verificar y «razón para revisar: pedir el NIT del contratista en el contrato firmado». Es un indicador y no una prueba: el NIT puede estar en el contrato firmado y faltar solo en el dato abierto. El nombre del contratista solo sale si no es persona natural (Ley 1581).
2. **30 puntos**: con A19 suma 35, MEDIO (corte 20), y no llega a ALTO (40) por sí sola. Es la mitad de A27 (40) y el doble de las indicadoras BAJA: un contratista que no se puede verificar pesa más que uno que se verificó con un matiz.
3. **`aud_alcance_A31 = CRISIS`** (patrón ADR 0025). Con alcance al universo, los 33 históricos pasarían a MEDIO o más (uno a ALTO) y el MEDIO de antes del sismo, que ADR 0025 bajó de 27 a 5, volvería a más de 30 con datos de 2018 a 2025 que la auditoría no calibra. Ampliar es cambiar el parámetro. Los 33 históricos quedan medidos aquí.
4. **Cobertura**: tipo nuevo `CONTRATISTA_NO_IDENTIFICABLE` (orden 25), estado **PARCIAL**: detecta el identificador ausente en la crisis, no verifica que un NIT bien formado exista ni su DV, y deja fuera el histórico.
5. Todos los números están en PARAMETROS §21 y en la semilla de `db/schema.sql` (versión 1, claves nuevas: no toca las vigentes).

## Antes y después (misma caché de Croma, 0 créditos; corrida `aud-a31-1797162709`)

| Contrato | Antes | Después |
|---|---|---|
| `CO1.PCCNTR.10017107` | BAJO 5 (A19) | MEDIO 35 (A19 + A31) |

Crisis (985): CRITICO 4, ALTO 9, MEDIO 33 → 34, BAJO 612 → 611, SIN_HALLAZGOS 327. Antes del sismo no cambia (MEDIO 5).

## Consecuencias

- Un contratista «No Definido» ya no pasa por BAJO. Sigue sin entrar a la compuerta S10 (ALTO o más): es MEDIO.
- Si SECOP publica el NIT después, la siguiente corrida lo quita.
- Riesgo conocido: un NIT mal escrito pero con 5 o más dígitos no se detecta (PARCIAL).
