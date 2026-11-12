# Guía · Instalar la app del celular (APK desde la web)

La app del celular (Android, Flutter, `apps/movil-v2`) se reparte **por APK desde
nuestra propia web**, en la página pública `/app` (ADR-083). No está en Play Store:
la persona la descarga, Android muestra sus avisos de seguridad, y la página
explica cada uno. Para el iPhone no hay APK: cuando exista la versión iOS irá por
TestFlight o por el App Store con distribución no listada.

## Lo que ve la persona

- `https://asistencia.gemmatex.store/app`, con sesión (desde el 2026-10-22): se
  llega desde el menú de la cuenta (el avatar de arriba) → **App del celular**, o
  desde Mi perfil → Accesos → "Instalar la app". Si la persona abre el enlace o
  el QR sin sesión, la web le pide entrar y después la lleva a `/app`
  (`returnUrl`). Muestra el botón **Descargar para Android**, versión, peso y fecha,
  qué tiene de nuevo, el código QR del enlace (para abrirla desde la computadora)
  y los cinco pasos con las pantallas de seguridad en sus palabras exactas:
  1. Abrir el archivo descargado.
  2. "Por tu seguridad, tu teléfono no puede instalar aplicaciones desconocidas de
     esta fuente" → Configuración → Permitir de esta fuente (una sola vez).
  3. Instalar; si Play Protect dice "¿Instalar app desconocida?" → Más detalles →
     Instalar de todos modos.
  4. Entrar con la misma cuenta de la web; aceptar ubicación y cámara.
  5. Actualizar: descargar e instalar encima, sin desinstalar.
- Al final, **Míralo en video**: un video vertical (1080×1920, ~1:38) con los
  cinco pasos, con un botón por paso para saltar a esa parte. Solo aparece si
  `app.json` nombra el archivo (no sale impreso).
- El botón **Imprimir esta guía** la deja en una hoja A4 para pegar en la oficina.

## Dónde viven los archivos

La imagen de la web no trae el APK: Caddy sirve `/descargas/*` desde el volumen
`/srv/descargas`, que es una carpeta fuera del repo:

| Dónde | Carpeta |
|---|---|
| Dev (compose desde `docker/`) | `../../descargas` → `~/Projects/Asistencia/descargas/` |
| VPS | la misma regla: `/srv/gemmatex/apps/descargas/`; o `DESCARGAS_DIR=/ruta` en el `.env` |

Dentro van estos archivos:

- `gemmatex-asistencia.apk`: siempre la versión vigente (el nombre no cambia, así
  el enlace y el QR sirven para siempre).
- `app.json`: lo que muestra la página.
- `instalar-la-app.mp4` y `instalar-la-app.jpg`: el video de cómo instalar y su
  portada (opcionales: si `app.json` no los nombra, la sección no aparece).

```json
{
  "version": "2.5.12",
  "build": 18,
  "minima": "2.5.0",
  "archivo": "gemmatex-asistencia.apk",
  "tamanoMb": 62,
  "fecha": "2026-10-20",
  "android": "8.0 o más nuevo",
  "novedades": ["Horas extra por día, desde tus marcas", "..."],
  "video": "instalar-la-app.mp4",
  "poster": "instalar-la-app.jpg",
  "videoDatos": "antes-de-empezar.mp4",
  "posterDatos": "antes-de-empezar.jpg"
}
```

Si `app.json` falta, la página igual ofrece la descarga, sin versión ni video.

`build` (el número después del `+` en `pubspec.yaml`) y `minima` son para la app
(ADR-113, desde la 2.12): ver "La app avisa que hay una versión nueva".

## El video

No es una grabación de un celular: son las pantallas de Android recreadas
(Chrome, el aviso de fuente desconocida, Ajustes, el instalador, Play Protect,
los permisos) más la página `/app` real y la app real (el prototipo V2, como en el
comercial), animadas por tiempo y renderizadas cuadro por cuadro. Así no sale
ningún dato de una persona real y se puede rehacer cuando cambie un paso.

- Fuente: `~/Documents/APP-ASISTENCIA/instalar-video/tutorial.html` (textos,
  tiempos y pantallas), `img/pagina-app.png` (captura de `/app` a 412 px de ancho)
  e `img/icono.png` (el ícono de la app). Vista previa: servir `APP-ASISTENCIA`
  con `python3 -m http.server 8111 --bind 127.0.0.1` y abrir
  `http://127.0.0.1:8111/instalar-video/tutorial.html`.
- Render: `node instalar-video/render/render.mjs` → `render/instalar-la-app-sin-audio.mp4`
  (H.264, 1080×1920, 30 fps, mudo); el audio (música de licencia libre de Mixkit
  y efectos sintetizados sincronizados con los toques) se mezcla después con
  `APP-ASISTENCIA/musica/herramienta/mezcla.py` → `instalar-la-app.mp4`. Portada:
  `ffmpeg -ss 5 -i instalar-la-app.mp4 -frames:v 1 -q:v 3 instalar-la-app.jpg`.
- Publicar: copiar los dos archivos a la carpeta `descargas` (dev y VPS). Los
  saltos por paso de la página (`capitulos` en `instalar-app.ts`) siguen los
  tiempos del tutorial: si se mueven los pasos, actualizar los dos.

## Publicar una versión nueva

1. Subir `version:` en `apps/movil-v2/pubspec.yaml` y compilar:
   `flutter build apk --release` (queda en `build/app/outputs/flutter-apk/app-release.apk`).
2. Copiar al VPS: `scp app-release.apk gemmatex-vps:/srv/gemmatex/apps/descargas/gemmatex-asistencia.apk`
   y actualizar `app.json` (versión, peso, fecha, novedades).
   Con `build` igual al de `pubspec.yaml`: así la app se entera aunque solo cambie el build.
3. Avisar con un anuncio en la web ("Ya está la versión 2.5.13: entra a /app").
   Como el APK se firma siempre con la misma llave (ver "La llave de firma"), se instala encima de la anterior.
   Desde la 2.12 la app avisa sola (ver abajo); el anuncio sirve para quien todavía tiene una más vieja.

## La app avisa que hay una versión nueva (desde la 2.12, ADR-113)

La app del Android lee `descargas/app.json` del servidor al entrar y, si pasaron 4
horas, al volver a ella. Si la versión publicada es más nueva que la instalada (mayor
`version`, o la misma con mayor `build`):

- **La primera vez** sale sola la hoja **Versión nueva**: la versión, lo que trae
  (`novedades`) y el botón **Actualizar**. Con "Ahora no" no vuelve a salir sola para
  esa versión.
- **Mientras no la instale**, el Inicio muestra la tarjeta "Versión nueva: 2.13.0" y
  Configuración → Versión dice "hay una nueva"; las dos abren la hoja.
- **Actualizar** baja el APK (`archivo`) dentro de la app, con su avance, y abre el
  instalador de Android, que pregunta "¿Quieres actualizar esta app?": la persona toca
  **Instalar**. La primera vez Android pide permitir que Gemmatex Asistencia instale
  apps (Configuración → Permitir de esta fuente): se activa una sola vez y se vuelve.
  Si el archivo se cortó a medias se baja de nuevo; uno entero se reusa.
- **`minima`**: si la instalada es más vieja, la hoja sale siempre y no se puede
  cerrar: solo queda Actualizar. Úsalo cuando la API ya no acepte las versiones viejas.

Sin Play Store, Android no deja que una app se actualice sin que la persona toque
Instalar: eso es lo más automático que se puede. En el iPhone (`/movil`) no hay
aviso: es la web instalable y toma la versión nueva al volver a abrirla.

No hace falta reconstruir ni reiniciar la web: Caddy lee la carpeta en cada pedido
y `/descargas/*` va con `Cache-Control: no-cache`.

## iPhone: la app como web instalable (desde 2026-10-26, ADR-095)

En iPhone no hay APK. La misma app se sirve como web instalable en
`https://asistencia.gemmatex.store/movil/` y la persona la agrega a su
pantalla de inicio desde Safari:

1. Abrir `asistencia.gemmatex.store/movil` en **Safari** (no en Chrome). (El
   archivo real es `/movil/index.html`; la web redirige si nginx no entrega el
   index de la carpeta. La regla limpia en nginx, que pide sudo:
   `location /movil/ { try_files $uri $uri/ /movil/index.html; }`.)
2. Tocar **Compartir** (el cuadrado con la flecha hacia arriba).
3. Tocar **Agregar a pantalla de inicio** y confirmar con **Agregar**.
4. Abrir la app desde el ícono nuevo (Gx) y entrar con el correo de la
   empresa y la clave.

Diferencias con Android: no hay huella ni rostro (se entra con la clave) y,
por ahora, no llegan avisos al celular. Todo lo demás es igual: marcar con
ubicación y foto, solicitudes, agenda, anuncios y la credencial con QR.

**Publicar una versión nueva para iPhone:** desde `apps/movil-v2`,
`flutter build web --release --base-href /movil/`; copiar `build/web/` a
`/srv/gemmatex/apps/movil-web/` en el VPS (rsync con `--delete`). No hace
falta deploy.sh: `/var/www/asistencia/movil` es un enlace a esa carpeta y el
deploy no la toca. En dev, la carpeta es `../../movil-web` (volumen de Caddy).
Cloudflare guarda los `.js` hasta 4 horas: tras publicar, la versión nueva
puede tardar ese tiempo en llegar a quien ya la tenía abierta.

## La llave de firma (desde 2026-10-24)

Android solo acepta actualizar una app si la versión nueva viene firmada con la
**misma llave** que la instalada. Hasta la 2.7.2+19 el APK salía con la llave de
depuración de la computadora de Sistemas (la que Android crea solo, sin respaldo);
desde la 2.7.2+20, antes de que nadie instalara, se firma con la llave propia de
Gemmatex.

- **Dónde está:** `~/dev-tools/keys/gemmatex-asistencia.jks` en la máquina de
  Sistemas, con copia y la contraseña en `~/Documents/APP-ASISTENCIA/apk/firma/`
  (`LLAVE-DE-FIRMA.txt`, solo lectura del dueño). Alias `gemmatex-asistencia`,
  RSA 2048, vale hasta 2054. Ni el `.jks` ni la contraseña van al repositorio ni
  al chat.
- **Cómo firma la compilación:** `apps/movil-v2/android/key.properties` (en el
  `.gitignore`) trae `storeFile`, `storePassword`, `keyAlias` y `keyPassword`;
  `android/app/build.gradle.kts` lo lee y firma la versión *release* con esa
  llave. Si el archivo no está, firma con la de depuración: sirve para probar,
  **no para publicar**.
- **Compilar para publicar:** desde `apps/movil-v2`, con `JAVA_HOME` en
  `~/dev-tools/jdk17`, `flutter build apk --release`. Antes de subir, comprobar
  la firma: `apksigner verify --print-certs app-release.apk` debe decir
  `CN=Gemmatex Asistencia`, nunca `Android Debug`.
- **Si se pierde la llave o la contraseña** no hay recuperación: habría que
  publicar con una llave nueva y todos tendrían que desinstalar e instalar de
  nuevo (pierden sesión y huella). Por eso el respaldo va en un gestor de
  contraseñas y en un lugar fuera de esta computadora.
- **Cambiar de computadora:** basta copiar el `.jks` y recrear `key.properties`.

## Por qué no la tienda (por ahora)

El usuario decidió el 2026-10-21 seguir con el APK. Las opciones con tienda
(Play Console de organización con pruebas internas y producción; App Store con
distribución no listada) quedan anotadas en el ADR-083 para cuando se quiera dar
el paso: son las que quitan los avisos de seguridad.

## Producción hoy (2026-10-23): nginx, no Caddy

En el VPS la web la sirve **nginx** desde `/var/www/asistencia` (deploy.sh la publica
con `rsync --delete`) y no hay sudo para tocar la configuración de nginx. Por eso:

- Los archivos viven en `/srv/gemmatex/apps/descargas/` (fuera del repo) y entran a la
  web por el enlace `/var/www/asistencia/descargas → /srv/gemmatex/apps/descargas`.
  `deploy.sh` excluye `descargas` del rsync y recrea el enlace si falta. Hizo falta
  `chmod o+x /srv/gemmatex/apps` para que nginx (www-data) pueda entrar.
- **Cloudflare cachea 4 horas** el APK, los videos y los pósters (y cacheó la página
  de la web cuando la carpeta todavía no existía). Por eso en producción los nombres
  llevan versión y app.json apunta a ellos: `gemmatex-asistencia-2.7.1.apk`,
  `instalar-la-app-v1.mp4/.jpg`, `antes-de-empezar-v2.mp4/.jpg`. **Al publicar un APK o
  un video nuevo, nombre nuevo + app.json**: nunca pisar un archivo con el mismo nombre.
  `app.json` no se cachea (JSON), así que el cambio se ve al instante.
- Publicar: `scp archivo gemmatex@2.25.217.127:/srv/gemmatex/apps/descargas/` y después
  `app.json` con `archivo`, `tamanoMb`, `version`, `fecha`, `novedades`, `video`,
  `poster`, `videoDatos`, `posterDatos`.
