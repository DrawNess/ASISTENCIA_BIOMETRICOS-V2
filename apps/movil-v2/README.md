# Gemmatex Asistencia · app del celular (v2)

La app Flutter del personal de GEMMATEX TEXBOL S.R.L., construida siguiendo
`GEMMATEX_APP_FLUTTER.md` y el prototipo `prototipo_gemmatex_asistencia.html`
(carpeta `~/Documents/APP-ASISTENCIA`). Conectada directo a la API de
asistencia (`apps/api`, `/api/v1`), sin datos de mentira. Reemplaza a
`apps/movil` cuando esté completa.

## Qué hace

- **Al abrir:** la sesión queda guardada en el celular; se entra con la
  huella o el rostro (o el PIN del celular) y después viene el saludo del
  día con la hora, "Llegaste a las…" y lo que espera aprobación. Si falla
  la huella, "Usar contraseña". Solo un 401 del servidor pide la contraseña
  de nuevo.
- **Inicio:** "Mi día" centrado (la hora de llegada cuenta hacia arriba, el
  retraso en una frase, marcas de hoy, jornada en vivo con anillo y línea
  de tiempo), Pendiente de mí y la tarjeta de equipo (jefes y RR.HH.), Mi
  semana, Mis vacaciones con el calendario del mes (el saldo solo con el
  permiso `vacaciones.saldo`, ADR-076), celebraciones, tareas, próximo
  evento, recursos y el tablón. Cada sección entra suave.
- **Historias:** Mi día, celebraciones y anuncios por área.
- **Marcar:** la hoja con el reloj en vivo, la ubicación, la foto (la ve el
  jefe) y las marcas de hoy; huella opcional antes de marcar.
- **Registro:** Asistencia (el mes en curso con 4 recuadros, calendario de
  colores y mis marcas; los meses anteriores solo con `asistencia.historial`,
  ADR-076) y Permisos (saldo, mis solicitudes con pasos, por aprobar).
- **Nueva solicitud:** permiso, vacaciones, anticipo, préstamo u horas
  extra (un día del mes en que marcaste de más, con las horas que propone
  la API), con el calendario de rango y las reglas que dice la API. Desde
  un día de Asistencia con horas de más, "Pedir el pago" abre lo mismo.
- **Agenda:** mes con puntos, filtros por calendario, lista por día, crear
  evento o tarea.
- **Anuncios ("Hilos + Actual", ADR-075):** historias por área, el cuadro
  para publicar, filtros Para ti · Comunicados · Eventos · Guardados, "N
  anuncios nuevos", el de lectura obligatoria arriba, y cada publicación con
  "Nuevo", "Ver más", foto 4:3 o video de YouTube (abre YouTube), evento con
  cuánto falta y "N van", encuesta, reacciones (mantener el corazón para más),
  comentarios en hoja, guardar y la última respuesta colgando. Doble toque en
  la foto = me gusta. Publicar empieza por "¿Qué quieres publicar?" (texto,
  texto con fondo, fotos, video, evento, encuesta; ADR-078) y admite lectura
  obligatoria; el texto con fondo lleva los fondos de la marca, colores
  propios y vista previa.
- **Equipo / Mi equipo (brief 7.13):** RR.HH. lo abre desde el botón central
  "Equipo" (toda la empresa); un jefe, desde la pestaña "Mi equipo" de
  Registro (su gente). En vivo, Por día y Semana, la hoja de cada persona y
  "Recordarle marcar".
- **Reglas de anticipos y préstamos (ADR-074):** la sección de Configuración
  aparece solo con el permiso `finanzas.reglas`; "Bloqueado" y el motivo en
  Nueva solicitud.
- **Perfil:** credencial con brillo (se inclina con el dedo) y la hoja
  "Código de acceso" con un QR que se renueva cada 10 s; Resumen,
  Asistencia y Documentos. **Mi cuenta** y **Configuración** (datos
  personales, recordatorios locales de entrada y salida, huella, tema y
  tamaño de letra).
- **Medición de uso (ADR-072):** la app manda a `POST /uso` qué pantallas
  abre cada persona, qué hace y qué errores ve; el admin lo mira en la web
  (Configuración → Uso). Nunca lo que la persona escribe ni su ubicación.
- **Avisos en el celular (ADR-077):** cada aviso de la campanita llega
  también por Firebase con la app cerrada; al tocarlo se abre la pantalla
  que corresponde. Hace falta `android/app/google-services.json` (no está en
  el repo: copia en `~/Documents/APP-ASISTENCIA/firebase/`); sin él la app
  compila y funciona, solo sin push.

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
  main.dart                 arranque, locale es_BO, tamaño de letra, la puerta de entrada
  app/router.dart           go_router: 4 ramas (Inicio, Anuncios, Agenda, Registro) + perfil, config, buscar, nueva
  app/theme.dart            AppColors, AppText, curvas spring/ease, ThemeData
  core/data/                api (dio), sesion (token + usuario guardados + celular), modelos, repos (providers)
  core/uso.dart             medición de uso: cola de eventos y envío por lotes
  core/utils/fechas.dart    fechas, horas y montos en español de Bolivia
  core/widgets/             chips, tarjetas, hoja inferior, toast, avatar, calendario de rango
  core/widgets/animaciones.dart  números que suben, entrada suave, anillo de progreso
  core/preferencias.dart    recordatorios, huella, tema, letra; historias vistas
  core/notificaciones_locales.dart
  features/bienvenida/      desbloqueo con huella y el saludo con olas (7.0a y 7.0)
  features/shell/           cabecera con el logo, barra "Agua" (CustomPainter), cascarón y las pestañas que se pasan deslizando
  features/<pantalla>/      inicio, historias, marcar, registro, solicitudes, agenda, anuncios, perfil, cuenta, notificaciones, buscar, login
```

## Lo que el prototipo tiene y la API todavía no

Se dejó afuera, a propósito, lo que necesita trabajo en el backend:
cola de marcas sin internet, justificar un retraso, exportar el mes a PDF,
saludos de cumpleaños, boletas y contrato en Documentos, "Para alguien de
mi equipo" en Nueva solicitud, sesiones activas, descargar el Excel del día
del equipo (está en la web), "Ver marcas" y "Editar horario" de otra persona
(web). Están anotados en los ADR de la app (069 y 073).

## Paquetes

Solo los de la sección 2 del brief que esta versión usa: flutter_riverpod,
go_router, dio, flutter_secure_storage, shared_preferences, intl,
geolocator, image_picker, local_auth, flutter_local_notifications (+
timezone, que es su dependencia para programar la hora), qr_flutter,
cached_network_image, device_info_plus, package_info_plus, uuid,
url_launcher (abre los PDF de Documentos) y firebase_core + firebase_messaging
(push, ADR-077). Nunito Sans va empaquetada en
`assets/fonts` (licencia OFL).
