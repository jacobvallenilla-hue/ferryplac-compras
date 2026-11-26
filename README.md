# Ferryplac · Compras inteligentes (versión Firebase)

La app de compras de Ferryplac publicada como la de Turpialcut: página en **Firebase Hosting**
(proyecto `ferryplac-a7a18`), ingreso con las **cuentas de Turpial** y datos compartidos en
**Firestore**. Todo dentro del plan gratis (Spark).

## Cómo funciona

| Parte | Dónde vive | Quién la ve |
|---|---|---|
| Programa de la app (`web/app.html`, sin datos) | Firebase Hosting `ferryplac-compras.web.app` | Cualquiera con el enlace (es solo código) |
| Datos del ERP, catálogo de proveedores, quiebres, lista Masisa | Firestore `organizaciones/{local}/compras_datos` | Solo cuentas del local que sean **admin** o tengan permiso **venta** |
| Borradores de OC, cotizaciones, correcciones, gastos, parámetros | Firestore `organizaciones/{local}/compras_estado` | Las mismas cuentas |

Los permisos son los mismos de la vista de Ventas de Turpial (`web/ventas/contratos.mjs`):
miembro activo del local con rol `admin` o permiso `venta`. Las reglas de Firestore
(`reglas/compras.rules`) son las que realmente lo hacen cumplir.

## Puesta en marcha (una sola vez)

1. **Secreto:** en este repositorio, *Settings → Secrets and variables → Actions → New repository secret*,
   crear `FIREBASE_SERVICE_ACCOUNT_FERRYPLAC_A7A18` con el mismo JSON que tiene el repo de Turpial.
2. **Reglas:** *Actions → «Publicar reglas de Compras en Firestore» → Run workflow*, escribir
   `PUBLICAR_REGLAS_COMPRAS`, acción `agregar`. Descarga las reglas vigentes, les suma solo el bloque de
   Compras (comprueba que las de Turpial queden idénticas) y guarda un respaldo como artefacto.
   Para deshacerlo: mismo flujo con acción `quitar`.
3. **Página:** *Actions → «Publicar página de Compras (solo Hosting)» → Run workflow*, escribir
   `PUBLICAR_COMPRAS`. Crea el sitio si no existe y publica `web/`.
4. Abrir `https://ferryplac-compras.web.app`, entrar con la cuenta de Turpial y apretar
   **Subir HTML con datos** con el último `Ferryplac_Compras_<fecha>.html`.

## Uso diario

- **Datos nuevos del ERP:** dentro de la app, *Cargar archivos* (como siempre) → se comparten solos.
  O desde el botón **Nube → Actualizar datos con un HTML…** con un HTML nuevo completo.
- **Versión nueva del programa:** `python3 -I scripts/preparar_app.py Ferryplac_Compras_<fecha>.html web/app.html`,
  subir el cambio y correr el flujo de publicar página.

## Revisiones

```
python3 -I scripts/verificar_web.py web     # la app no lleva datos ni credenciales
node --test tests/*.test.mjs                # núcleo: compresión, armado, permisos
```

## Si algo falla al entrar

- «Correo o contraseña incorrectos»: es la misma cuenta de Turpialcut.
- «Tu cuenta no tiene permiso…»: falta el permiso `venta` en Turpial, o faltan las reglas (paso 2).
- «La clave web de Firebase no acepta esta dirección»: en Google Cloud → Credenciales → la clave web,
  agregar `https://ferryplac-compras.web.app/*` a los sitios permitidos.
