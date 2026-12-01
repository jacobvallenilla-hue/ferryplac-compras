#!/usr/bin/env python3
"""Revisa web/ antes de publicar: la app no debe llevar datos del negocio dentro."""
import pathlib
import re
import sys

WEB = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "web")
errores = []

app = (WEB / "app.html").read_text(encoding="utf-8")
for n in ["modelo", "catp", "qt", "masisa"]:
    if app.count(f"/*FP:DATOS:{n}*/") != 1:
        errores.append(f"app.html: falta (o se repite) el marcador de «{n}»")
for sid in ["model", "catpdata", "qtdata", "masisaTpl"]:
    m = re.search(r'<script id="%s"[^>]*>(.*?)</script>' % sid, app, re.S)
    if not m or not m.group(1).strip().startswith("/*FP:DATOS:"):
        errores.append(f"app.html: el bloque {sid} trae datos; prepárala con scripts/preparar_app.py")
for m in re.finditer(r"^const FERIA_EMB = (.*?);", app, re.M):
    if m.group(1).strip() != "{}":
        errores.append("app.html: trae compromisos de feria dentro (FERIA_EMB); prepárala con scripts/preparar_app.py")
if "window.__NUBE__" not in app:
    errores.append("app.html: no tiene el modo nube")
if len(app.encode()) > 8_000_000:
    errores.append(f"app.html pesa {len(app.encode()):,} bytes: parece que trae datos")
for f in ["index.html", "compras-core.mjs", "nube-firebase.mjs"]:
    if not (WEB / f).is_file():
        errores.append(f"falta web/{f}")
for f in WEB.rglob("*"):
    if f.is_file() and re.search(r'"private_key"|BEGIN PRIVATE KEY|service_account', f.read_text(encoding="utf-8", errors="ignore")):
        errores.append(f"{f}: parece contener una credencial privada")

if errores:
    print("\n".join("ERROR: " + e for e in errores))
    raise SystemExit(1)
print(f"web/ lista para publicar · app.html {len(app.encode()):,} bytes sin datos")
