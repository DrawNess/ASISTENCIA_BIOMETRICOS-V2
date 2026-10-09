# App del celular · Asistencia Gemmatex

App Flutter para el trabajador y el jefe (ADR-066). Usa la misma API que la
web (`docs/30_API_APP_MOVIL.md`); la administración queda en la web.

## Qué tiene

El diseño sigue la maqueta `maqueta-app-celular.html` (2026-10-09): la app
con forma de Instagram, letra Nunito Sans y los colores de la maqueta.

| Abajo | Qué hace |
|---|---|
| **Inicio** | Historias (Mi día, Cumpleaños, Eventos, Vacaciones, Mi equipo, Reglamento), "Llegaste 08:52 · 12 min tarde", lo que espera mi aprobación y el muro de anuncios como Instagram: fotos en carrusel, doble toque para el me gusta, reacciones, comentarios, compartir, "Asistiré" en los eventos. "+" para publicar (quien puede publicar en la web) y la campana |
| **Agenda** | Tareas pendientes (completar, agregar) y los próximos 30 días; responder a un evento |
| **Marcar** (botón azul) | Marcar fuera de la oficina con selfie y ubicación; para quien no marca afuera, abre la historia "Mi día" |
| **Solicitudes** | Mis permisos, vacaciones, anticipos y préstamos; nueva solicitud; detalle con recorrido, conversación y estado de cuenta; **Por aprobar** para jefes y RR.HH. |
| **Perfil** | Mis cifras (vacación, retraso y permisos del mes), cargo, a quién reporto y turno; destacados (Boletas, Vacaciones, Reglamento, Documentos, Mi gente); pestañas Asistencia (el mes en cuadros de colores), Permisos y Vacaciones; menú con mis datos, marcas de mi gente, celulares, contraseña y salir |

**Adaptado a la API (sin inventar):** el "Guardar" de los anuncios no está
porque la API no lo tiene; en el perfil, "Contrato" y "Certificados" son
"Documentos": los requisitos de mi legajo.

## El celular registrado

Al instalarse, la app crea un identificador y un secreto y los guarda en el
almacenamiento seguro (`flutter_secure_storage`): eso es "el celular" para la
API, no el IMEI. Cerrar sesión no los borra; reinstalar la app sí (es un
celular nuevo y hay que pedir el cambio a RR.HH.). Ver `lib/core/sesion.dart`.

## Estructura

```
lib/
  main.dart            ProviderScope sin reintentos y MaterialApp en español
  app/                 tema (colores y letra de la maqueta), rutas (go_router) y la barra de abajo
  core/                API (dio + Bearer), sesión, modelos, fechas, avisos de la campana, widgets
  features/<modulo>/   una carpeta por pantalla
test/                  pruebas de modelos, fechas y avisos
```

Estado con **riverpod 3** (`FutureProvider` por pantalla, `Notifier` para la
sesión, `AsyncNotifier` para el muro), como `OPERACIONES/PRODUCTOS_Y_QR/mobile`.

Librerías aprobadas por el usuario (2026-10-09), además de las de base:

| Librería | Para qué |
|---|---|
| `cached_network_image` | Las fotos quedan guardadas en el celular (y llevan el token) |
| `visibility_detector` | Un anuncio queda visto cuando de verdad aparece en pantalla |
| `flutter_image_compress` | Al publicar, la foto chica (1080 px) del muro |
| `share_plus` | Compartir un anuncio |
| `path_provider` + `open_filex` | Bajar el reglamento (PDF protegido) y abrirlo con el visor del celular |

## Correr y compilar

Flutter está en `~/development/flutter` (3.47); para Android hacen falta
`JAVA_HOME=~/dev-tools/jdk17` y el SDK en `~/dev-tools/android-sdk`.

```bash
export PATH="$HOME/development/flutter/bin:$PATH" JAVA_HOME="$HOME/dev-tools/jdk17"
cd apps/movil
flutter pub get
flutter analyze && flutter test

# En un celular conectado por USB (depuración activada), contra producción:
flutter run
# Contra un servidor de pruebas (en debug se permite http):
flutter run --dart-define=SERVIDOR=http://192.168.1.50:8081

# APK para instalar a mano
flutter build apk --release --dart-define=SERVIDOR=https://asistencia.gemmatex.store
# queda en build/app/outputs/flutter-apk/app-release.apk
```

El servidor también se cambia en la pantalla de entrada (abajo, "Servidor").
Por defecto es `https://asistencia.gemmatex.store`.

## Pendiente

- **Firma de release:** el APK de release hoy se firma con la llave de debug.
  Para Play Store hace falta una llave propia (no reutilizar la de otra app).
- **Ícono:** usa el de Flutter; falta uno cuadrado de Gemmatex.
- **Kotlin:** algunas librerías avisan que migrarán a "Built-in Kotlin"; hoy compila igual.
- **Notificaciones push:** la API no tiene; los avisos se consultan cada
  minuto con la app abierta.
- **iPhone:** el proyecto iOS está, pero se compila en una Mac.
