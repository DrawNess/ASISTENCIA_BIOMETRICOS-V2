# Gemmatex Asistencia · app del celular (v2)

La app Flutter del personal de GEMMATEX TEXBOL S.R.L., construida siguiendo
`GEMMATEX_APP_FLUTTER.md` y el prototipo `prototipo_gemmatex_asistencia.html`
(carpeta `~/Documents/APP-ASISTENCIA`). Conectada directo a la API de
asistencia (`apps/api`, `/api/v1`), sin datos de mentira. Reemplaza a
`apps/movil` cuando esté completa.

## Qué hace

- **Inicio:** "Mi día" (llegada, retraso, marcas de hoy, turno y línea de
  tiempo), Pendiente de mí (jefes), Mi semana, celebraciones, tareas,
  vacaciones, Mi equipo hoy, próximo evento, recursos y el tablón.
- **Historias:** Mi día, celebraciones y anuncios por área.
- **Marcar:** la hoja con el reloj en vivo, la ubicación, la foto (la ve el
  jefe) y las marcas de hoy; huella opcional antes de marcar.
- **Registro:** Asistencia (mes, 4 recuadros, calendario de colores, mis
  fichajes) y Permisos (saldo, mis solicitudes con pasos, por aprobar).
- **Nueva solicitud:** permiso, vacaciones, anticipo, préstamo u horas
  extra (un día del mes en que marcaste de más, con las horas que propone
  la API), con el calendario de rango y las reglas que dice la API. Desde
  un día de Asistencia con horas de más, "Pedir el pago" abre lo mismo.
- **Agenda:** mes con puntos, filtros por calendario, lista por día, crear
  evento o tarea.
- **Anuncios:** muro estilo red social, historias por área, me gusta,
  comentarios, "Asistiré", publicar.
- **Perfil:** credencial con QR, Resumen, Asistencia y Documentos.
  **Mi cuenta** y **Configuración** (datos personales, recordatorios
  locales de entrada y salida, huella, tema y tamaño de letra).

## Correr

Hace falta Flutter 3.24 o superior (probado con 3.47) y la API corriendo.

```bash
cd apps/movil-v2
flutter pub get
flutter run                       # Android o iOS conectado
flutter run --dart-define=SERVIDOR=http://192.168.100.70:8095   # apunta a otra API
```

El servidor por defecto es `https://asistencia.gemmatex.store`. En la
pantalla de inicio de sesión, un **toque largo en el logo** permite cambiarlo
sin recompilar.

Se entra con el correo corporativo y la contraseña de la web. El celular
queda registrado al entrar (docs/30_API_APP_MOVIL.md, sección 0.2): el
primero de cada persona puede marcar; los demás solo entran.

### Vista previa en el navegador (para comparar con el prototipo)

```bash
flutter run -d web-server --web-hostname 127.0.0.1 --web-port 8097 --dart-define=SERVIDOR=http://127.0.0.1:8098
```

y abrir `http://127.0.0.1:8097/marco.html` (la app a 390 × 844) y
`http://127.0.0.1:8097/prototipo_marco.html` (el prototipo). La API tiene
que permitir ese origen (`WEB_ORIGIN=http://127.0.0.1:8097`). En el
navegador no hay huella, recordatorios ni cámara.

### Revisar

```bash
flutter analyze
```

## Estructura

```
lib/
  main.dart                 arranque, locale es_BO, tamaño de letra, candado con huella
  app/router.dart           go_router: 4 ramas (Inicio, Anuncios, Agenda, Registro) + perfil, config, buscar, nueva
  app/theme.dart            AppColors, AppText, curvas spring/ease, ThemeData
  core/data/                api (dio), sesion (token + celular), modelos, repos (providers)
  core/utils/fechas.dart    fechas, horas y montos en español de Bolivia
  core/widgets/             chips, tarjetas, hoja inferior, toast, avatar, calendario de rango
  core/preferencias.dart    recordatorios, huella, tema, letra; historias vistas
  core/notificaciones_locales.dart
  features/shell/           cabecera con el logo, barra "Agua" (CustomPainter) y cascarón
  features/<pantalla>/      inicio, historias, marcar, registro, solicitudes, agenda, anuncios, perfil, cuenta, notificaciones, buscar, login
```

## Lo que el prototipo tiene y la API todavía no

Se dejó afuera, a propósito, lo que necesita trabajo en el backend:
cola de marcas sin internet, justificar un retraso, exportar el mes a PDF,
saludos de cumpleaños, boletas y contrato en Documentos, "Para alguien de
mi equipo" en Nueva solicitud, guardados y filtro "Comunicados" propio en
Anuncios, sesiones activas. Están anotados en el ADR de la app.

## Paquetes

Solo los de la sección 2 del brief que esta versión usa: flutter_riverpod,
go_router, dio, flutter_secure_storage, shared_preferences, intl,
geolocator, image_picker, local_auth, flutter_local_notifications (+
timezone, que es su dependencia para programar la hora), qr_flutter,
cached_network_image, device_info_plus, package_info_plus, uuid y
url_launcher (abre los PDF de Documentos). Nunito Sans va empaquetada en
`assets/fonts` (licencia OFL).
