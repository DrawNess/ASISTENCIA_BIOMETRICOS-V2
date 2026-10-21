# Guía · Instalar la app del celular (APK desde la web)

La app del celular (Android, Flutter, `apps/movil-v2`) se reparte **por APK desde
nuestra propia web**, en la página pública `/app` (ADR-083). No está en Play Store:
la persona la descarga, Android muestra sus avisos de seguridad, y la página
explica cada uno. Para el iPhone no hay APK: cuando exista la versión iOS irá por
TestFlight o por el App Store con distribución no listada.

## Lo que ve la persona

- `https://asistencia.gemmatex.store/app` (también desde Mi perfil → Accesos →
  "Instalar la app"): botón **Descargar para Android**, versión, peso y fecha,
  qué tiene de nuevo, el código QR del enlace (para abrirla desde la computadora)
  y los cinco pasos con las pantallas de seguridad en sus palabras exactas:
  1. Abrir el archivo descargado.
  2. "Por tu seguridad, tu teléfono no puede instalar aplicaciones desconocidas de
     esta fuente" → Configuración → Permitir de esta fuente (una sola vez).
  3. Instalar; si Play Protect dice "¿Instalar app desconocida?" → Más detalles →
     Instalar de todos modos.
  4. Entrar con la misma cuenta de la web; aceptar ubicación y cámara.
  5. Actualizar: descargar e instalar encima, sin desinstalar.
- El botón **Imprimir esta guía** la deja en una hoja A4 para pegar en la oficina.

## Dónde viven los archivos

La imagen de la web no trae el APK: Caddy sirve `/descargas/*` desde el volumen
`/srv/descargas`, que es una carpeta fuera del repo:

| Dónde | Carpeta |
|---|---|
| Dev (compose desde `docker/`) | `../../descargas` → `~/Projects/Asistencia/descargas/` |
| VPS | la misma regla: `/srv/gemmatex/apps/descargas/`; o `DESCARGAS_DIR=/ruta` en el `.env` |

Dentro van dos archivos:

- `gemmatex-asistencia.apk`: siempre la versión vigente (el nombre no cambia, así
  el enlace y el QR sirven para siempre).
- `app.json`: lo que muestra la página.

```json
{
  "version": "2.5.12",
  "archivo": "gemmatex-asistencia.apk",
  "tamanoMb": 62,
  "fecha": "2026-10-20",
  "android": "8.0 o más nuevo",
  "novedades": ["Horas extra por día, desde tus marcas", "..."]
}
```

Si `app.json` falta, la página igual ofrece la descarga, sin versión.

## Publicar una versión nueva

1. Subir `version:` en `apps/movil-v2/pubspec.yaml` y compilar:
   `flutter build apk --release` (queda en `build/app/outputs/flutter-apk/app-release.apk`).
2. Copiar al VPS: `scp app-release.apk gemmatex-vps:/srv/gemmatex/apps/descargas/gemmatex-asistencia.apk`
   y actualizar `app.json` (versión, peso, fecha, novedades).
3. Avisar con un anuncio en la web ("Ya está la versión 2.5.13: entra a /app").
   Como el APK se firma siempre con la misma clave, se instala encima de la anterior.

No hace falta reconstruir ni reiniciar la web: Caddy lee la carpeta en cada pedido
y `/descargas/*` va con `Cache-Control: no-cache`.

## Por qué no la tienda (por ahora)

El usuario decidió el 2026-10-21 seguir con el APK. Las opciones con tienda
(Play Console de organización con pruebas internas y producción; App Store con
distribución no listada) quedan anotadas en el ADR-083 para cuando se quiera dar
el paso: son las que quitan los avisos de seguridad.
