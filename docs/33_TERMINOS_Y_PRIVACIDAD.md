# Términos de uso y aviso de privacidad (ADR-084)

Antes de usar Gemmatex Asistencia, cada persona lee y acepta los términos de
uso y el aviso de privacidad. Una sola vez: en la web o en la app, lo que abra
primero. Esta guía dice dónde vive el texto, cómo se cambia, qué queda
guardado y cómo se ve.

## Lo que ve la persona

- **En la web**, al entrar con los términos pendientes, el diálogo "Antes de
  empezar" (no se cierra hasta aceptar), en tres pasos:
  1. *Qué hace la app*: seis puntos (ubicación solo al marcar, la foto al
     marcar afuera, la huella no sale del celular, notificaciones, lo que no
     tocamos, quién ve tus datos) y el video, si existe.
  2. *Los términos*: el texto completo en un recuadro con desplazamiento.
     "Acepto y continuar" se enciende al llegar al final y marcar la casilla.
  3. *Tu foto* (solo cuentas con empleado): un ejemplo de foto correcta y uno
     de incorrecta; "Subir mi foto" abre el mismo encuadre de Mi perfil;
     "Después, desde Mi perfil" cierra.
- **En la app**, la pantalla "Términos y condiciones" antes del Inicio, con la
  misma regla del final y la casilla. Nada más: la explicación va en el video
  y en el texto. Para releerlos: Configuración → Acerca de → Términos y
  privacidad.
- **En el perfil**, la tarjeta "Términos y privacidad" en la columna
  izquierda: *Aceptados* con fecha, hora, desde dónde (web o app) y la versión;
  o *Todavía no los acepta*. "Leer los términos" abre el texto; "Ver el video",
  si existe. RR.HH. y los administradores (`fichas.gestionar`) la ven en la
  página de cada persona; cada uno ve la suya en Mi perfil.

## Dónde vive el texto y cómo se cambia

- `apps/api/src/terminos/terminos.texto.ts`: el texto por secciones (título,
  párrafos, puntos o una tabla) y la **versión**, que es la fecha del texto
  (`2026-10-22`).
- Para cambiarlo: editar ese archivo, poner la fecha nueva en `version`,
  desplegar. A todas las personas les vuelve a aparecer el diálogo (web) o la
  pantalla (app) para aceptar la versión nueva; las aceptaciones anteriores
  quedan guardadas. Si se corrige una tilde sin subir la versión, nadie lo
  vuelve a aceptar: para eso es la versión.
- El borrador para revisión (con las marcas [REVISAR] para RR.HH.) y los
  bocetos están en `~/Documents/APP-ASISTENCIA/terminos/`. Cuando RR.HH. y los
  administradores devuelvan el texto revisado, se pasa a `terminos.texto.ts`
  con la fecha de ese día como versión.

## Qué queda guardado

Tabla `terminos_aceptacion`: una fila por persona y versión, con `aceptado`
(fecha y hora), `cliente` (`web` o `movil`) e `ip`. Repetir la aceptación no
cambia la fecha original. Cada aceptación queda además en `auditoria` como
`terminos.aceptar`. `/auth/me` y el login traen `terminosPendientes`.

## La API

```
GET  /terminos                      el texto vigente + la aceptación de quien pregunta + pendiente
POST /terminos/aceptar              { "version": "2026-10-22" }  → la aceptación; 403 si la versión ya no es la vigente
GET  /terminos/persona/:empleadoId  lo que ve RR.HH. (fichas.gestionar) o la propia persona
```

## El video "Antes de empezar"

Es el tercer video (aparte del comercial y del tutorial de instalación): qué
hace la app con tus datos y qué no, quién ve qué, cómo pedir permisos y la foto
de perfil. Guion en `~/Documents/APP-ASISTENCIA/terminos/guion-video.md`;
persona de ejemplo Janneth Canaviri (ficticia). Cuando exista, va en la carpeta
`descargas/` (fuera del repo, docs/32) y `app.json` lo nombra:

```json
{ "videoDatos": "antes-de-empezar.mp4", "posterDatos": "antes-de-empezar.jpg" }
```

Mientras esas claves no estén, el paso 1 del diálogo va sin video y la tarjeta
del perfil no muestra "Ver el video".

## Probar en dev

```bash
# con la cookie de una sesión (ver docs/30 para la app)
curl -s -b 'asistencia_sesion=...' http://127.0.0.1:8081/api/v1/terminos | head -c 300
curl -s -b 'asistencia_sesion=...' -H 'Content-Type: application/json' \
  -d '{"version":"2026-10-22"}' http://127.0.0.1:8081/api/v1/terminos/aceptar
```

Para volver a ver el diálogo con una cuenta de prueba: borrar su fila en
`terminos_aceptacion` (solo en dev).
