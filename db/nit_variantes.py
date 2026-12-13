"""Variantes con que SECOP publica un NIT (datos abiertos rpmr-utcd, SECOP Integrado): sin digito de verificacion,
con el digito pegado, con guion y con puntos (900123456, 9001234567, 900123456-7, 900.123.456-7, 900.123.456).
El digito de verificacion se calcula con el algoritmo de la DIAN (pesos 3, 7, 13, ... modulo 11).
Uso: python3 -I db/nit_variantes.py <nits por lote> < nits.txt   (un NIT sin DV por linea, solo digitos)
Imprime una linea por lote: <lista para SoQL IN>  TAB  <Array de ClickHouse con las variantes>  TAB  <Array con el NIT de cada una>.
Solo digitos entran a las listas (lo demas se descarta), asi que el texto se puede pegar en SoQL y SQL sin escapar."""
import re
import sys

PESOS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]


def dv(nit):
    s = sum(int(d) * p for d, p in zip(reversed(nit), PESOS))
    r = s % 11
    return r if r < 2 else 11 - r


def puntos(nit):
    return re.sub(r"(?<=\d)(?=(\d{3})+$)", ".", nit)


def variantes(nit):
    d = str(dv(nit))
    return list(dict.fromkeys([nit, nit + d, f"{nit}-{d}", f"{puntos(nit)}-{d}", puntos(nit)]))


lote = int(sys.argv[1]) if len(sys.argv) > 1 else 40
nits = [n for n in dict.fromkeys(x.strip() for x in sys.stdin) if re.fullmatch(r"\d{5,10}", n)]
for i in range(0, len(nits), lote):
    pares = [(v, n) for n in nits[i:i + lote] for v in variantes(n)]
    soql = ",".join(f"'{v}'" for v, _ in pares)
    print(soql, "[" + soql + "]", "[" + ",".join(f"'{n}'" for _, n in pares) + "]", sep="\t")
