# Marcar fuera de la oficina: foto y ubicación

> Estado: **hecho** (ADR-066, 2026-10-09). Empezó como propuesta (fa16c47);
> el usuario decidió lo del punto 6. La API para la app está en
> `docs/30_API_APP_MOVIL.md` y la app en `apps/movil`.

## 1. Qué es

Quien trabaja en la calle (asesores comerciales, servicio técnico) marca su
entrada y su salida desde la app del celular, sin biométrico. Cada marca
lleva:

- **una foto tomada en ese momento** (con la cámara, no de la galería);
- **la ubicación** del celular (latitud, longitud y su precisión en metros);
- **un comentario** de la persona: dónde está o qué está haciendo (ADR-105);
- **la hora del servidor**, no la del celular.

La marca cuenta para la asistencia como cualquier otra (atrasos del
artículo 45, faltas, horas) y su jefe la revisa.

## 2. Para la persona (en la app)

1. RRHH le da el permiso **"Marcar fuera de la oficina"** (por persona; de
   fábrica no lo tiene nadie) desde la ficha de la persona ("Dar permiso") o
   desde **Marcas de afuera → Celulares → "Habilitar a otra persona"**. El
   admin también lo ve en Configuración → Permisos: es el mismo permiso.
2. Entra a la app con su correo y su contraseña de siempre. **El primer
   celular desde el que entra queda habilitado para marcar.**
3. En el Inicio toca **"Marcar"**: la app busca la ubicación, toma la selfie,
   escribe dónde está o qué está haciendo y manda la marca. Responde "Marca
   registrada" con la hora.
4. En **Asistencia** ve sus marcas de afuera con lo que dijo el jefe (por
   revisar, aceptada, rechazada y el motivo).

**Sin señal no se marca:** avisa al jefe y RRHH registra la marca a mano,
como hoy.

**Cambio de celular:** desde el celular nuevo, el Inicio dice "Marcas desde
otro celular" y ofrece **"Pedir marcar desde este celular"** con un motivo.
RRHH lo aprueba y el anterior queda dado de baja. Reinstalar la app cuenta
como celular nuevo (por eso no se usa el IMEI: las apps no lo pueden leer).

## 3. Para el jefe y RRHH

- **Quién revisa:** la cadena de mando de la persona (como los permisos) y
  quien tenga "Revisar las marcas de afuera de todos" (RRHH y admin de
  fábrica). Nadie revisa sus propias marcas.
- **Dónde:** en la web, menú **"Marcas de afuera"** (con el numerito de lo
  pendiente) y **la ficha de cada persona** (ver 3b); en la app, **Perfil →
  Marcas de afuera de mi gente**. Cada marca muestra la selfie junto a la foto de perfil,
  la hora, el comentario y las alertas, con el mapa de Google al lado y la precisión
  (ADR-108).
- **Aceptar** la deja firme. **Rechazar** pide un motivo, borra la marca (el
  día se recalcula y puede quedar como falta), la saca del ERP y le avisa a la
  persona.
- **Alertas** (no frenan la marca; si hay alguna, llega un aviso a la
  campana de quien revisa):

  | Alerta | Cuándo |
  |---|---|
  | Ubicación simulada | Android avisa que la ubicación viene de una app que la inventa |
  | Ubicación poco precisa | más de 200 m |
  | La ubicación no es del momento | más de 2 minutos entre la ubicación y la marca |
  | Salto imposible | desde la marca anterior, más de 150 km/h (descontando la precisión de las dos) |
  | Celular compartido | el mismo celular está habilitado para otra persona |

- **Celulares (RRHH):** en la web, **Marcas de afuera → Celulares**, persona
  por persona: si puede marcar afuera (Dar permiso / Quitar), desde qué
  celular marca, el último uso y los pedidos de cambio (Aprobar / Rechazar),
  que van primero. También se puede dar de baja el celular activo. Lo mismo
  se ve en la ficha de cada persona. En la app, Perfil → Celulares. Nadie se
  cambia su propio permiso.

## 3b. Dónde se ve en la web

**El color de la hora.** Toda hora marcada desde la app lleva el ícono del
celular y se pinta para distinguirla del biométrico:

- **azul Gemmatex** (fondo azul, letra blanca): falta revisarla y autorizarla;
- **celeste claro** (letra azul): ya se aceptó.

Así se ve en la ficha de asistencia de Reportes (también impresa, con la
leyenda arriba del detalle; tocar la hora abre la foto), en Mi asistencia, en
el Timesheet (el día con borde azul o celeste), en Últimas marcaciones, en las
marcas del día y en el Excel del reporte (con una nota en la celda). Las
rechazadas ya no están en la asistencia.

Una marca hecha desde la app dice **"Celular"** (no "Biométrico" ni
"Manual") en todos lados, y cualquiera de estos lugares abre la misma ventana,
con la foto al marcar junto a la de perfil, el celular, las alertas y lo que
dijo el jefe, y al lado el mapa de Google con la precisión (ADR-108). Quien revisa a esa persona
también puede aceptarla o rechazarla desde ahí.

| Dónde | Quién |
|---|---|
| **Dashboard → Últimas marcaciones**: equipo "Celular · fuera de la oficina" y "Ver foto" | Quien ve reportes |
| **Reportes → ficha de la persona → lápiz del día**: la marca con su miniatura y "Ver foto" (la ficha en sí no cambia) | Quien edita marcas |
| **Mi asistencia → el día → "Ver todas las marcas"**: "Desde el celular · aceptada" y "Ver foto y ubicación"; las rechazadas aparecen aparte, con el motivo | La persona |
| **La ficha de cada persona** (Reportes → Ver ficha, y Empleados → ficha): arriba, **"Marcas de hoy y celular"**: todas las marcas de hoy (biométrico, manual y celular, estas con la foto, las alertas y "Ver en el mapa", que abre la ventana con el mapa al lado), las del celular del periodo, y desde qué celular marca. Aceptar y Rechazar ahí mismo; RRHH además da o quita el permiso y aprueba celulares. No sale al imprimir; la ficha diaria no cambia | Su jefe (cadena de mando) y RRHH |
| **Inicio → Estado de mi equipo → "Fuera de la oficina"**: lleva a Marcas de afuera | Jefes y RRHH |
| **Inicio → Pendiente de mí**: "Marcas del celular por revisar" y "Piden cambiar de celular" | Jefes y RRHH |
| **Marcas de afuera** (menú, con el numerito de lo pendiente): la bandeja para revisar y la pestaña Celulares | Jefes y RRHH (Celulares, solo RRHH) |
| **Mi perfil → "Marcar desde el celular"**: si puede marcar afuera y desde qué celular | La persona |
| **Kardex**: el permiso dado o quitado, los cambios de celular y las marcas rechazadas | Quien ve el kardex |

La foto solo la ven la persona y quien la revisa: para cualquier otro, la
ventana lo dice y no la muestra.

## 4. Qué se guarda y quién lo ve

| Dato | Dónde | Quién lo ve | Cuánto dura |
|---|---|---|---|
| La marca (hora) | `marcacion`, origen `movil` | como cualquier marca | siempre |
| Selfie | `marca_movil.foto` | la persona y quien la revisa | **90 días** (las ya revisadas) |
| Ubicación y precisión | `marca_movil` | la persona y quien la revisa | siempre |
| Comentario | `marca_movil` | la persona y quien la revisa | siempre |
| Celular, IP y navegador | `marca_movil`, `celular` | auditoría | siempre |
| Al ERP | Employee Checkin: hora, `device_id` "SUC · fuera de la oficina", latitud y longitud | ERP | — |

La ubicación se toma **solo al marcar**: no hay seguimiento durante el día.
La foto y el comentario no van al ERP.

## 5. Lo que una app no puede asegurar

- **Ubicación falsa.** Android avisa cuando una app inventa la ubicación (eso
  es una alerta), pero no siempre. Mitigación: la selfie, las otras alertas y
  la revisión del jefe. Si aparecen abusos, el paso siguiente es Play
  Integrity en Android.
- **Foto de una foto.** La foto se toma con la cámara, pero alguien podría
  fotografiar una foto. Mitigación: el jefe la compara con la de perfil. No
  hay reconocimiento facial automático (dato biométrico sensible).
- **Marcar por otro.** Con la contraseña de un compañero se entra a la app,
  pero no se marca: el celular de ese compañero es otro. La selfie también lo
  delata.

## 6. Decisiones (2026-10-08)

| # | Pregunta | Decisión |
|---|---|---|
| 1 | ¿La marca cuenta al instante o cuando el jefe acepta? | **Al instante**, con revisión del jefe. |
| 2 | ¿Un celular por persona? ¿Cómo? | **Sí**, sin IMEI: identificador y secreto de la app; el cambio lo aprueba RRHH. |
| 3 | ¿Sin señal? | **No se marca**; RRHH registra a mano. |
| 4 | ¿Cuánto se guarda la foto? | **90 días.** |
| 5 | ¿Quiénes marcan afuera? | Quien tenga el permiso, dado por persona. |
| 6 | ¿La ubicación va al ERP? | Sí, latitud y longitud. La foto no. |
| 7 | ¿Visitas a clientes? | No: solo entrada y salida. |

## 7. Lo que falta fuera del código

- **RRHH y legal:** una cláusula en el reglamento interno (quién marca afuera,
  qué se guarda, por cuánto tiempo, quién lo ve, qué pasa si se marca con
  engaño) y un consentimiento firmado por cada persona.
- **Celulares reales:** probar con los equipos de la gente (Android e
  iPhone). La app se instala desde un APK (ver `apps/movil/README.md`); la
  publicación en Play Store o App Store es otro paso.
- **El horario:** una marca fuera del horario de la persona (por ejemplo, a
  medianoche) no entra en ningún día, igual que con el biométrico.

## 8. Cómo se probó

- API, de punta a punta contra una copia aislada de la base de 8083 (48
  pruebas): login de la app, celular registrado y cambio de celular, la
  marca con foto, el doble toque, las alertas, la revisión del jefe y de
  RRHH, el rechazo que borra la marca, la latitud y longitud para el ERP, y
  la web con su cookie.
- La app: `flutter analyze` sin observaciones, pruebas de los modelos, y un
  recorrido con capturas de cada pantalla en Chromium (la versión web) contra
  esa API, incluida una marca con foto y ubicación.
