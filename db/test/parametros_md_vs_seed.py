#!/usr/bin/env python3
"""Compara docs/PARAMETROS.md con la semilla de `parametros` (version 1, emergencia_id '*').

Uso: parametros_md_vs_seed.py <PARAMETROS.md> <semilla.tsv>
  semilla.tsv = clave <TAB> valor_num <TAB> valor_txt (una fila por clave sembrada).
Sale con 1 si una clave del md no coincide con la semilla, o si falta o sobra una clave.

Que se lee del md (solo esto, el resto del documento es prosa):
  - tablas con encabezado «| Parametro | Valor |» (todas las secciones): la(s) clave(s) entre `comillas`
    de la primera columna y el valor de la segunda. Las filas sin clave entre comillas (p. ej. «Presupuesto
    inicial» de la demo) no son parametros y se ignoran. Las tablas «Valor propuesto» (§13) son pendientes
    y no estan sembradas: no se leen.
  - §1 (tabla «Codigo | Rubro | % del presupuesto»): produce peso_inicial_<CODIGO> = porcentaje / 100.
  - §12 (tabla «Convencion | Valor»): solo `rubro_reserva` (texto).
  - §21 (tabla «Regla | Nombre | Tipo | Aplicacion | Condicion | Umbral | Severidad | Puntos | Fuente legal»): por cada regla
    `A<n>` produce aud_nombre_A<n> y aud_base_legal_A<n> (la celda tal cual), aud_tipo_A<n>, aud_aplicacion_A<n>,
    aud_severidad_A<n> (texto entre `comillas`) y aud_puntos_A<n> (numero).

Normalizacion minima del valor (lo demas se compara tal cual):
  - se descarta todo lo que sigue al primer numero/booleano («20.000.000 (≈ USD ...)» -> 20000000;
    «1.00 (uso ≥ este valor = BLOQUEADO)» -> 1.00).
  - separador de miles con punto cuando el numero es ^\\d{1,3}(\\.\\d{3})+$ («20.000.000», «1.000» -> 1000);
    cualquier otro «0.80» es decimal.
  - «N %» = N/100 («1 %» -> 0.01, «0 %» -> 0).
  - true/false -> 1/0.
  - filas con varias claves («`a` / `b` | 90 / 30», «`a`, `b` | 20, 15») se reparten uno a uno
    (y deben traer tantos valores como claves). Se quita antes el texto entre parentesis.
  - si la semilla guarda el valor en valor_txt (p. ej. rubro_reserva = RES) se compara el primer
    token entre `comillas` del md con valor_txt. Un «\|» dentro de la celda es un «|» del valor (regex de §20).
"""
import re
import sys
from decimal import Decimal

# Claves del md que NO se siembran en `parametros`, con la razon. Cualquier otra diferencia falla.
EXCEPCIONES_MD_SIN_SEMILLA = {
    "ia_campos_nunca_inferidos": "lista de campos (CUFE, NIT, total), no un numero: la aplica el extractor, no se lee de `parametros`",
}


def num(txt):
    """Primer valor numerico/booleano de una celda, normalizado. None si no hay."""
    t = txt.replace("`", "").strip()
    m = re.match(r"(true|false)\b", t)
    if m:
        return Decimal(1 if m.group(1) == "true" else 0)
    m = re.match(r"(\d[\d.,]*)\s*(%)?", t)
    if not m:
        return None
    s = m.group(1).rstrip(".,")
    if re.fullmatch(r"\d{1,3}(\.\d{3})+", s):
        s = s.replace(".", "")
    v = Decimal(s)
    return v / 100 if m.group(2) else v


def tablas(md):
    """Rinde (encabezado, filas) de cada tabla markdown; fila = lista de celdas."""
    bloque = []
    for linea in md.splitlines() + [""]:
        if linea.lstrip().startswith("|"):
            # celdas separadas por «|» sin escapar: un «\|» dentro de una celda (p. ej. una expresion regular de §20) es texto
            celdas = re.split(r"(?<!\\)\|", linea.strip().strip("|"))
            bloque.append([c.strip().replace("\\|", "|") for c in celdas])
        else:
            if len(bloque) >= 2:
                yield bloque[0], bloque[2:]
            bloque = []


def leer_md(md):
    out, problemas = {}, []
    for enc, filas in tablas(md):
        e = [c.lower().replace("á", "a").replace("ó", "o").replace("ç", "c") for c in enc]
        if e[:2] == ["parametro", "valor"] and len(e) == 2:
            for f in filas:
                claves = re.findall(r"`([a-zA-Z0-9_]+)`", f[0])
                if not claves or "`" not in f[0]:
                    continue
                val = f[1]
                if len(claves) == 1:
                    out[claves[0]] = val
                else:
                    partes = [p for p in re.split(r"\s*/\s*|\s*,\s*", re.sub(r"\([^)]*\)", "", val).strip()) if p]
                    if len(partes) != len(claves):
                        problemas.append(f"fila con {len(claves)} claves y {len(partes)} valores: {f[0]} | {val}")
                        continue
                    out.update(zip(claves, partes))
        elif e[:3] == ["codigo", "rubro", "% del presupuesto"]:
            for f in filas:
                cod = re.findall(r"`([A-Z]+)`", f[0])
                if cod:
                    out[f"peso_inicial_{cod[0]}"] = f[2]
        elif e == ["regla", "nombre", "tipo", "aplicacion", "condicion", "umbral", "severidad", "puntos", "fuente legal"]:
            # §21 criterios de auditoria: una fila por regla A<n> -> aud_nombre_ y aud_base_legal_ (texto plano de la celda),
            # aud_tipo_, aud_aplicacion_, aud_severidad_ (texto entre `comillas`) y aud_puntos_.
            for f in filas:
                cod = re.findall(r"`(A\d+)`", f[0])
                if cod:
                    r = cod[0]
                    out[f"aud_nombre_{r}"], out[f"aud_base_legal_{r}"] = f"`{f[1]}`", f"`{f[8].replace('`', '')}`"
                    out[f"aud_tipo_{r}"], out[f"aud_aplicacion_{r}"] = f[2], f[3]
                    out[f"aud_severidad_{r}"], out[f"aud_puntos_{r}"] = f[6], f[7]
        elif e[:2] == ["convencion", "valor"]:
            for f in filas:
                if f[0] == "`rubro_reserva`":
                    out["rubro_reserva"] = f[1]
    return out, problemas


def main():
    md = open(sys.argv[1], encoding="utf-8").read()
    seed = {}
    for linea in open(sys.argv[2], encoding="utf-8").read().splitlines():
        c, n, t = (linea.split("\t") + ["", ""])[:3]
        seed[c] = (Decimal(n), t)
    doc, errores = leer_md(md)
    for k in sorted(doc):
        if k not in seed:
            if k in EXCEPCIONES_MD_SIN_SEMILLA:
                print(f"nota: {k} esta en el md y no se siembra ({EXCEPCIONES_MD_SIN_SEMILLA[k]})")
            else:
                errores.append(f"{k}: esta en el md y no en la semilla")
            continue
        n, t = seed[k]
        if t:
            tok = re.findall(r"`([^`]+)`", doc[k])
            if not tok or tok[0] != t:
                errores.append(f"{k}: md {doc[k]!r} != semilla valor_txt {t!r}")
        else:
            v = num(doc[k])
            if v is None or v != n:
                errores.append(f"{k}: md {doc[k]!r} -> {v} != semilla {n}")
    for k in sorted(set(seed) - set(doc)):
        errores.append(f"{k}: esta en la semilla y no en el md")
    if errores:
        print("DIFERENCIAS md <-> semilla:")
        for e in errores:
            print("  -", e)
        sys.exit(1)
    print(f"OK {len(doc)} claves del md coinciden con la semilla v1 ({len(seed)} sembradas)")


main()
