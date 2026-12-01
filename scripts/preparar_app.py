#!/usr/bin/env python3
"""Prepara web/app.html a partir de un Ferryplac_Compras_<fecha>.html.

Saca los datos del negocio (modelo del ERP, catálogo de proveedores, quiebres y
lista Masisa) y deja marcadores. Lo que queda es solo el programa: es lo que se
publica en Firebase Hosting. Los datos se suben aparte, desde la página, a
Firestore (solo los ve quien inicia sesión con una cuenta autorizada).

Uso:
  python3 -I scripts/preparar_app.py Ferryplac_Compras_2026-11-26.html web/app.html
  python3 -I scripts/preparar_app.py ORIGEN.html web/app.html --datos carpeta/   # además guarda los datos como .json
"""
import json
import pathlib
import re
import sys

# id del <script> en el HTML -> nombre del bloque de datos en Firestore
BLOQUES = {"model": "modelo", "catpdata": "catp", "qtdata": "qt", "masisaTpl": "masisa"}
MARCA = "/*FP:DATOS:%s*/"


def separar(html: str):
    datos = {}
    for sid, nombre in BLOQUES.items():
        patron = re.compile(r'(<script id="%s"[^>]*>)(.*?)(</script>)' % re.escape(sid), re.S)
        encontrados = patron.findall(html)
        if len(encontrados) != 1:
            raise SystemExit(f"Se esperaba exactamente un <script id=\"{sid}\"> y hay {len(encontrados)}")
        contenido = encontrados[0][1]
        if nombre != "masisa":
            json.loads(contenido)  # debe ser JSON válido
        datos[nombre] = contenido.strip()
        html = patron.sub(lambda m: m.group(1) + MARCA % nombre + m.group(3), html, count=1)
    if "window.__NUBE__" not in html:
        raise SystemExit("Este HTML no tiene el modo nube (window.__NUBE__): no sirve para la página compartida")
    # Compromisos de feria escritos en el código (proveedores, montos, condiciones): no van en
    # la app pública. En la nube se guardan en compras_estado/fp2_ferias (solo cuentas autorizadas).
    feria = re.compile(r'^const FERIA_EMB = (.*);[ \t]*$', re.M)
    encontrados = feria.findall(html)
    if len(encontrados) > 1:
        raise SystemExit(f"Se esperaba a lo más una línea «const FERIA_EMB = …;» y hay {len(encontrados)}")
    if encontrados:
        json.loads(encontrados[0])  # debe ser JSON válido
        datos["ferias"] = encontrados[0].strip()
        html = feria.sub(lambda m: "const FERIA_EMB = {};  /*FP:SIN_FERIAS: en la nube van en compras_estado/fp2_ferias*/", html, count=1)
    return html, datos


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(2)
    origen, destino = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    html = origen.read_text(encoding="utf-8")
    app, datos = separar(html)
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(app, encoding="utf-8")
    print(f"{destino}: {len(app.encode()):,} bytes (sin datos)")
    for n, c in datos.items():
        print(f"  dato retirado {n}: {len(c.encode()):,} bytes")
    if "--datos" in sys.argv:
        carpeta = pathlib.Path(sys.argv[sys.argv.index("--datos") + 1])
        carpeta.mkdir(parents=True, exist_ok=True)
        for n, c in datos.items():
            (carpeta / f"{n}.txt").write_text(c, encoding="utf-8")


if __name__ == "__main__":
    main()
