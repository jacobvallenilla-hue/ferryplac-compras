#!/usr/bin/env python3
"""Suma (o quita) el bloque de reglas de Compras a las reglas VIGENTES de Firestore.

No cambia ni una letra de las reglas de Turpial: solo inserta el bloque marcado
«FERRYPLAC COMPRAS» justo después de `match /databases/{database}/documents {`.
Si el bloque ya estaba, lo reemplaza por la versión nueva.

  python3 -I scripts/unir_reglas.py VIGENTES.rules reglas/compras.rules SALIDA.rules
  python3 -I scripts/unir_reglas.py VIGENTES.rules --quitar SALIDA.rules
"""
import re
import sys

INICIO = "// === FERRYPLAC COMPRAS: inicio"
FIN = "// === FERRYPLAC COMPRAS: fin ==="
ANCLA = re.compile(r"match\s+/databases/\{database\}/documents\s*\{[^\n]*\n")


def quitar(texto: str) -> str:
    i = texto.find(INICIO)
    if i == -1:
        return texto
    j = texto.find(FIN, i)
    if j == -1:
        raise SystemExit("Las reglas vigentes tienen el inicio del bloque de Compras pero no el fin: revisar a mano")
    ini = texto.rfind("\n", 0, i) + 1      # desde el comienzo de la línea
    fin = texto.find("\n", j)
    fin = len(texto) if fin == -1 else fin + 1
    return texto[:ini] + texto[fin:]


def unir(vigentes: str, bloque: str) -> str:
    base = quitar(vigentes)
    m = ANCLA.search(base)
    if not m:
        raise SystemExit("No encontré `match /databases/{database}/documents {` en las reglas vigentes")
    if not bloque.endswith("\n"):
        bloque += "\n"
    return base[: m.end()] + bloque + base[m.end():]


def main():
    a = sys.argv[1:]
    if len(a) != 3:
        print(__doc__)
        raise SystemExit(2)
    vigentes = open(a[0], encoding="utf-8").read()
    if "service cloud.firestore" not in vigentes or len(vigentes) < 1000:
        raise SystemExit("Las reglas vigentes están vacías o tienen un formato inesperado")
    if a[1] == "--quitar":
        salida = quitar(vigentes)
    else:
        bloque = open(a[1], encoding="utf-8").read()
        if INICIO not in bloque or FIN not in bloque:
            raise SystemExit("El bloque de Compras no tiene sus marcas de inicio y fin")
        salida = unir(vigentes, bloque)
        # comprobación: al quitar el bloque quedan las reglas de Turpial exactamente iguales
        if quitar(salida) != quitar(vigentes):
            raise SystemExit("La unión cambió reglas que no son de Compras: se cancela")
    open(a[2], "w", encoding="utf-8").write(salida)
    print(f"Reglas vigentes: {len(vigentes):,} caracteres · resultado: {len(salida):,} caracteres")


if __name__ == "__main__":
    main()
