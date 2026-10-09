# App del celular · Asistencia Gemmatex

App Flutter para el trabajador y el jefe (ADR-066). Usa la misma API que la
web (`docs/30_API_APP_MOVIL.md`); la administración queda en la web.

## Qué tiene

| Pestaña | Qué hace |
|---|---|
| **Inicio** | Marcar fuera de la oficina (con el permiso), mi día, vacaciones, solicitudes en trámite, lo que espera de mí (si apruebo), agenda y anuncios sin leer |
| **Asistencia** | Mes por mes: resumen, día por día con las marcas y de dónde salió cada una, y mis marcas desde el celular con lo que dijo el jefe |
| **Solicitudes** | Mis permisos, vacaciones, anticipos y préstamos; nueva solicitud; detalle con recorrido, conversación y estado de cuenta; **Por aprobar** para jefes y RR.HH. |
| **Agenda** | Tareas pendientes (completar, agregar) y los próximos 30 días; responder a un evento |
| **Más** | Avisos, anuncios (reaccionar y comentar), mi perfil (foto, contacto, sueldo y boletas), mis vacaciones, marcas de afuera de mi gente, celulares (RR.HH.), cambiar la contraseña, salir |

**Marcar** (`lib/features/marcar`) toma la ubicación (geolocator) y una selfie
(image_picker, cámara frontal) y las manda a `POST /marcas-fuera`. La hora
la pone el servidor.

## El celular registrado

Al instalarse, la app crea un identificador y un secreto y los guarda en el
almacenamiento seguro (`flutter_secure_storage`): eso es "el celular" para la
API, no el IMEI. Cerrar sesión no los borra; reinstalar la app sí (es un
celular nuevo y hay que pedir el cambio a RR.HH.). Ver `lib/core/sesion.dart`.

## Estructura

```
lib/
  main.dart            ProviderScope sin reintentos y MaterialApp en español
  app/                 tema (colores de la web), rutas (go_router) y la barra de abajo
  core/                API (dio + Bearer), sesión, modelos, fechas, avisos de la campana, widgets
  features/<modulo>/   una carpeta por pantalla
test/                  pruebas de modelos, fechas y avisos
```

Estado con **riverpod 3** (`FutureProvider` por pantalla, `Notifier` para la
sesión), como `OPERACIONES/PRODUCTOS_Y_QR/mobile`.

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
- **Notificaciones push:** la API no tiene; los avisos se consultan cada
  minuto con la app abierta.
- **iPhone:** el proyecto iOS está, pero se compila en una Mac.
