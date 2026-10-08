# Marcar fuera de la oficina: foto y ubicación (propuesta)

> Estado: **propuesta, sin código**. Se escribe antes de programar para
> decidir lo delicado (ver ADR-035 y la nota "verlo con pinzas" del
> 2026-09-26). Cuando las decisiones del punto 6 estén tomadas, esto pasa a
> ser un ADR y una guía.

## 1. Qué se quiere

Que quien trabaja en la calle (asesores comerciales, servicio técnico)
marque su entrada y su salida desde el celular, sin biométrico, dejando:

- **una foto tomada en ese momento** (selfie con la cámara, no de la galería);
- **la ubicación** del celular (latitud, longitud y su precisión en metros);
- **la hora del servidor**, no la del celular.

Esa marca cuenta para la asistencia como cualquier otra (atrasos del
artículo 45, faltas, horas) y su jefe la revisa.

En los datos de prueba hay 12 asesores comerciales y 3 de servicio técnico:
del orden de 10 a 20 personas.

## 2. Lo que ya existe

| Pieza | Estado |
|---|---|
| `OrigenMarcacion.movil` | Reservado (ADR-035). Nada lo genera todavía. |
| Inicio, "Estado de mi equipo" | Ya agrupa las marcas `movil` como "Fuera de la oficina". |
| Mis marcas del día (autoservicio) | Muestra el origen de cada marca: aparecerá sola. |
| Motor de asistencia y descuentos | Usa todas las marcas de la persona, sin mirar el origen. |
| Fotos | Se guardan en la base (`empleado_foto`, `anuncio_foto`), subidas en base64 desde el navegador, que también las achica. Ese camino funciona en producción. |
| Foto de perfil | `empleado_foto`: el jefe puede comparar la selfie con ella. |
| Marcas al ERP | Cada 30 s como Employee Checkin; si una marca se borra, se borra del ERP. El Employee Checkin del ERP v16 tiene `latitude`, `longitude` y `geolocation`. |
| Permisos por catálogo | ADR-029: se agrega uno nuevo y se da por persona o por rol. |
| HTTPS | Cámara y ubicación solo funcionan con HTTPS. Producción entra por el túnel de Cloudflare (HTTPS) y 8081 tiene ngrok, así que se puede probar desde un celular. |

Lo que **no** existe: la app no se puede instalar en el celular (no hay
manifiesto ni service worker) y no hay nada que pida cámara o ubicación.

## 3. Cómo funcionaría

### La persona, en el celular

1. Abre la app (instalada en la pantalla de inicio) y toca **"Marcar"**. El
   botón aparece solo si tiene el permiso nuevo.
2. La app pide la ubicación y abre la cámara frontal. Si niega alguno de los
   dos permisos del navegador, no puede marcar y la pantalla le explica cómo
   activarlos.
3. Toma la foto, ve la hora, la precisión de la ubicación ("a unos 15 m") y
   confirma.
4. El servidor guarda la marca con **su** hora y le responde "Entrada marcada
   a las 08:52".

Sin señal no se marca (versión 1): avisa al jefe y RRHH la registra a mano,
como hoy.

### El servidor

1. Verifica que tenga el permiso y una ficha de empleado.
2. Guarda la marca de asistencia (`origen = movil`, sin equipo) y, aparte, el
   respaldo: foto, ubicación, precisión, celular, IP y alertas.
3. Calcula **alertas** sin bloquear:
   - precisión mala (más de 200 m, por ejemplo);
   - **salto imposible**: entre dos marcas, más distancia de la que se puede
     recorrer en ese tiempo;
   - celular distinto del registrado;
   - fuera de su horario.
4. La marca cuenta para la asistencia desde ese momento (si se decide así,
   ver punto 6).

### El jefe

- En la bandeja **"Marcas fuera de la oficina"** ve cada marca de su gente:
  la selfie junto a la foto de perfil, la hora, la precisión, el lugar (enlace
  al mapa) y las alertas.
- **Acepta** o **rechaza con motivo**. Rechazar anula la marca: el día se
  recalcula (puede quedar como falta) y la marca se borra del ERP con el
  mecanismo que ya existe.
- No se avisa por cada marca: un aviso al día con las que tiene por revisar.
- La ficha diaria de Reportes **no se toca**.

### El ERP

La marca va como cualquier otra (Employee Checkin), con `device_id`
"Fuera de la oficina" y, si se decide, la latitud y la longitud. **La foto no
va al ERP.**

## 4. Datos (borrador)

Una tabla nueva, `marca_movil`, al lado de la marca (1 a 1):

| Campo | Para qué |
|---|---|
| `marcacion_id` | La marca que cuenta para la asistencia |
| `latitud`, `longitud`, `precision_m` | Dónde, y qué tan seguro |
| `ubicacion_en` | Cuándo tomó el celular esa ubicación |
| `foto`, `foto_mime` | JPEG achicado en el navegador (unos 480 px, unos 40 KB) |
| `celular` | Identificador del celular registrado (no la marca del equipo) |
| `ip`, `navegador` | Auditoría |
| `alertas` | Lista: precisión, salto, celular nuevo, fuera de horario |
| `estado` | `por_revisar`, `aceptada`, `rechazada` |
| `revisado_por_id`, `revisado_en`, `motivo_rechazo` | La revisión |

Espacio: 20 personas × 2 marcas × 22 días × 40 KB ≈ 35 MB por mes. Con una
retención de 90 días, unos 100 MB en la base (y en los respaldos).

Permisos nuevos en el catálogo:
- `marcas.fuera`: marcar desde el celular. No viene de fábrica: se da a quien
  corresponda.
- La revisión la hace la cadena de mando (como los permisos) y RRHH.

## 5. Lo que una app web no puede asegurar

Hay que decirlo antes de programar:

- **Ubicación falsa.** Hay aplicaciones que le mienten al celular sobre dónde
  está, y el navegador no lo puede detectar. Una app nativa de Android sí
  puede detectarlo en parte. Mitigación en la web: la selfie, las alertas (salto
  imposible, precisión) y la revisión del jefe.
- **Foto de una foto.** Se toma en vivo con la cámara (no se puede elegir de
  la galería), pero alguien podría fotografiar una foto. Mitigación: el jefe
  la compara con la de perfil. **No** se propone reconocimiento facial
  automático: es un dato biométrico sensible y pesado de mantener.
- **Marcar por otro.** Con la contraseña de un compañero se podría marcar por
  él. Mitigación: la selfie y un celular registrado por persona (RRHH lo
  puede cambiar).

Por eso se propone empezar con la app web (más rápido, sin tiendas de
aplicaciones) y pasar a una app nativa solo si aparecen abusos.

## 6. Decisiones antes de programar

| # | Pregunta | Propuesta |
|---|---|---|
| 1 | ¿Quiénes pueden marcar afuera? | Solo quien tenga el permiso `marcas.fuera`, dado por persona. |
| 2 | ¿La marca cuenta al instante o recién cuando el jefe acepta? | **Al instante**, con revisión del jefe. Si rechaza, se anula. Lo que no se revise antes del cierre del mes va "para revisar" en Descuentos del mes. |
| 3 | ¿Lugar libre o zonas permitidas? | Lugar libre (visitan clientes en cualquier parte); las sucursales se reconocen por nombre. |
| 4 | ¿Sin señal? | No se marca; RRHH registra a mano. |
| 5 | ¿Cuánto se guarda la foto? | 90 días; después se borra la foto y queda el resto. Una marca rechazada o en reclamo la guarda hasta resolverse. |
| 6 | ¿La ubicación va al ERP? | Sí, latitud y longitud en el Employee Checkin. La foto no. |
| 7 | ¿Solo entrada y salida, o también visitas a clientes? | Solo entrada y salida en la versión 1. |
| 8 | ¿Un celular por persona? | Sí, se registra en la primera marca; RRHH lo cambia si pierde el celular. |
| 9 | ¿Mapa? | Enlace a OpenStreetMap al tocar la ubicación. Sin buscar la dirección en un servicio externo. |

## 7. Lo que hay que hacer fuera del código

- **RRHH y legal:**
  - una cláusula en el reglamento interno: quién marca afuera, qué se guarda,
    por cuánto tiempo, quién lo ve y qué pasa si se marca con engaño;
  - un consentimiento firmado por cada persona. La ubicación se toma **solo
    al marcar**: no hay seguimiento durante el día.
- **Celulares:** probar con los equipos reales de la gente (Android e iPhone,
  sus navegadores). En iPhone la cámara y la ubicación piden permiso de otra
  forma.
- **Comunicación:** una guía de una página para la persona (instalar, dar
  permisos, marcar) y otra para el jefe (revisar).
- **Ambiente de prueba:** actualizar 8081 (está en el código del 28/09) para
  probar desde un celular por ngrok.

## 8. Plan de trabajo (cuando se decida)

1. **Dominio:** las reglas de alertas (precisión, salto imposible, celular,
   horario), con pruebas.
2. **API:** migración (`marca_movil`, permiso nuevo), `POST /marcas/movil`
   (foto + ubicación), bandeja del jefe (aceptar/rechazar), foto con acceso
   restringido, borrado a los 90 días.
3. **Web:** pantalla "Marcar" con cámara y ubicación, botón en el Inicio
   para quien tenga el permiso, bandeja del jefe, manifiesto para instalarla.
4. **ERP:** latitud y longitud en la marca; `device_id` "Fuera de la oficina".
5. **Pruebas:** de punta a punta con cámara y ubicación simuladas (Chromium
   lo permite), y después en celulares reales por ngrok.
6. ADR, guía de la persona y del jefe, actualización de docs/10 (migración).
