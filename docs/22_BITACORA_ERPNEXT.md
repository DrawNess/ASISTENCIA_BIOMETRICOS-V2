# Bitácora de la integración con ERPNext

Qué se cambió en cada fase, **en nuestra app** y **en el ERP**, cómo se probó
y cómo deshacerlo. Se completa al cerrar cada fase.

- **El plan y las decisiones** están en
  [`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md), y el porqué de
  cada cosa, en los ADR-046 a 053 de
  [`01_VISION_Y_DECISIONES.md`](01_VISION_Y_DECISIONES.md).
- **Qué hay que repetir en producción, y por qué:**
  [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).

## Resumen

| Fase | Fecha | Commits (`feat/erpnext`) | En nuestra app | En el ERP (`gemmatex-dev`) |
|---|---|---|---|---|
| 0 · Preparar | 2026-09-29 | `ca1bd54`, `7c20921` | Documentos, segundo entorno de dev (8083) | **Se creó** el usuario de integración con su clave |
| 1 · Personas | 2026-09-29 | `d185a4d` | Emparejar personas, datos desde el ERP, candados en la ficha | **Nada.** Solo lectura |
| 1b · Contacto y automático | 2026-09-30 | `eecc7ed` (arreglo) y `73860e5` | Cola de envíos, contacto hacia el ERP, actualización automática | **Nada cambió.** La app ya puede escribir el contacto, pero el ERP rechazó los dos intentos (falta el género) |
| 2 · Marcas | 2026-09-30 | `d04e4c4` | Envío de marcas: historial y nuevas, borradas y movidas | **Se crearon 26 062 marcas** (Employee Checkin), todo el historial |
| 3 · Días | 2026-09-30 | `6fcbb80` | El día calculado al ERP, con anular y reemplazar | **Se crearon 9427 asistencias confirmadas** (Attendance), más 5 anuladas por las pruebas |
| 4a · Permisos | 2026-09-30 | `60527eb` | Los permisos aprobados al ERP, y la preparación del ERP | **Se crearon** 5 tipos de licencia, 6 listas de feriados, 6 asignaciones y 22 licencias (con 57 días "On Leave" o "Half Day") |
| 1c · Cargo | 2026-09-30 | `80f4853` | El cargo del ERP a la ficha y al organigrama, con candado | **Nada.** Solo lectura |
| 1d · Sueldo y aportes | 2026-09-30 | `5889e0a` | Sueldo, aportes y otros datos del ERP en la ficha, ordenados | **Nada.** Solo lectura |

**Lo que existe hoy en el ERP por esta integración:**
- el usuario `integracion.asistencia@gemmatex.test` y su clave (fase 0);
- **26 062 marcas** (Employee Checkin), todas creadas por ese usuario (fase
  2);
- **9427 asistencias confirmadas** (Attendance), del 2025-05-28 al
  2026-09-22, y 5 anuladas por las pruebas (fase 3);
- **5 tipos de licencia** en español, **6 listas de feriados** (2025 a 2027,
  de lunes a sábado y de lunes a viernes), **6 asignaciones** de esas listas
  y **22 licencias aprobadas**, con los 57 días que el ERP marcó con ellas
  (fase 4).

No se creó ni cambió ningún empleado ni la configuración de RRHH.

### Cómo ver en el ERP lo que hizo la app

- Todo lo que la app hace en el ERP lo hace con el usuario
  `integracion.asistencia@gemmatex.test`: ni un administrador ni otra cuenta.
- Frappe guarda cada cambio de un documento en su historial ("Version"), con
  el usuario que lo hizo. En la ficha del empleado se ve abajo, en la
  actividad.
- Para ver todo junto: la lista **Version** filtrada por
  *Propietario = integracion.asistencia@gemmatex.test*.
- **Verificado el 2026-09-30, antes de la fase 2:** 0 versiones de ese
  usuario, y 0 empleados, marcas, asistencias, licencias, tipos de licencia o
  listas de feriados modificados por él.
- **Verificado después de la fase 2:**
  - 26 062 marcas, todas suyas y todas sin calcular;
  - 24 marcas borradas por él (las de las pruebas, en "Deleted Document");
  - 0 empleados modificados, 0 asistencias y 0 licencias.

---

## Fase 0 · Preparar (2026-09-29)

Objetivo: tener dónde trabajar sin tocar la versión independiente, y una
cuenta del ERP para la app.

### En el ERP (`gemmatex-dev`)

- **Se creó el usuario `integracion.asistencia@gemmatex.test`:**
  - "Integración Asistencia", usuario de sistema, sin correo de bienvenida.
  - **Roles: HR User y HR Manager**, más los que Frappe da a todo usuario
    de sistema (All, Guest y Desk User). No es System Manager, así que la app
    propia (`gemmatex_inventory`) no lo deja cambiar la sucursal, la venta,
    la cobranza ni el usuario de un empleado.
  - Se le generó la **clave de API** (api key y secret). Está solo en
    `.env.erp`, en la PC (ver abajo).
- **Cómo se hizo:** con `bench --site gemmatex-dev execute` y un script
  temporal. Se copió al contenedor `erpnext-backend-1` y se borró después.
- **Lecturas para el análisis** (§9 del doc 19): cantidades, campos de
  Employee, reglas de Leave Application, vacaciones y usuarios. Fueron scripts
  de solo lectura, borrados después.
- **No se creó:** tipos de licencia en español, listas de feriados ni turnos.
  Se planearon para la fase 0, pero hacen falta recién en las fases 3 y 4
  (asistencia y permisos). Quedan pendientes.

### En nuestra app

- **Tag local `antes-de-erpnext`** sobre `master` (`ecbdace`): la versión
  independiente tal como quedó el 2026-09-29.
- **Rama `feat/erpnext`**, en el worktree `ASISTENCIA_BIOMETRICOS-V2-wt`.
- **`ca1bd54`: documentos.** Doc 19 (decisiones §0 y análisis §9), ADR-046 y
  el roadmap.
- **`7c20921`: `docker/compose.erp.yml`, el segundo entorno de dev.**
  - Proyecto `asistencia-erp`, con la web en **`localhost:8083`** y la API en
    `127.0.0.1:8085`, solo para depurar.
  - **Base propia sin puerto afuera.** Arrancó como copia de la de dev
    (`pg_dump` de `asistencia-v2-db-1`).
  - Receptor apagado, porque el 8000 lo usa el entorno de siempre.
  - **La API se suma a la red `erpnext_frappe_network`** del ERPNext local,
    para llegar a `http://frontend-gemmatex-dev:8080`. Es una red que ya
    existía: no se cambió ningún contenedor del ERP.
- **`.env.erp`** (en la raíz del worktree; **no se sube**, git lo ignora;
  permisos 600): `WEB_PORT`, `ERP_URL`, `ERP_COMPANIA` ("GEMMATEX (Demo)"),
  `ERP_API_KEY` y `ERP_API_SECRET`.

### Cómo deshacer

- **En el ERP:** deshabilitar o borrar el usuario de integración. Para cortar
  el acceso alcanza con regenerar su clave (User → API Access).
- **En la PC:**
  - borrar `.env.erp`;
  - `docker compose -p asistencia-erp -f docker/compose.yml -f docker/compose.erp.yml down -v`
    borra el entorno 8083 con su base;
  - `git tag -d antes-de-erpnext` y borrar la rama, si se abandona todo.

---

## Fase 1 · Conexión, emparejar personas y datos desde el ERP (2026-09-29, ADR-047)

Objetivo: saber qué ficha de la app es qué empleado del ERP, y traer a la
ficha los datos que manda el ERP.

### En el ERP

**Nada.** En esta fase la app solo lee, con la clave de la fase 0:

| Qué lee | Para qué |
|---|---|
| `GET /api/method/frappe.auth.get_logged_user` | "Probar conexión": con qué usuario entra |
| `GET /api/resource/Company` | La lista de compañías, para elegir |
| `GET /api/resource/Employee` (de la compañía elegida) | Nombre, estado, cargo, fechas, contacto, banco, `custom_gx_basic_salary` y `custom_gx_area` |

### En nuestra app

- **Base de datos:**
  - tabla nueva **`erp_vinculo`** (migración `20260929220000_erp_vinculo`):
    ficha → `HR-EMP-…` o "no va al ERP", quién y cuándo lo confirmó, cuándo
    se trajeron sus datos y qué campos vinieron del ERP (`campos_erp`);
  - ajuste **`integracion.erpnext`** en la tabla `ajuste`: si está prendida y
    la compañía.
- **Permiso nuevo** `integraciones.gestionar` (grupo Sistema, solo admin de
  fábrica).
- **Variables del servidor:** `ERP_URL`, `ERP_API_KEY`, `ERP_API_SECRET` y
  `ERP_COMPANIA`, en `apps/api/src/config.ts`. Documentadas en `.env.example`
  y pasadas por `compose.erp.yml`. **Sin ellas, la app no llama al ERP.**
- **API** (`apps/api/src/integraciones/`):
  - `erpnext.cliente.ts`: el cliente REST, con 15 s de espera como máximo;
  - `integraciones.service.ts` y `integraciones.controller.ts`: rutas
    `/api/v1/integraciones/erpnext` para la conexión, las personas y los
    datos.
- **Dominio** (`libs/domain/src/integraciones/erp-personas.ts`, 14 pruebas):
  sugerencias por nombre (`sugerirVinculos`), separar el nombre legal en
  nombres y apellidos, y traducir género, estado civil y contrato.
- **Fichas** (`fichas.service.ts`):
  - la ficha devuelve si vino del ERP y qué campos están bloqueados;
  - al guardar se ignoran los campos bloqueados, aunque alguien los mande.
- **Pantallas:**
  - **Configuración → Integraciones** (pestaña nueva, solo con el permiso):
    Conexión, "1 · Emparejar personas" y "2 · Datos desde el ERP";
  - **Mi perfil y la ficha:** candado en los campos que vinieron del ERP y un
    aviso arriba.
- **Auditoría:** `integracion.configurar`, `erp.vincular`, `erp.ignorar`,
  `erp.desvincular`, `erp.vincular_sugeridas` y `erp.traer_datos`. Esta
  última guarda el valor anterior de cada campo.

### Qué quedó en la base de prueba (8083)

- 46 fichas vinculadas por sugerencia; "Gerente General" marcada "no va al
  ERP".
- 304 datos traídos a 55 fichas. Por ejemplo, el saldo de vacaciones de una
  trabajadora bajó de 15 a 0 días ganados, porque el ERP dice que entró el
  2026-06-08.
- Un cargo aplicado persona por persona.
- La prueba dejó un teléfono inventado en la ficha de una trabajadora. **Se
  borró el 2026-09-30**, antes de la fase 1b, para que no fuera al ERP.

### Cómo deshacer

- **Apagar la integración** (Configuración → Integraciones): se van los
  candados y la app no llama al ERP.
- Los datos traídos quedan en las fichas, porque son datos de la ficha. El
  valor anterior de cada uno está en la auditoría (`erp.traer_datos`).
- Un vínculo se quita con "Quitar" en la misma pantalla.

---

## Fase 1b · El contacto hacia el ERP y la actualización automática (2026-09-30, ADR-048)

Objetivo: que el contacto editado en la app quede también en el ERP, y que
los datos del ERP lleguen solos, sin apretar el botón.

### En el ERP

- **Qué puede escribir la app desde esta fase** (solo con la integración
  prendida y solo en empleados vinculados):
  - `PUT /api/resource/Employee/<HR-EMP-…>` con, como mucho, **7 campos**:
    `cell_number`, `personal_email`, `current_address`, `marital_status`,
    `person_to_be_contacted`, `relation` y `emergency_phone_number`;
  - **solo los que difieren** de lo que tiene el ERP. Antes de escribir los
    lee, y no cuenta mayúsculas, tildes, espacios ni el +591;
  - nunca borra un dato del ERP;
  - la lista de campos está cerrada en el cliente (`actualizarContacto`):
    **nunca** manda `custom_gx_*`, `user_id`, el género, las fechas ni otro
    campo.
- **Qué se escribió en `gemmatex-dev` durante esta fase: nada.**
  - Hubo **dos intentos**, los dos sobre `HR-EMP-00006` y solo el teléfono.
    Uno salió de la prueba de pantalla y el otro de la comprobación final
    contra el ERP real.
  - **El ERP rechazó los dos:** *falta el valor para Empleado: Género*.
  - Se verificó que el empleado sigue igual: el teléfono no cambió y su
    fecha de modificación sigue en 2026-09-22 07:02.
- **Hallazgo:** el ERP exige género, fecha de nacimiento y fecha de ingreso
  para guardar un empleado.
  - A los **56** empleados de `gemmatex-dev` les falta el **género**.
  - A 8 les falta además la fecha de nacimiento o la de ingreso (1 activo
    sin fecha de ingreso).
  - Mientras falten, el ERP rechaza cualquier cambio de la app en esas
    personas.
  - La app lo avisa en la vista previa ("el ERP no va a aceptar el
    contacto…"), y en "Envíos al ERP" (hoy "Envíos del contacto") muestra el
    motivo. Se completa en el ERP, que es el dueño de esos datos.

### Cómo se probó sin escribir en el ERP

- Como el ERP real rechaza todo cambio (por el género), el camino completo se
  probó con un **intermediario de prueba**: `docker/erp-proxy-prueba.mjs`.
- **Cómo funciona:** las lecturas van al ERP real; las escrituras se guardan
  en memoria y se superponen a las lecturas, como si el ERP las hubiera
  aceptado.
- **Cómo se usó:**
  - corrió como contenedor temporal `erp-proxy-prueba`, con la imagen de la
    API, en las redes del 8083 y del ERP;
  - la API del 8083 apuntó a él con `ERP_URL=http://erp-proxy-prueba:8099`;
  - al terminar, se borró el contenedor y la API volvió al ERP real.
- **Resultado: 33/33 con Playwright**:
  - Mi perfil → una sola escritura, solo el teléfono;
  - apagada no se anota nada;
  - la vista previa muestra "Va al ERP" y el aviso del género;
  - "Aplicar" lo manda;
  - un envío rechazado queda en error con el motivo y se reintenta;
  - la actualización automática corre al arrancar y queda en la auditoría
    como del sistema;
  - el trabajador recibe 403;
  - **el ERP real no se tocó.**
- **Después, contra el ERP real:** el cambio quedó en error con el motivo del
  género, y el ERP siguió igual.

### En nuestra app

- **Base de datos:**
  - tabla nueva **`erp_envio`** (migración `20260930120000_erp_envio`): la
    cola de lo que va al ERP, una fila por cosa a mandar
    (`contacto:HR-EMP-00006`), con versión, estado (pendiente, enviado o
    error), intentos, último error, próximo intento y qué campos cambiaron
    de verdad;
  - el ajuste `integracion.erpnext` suma `automatico`;
  - ajuste nuevo `integracion.erpnext.ultima`: cómo salió la última
    actualización automática.
- **API** (`apps/api/src/integraciones/`):
  - **`erp.module.ts`** (nuevo): el cliente y la cola, aparte, para que las
    fichas puedan anotar envíos sin depender de la pantalla de
    integraciones;
  - **`erp-cola.service.ts`** (nuevo): la cola y su trabajador.
    - Revisa cada 30 s, y enseguida después de anotar algo.
    - Si el ERP no responde, reintenta a los 1, 5, 15, 60, 180, 360 y 720
      minutos. Si el ERP rechaza el dato, queda en error al primer intento.
    - Sin ERP en el servidor, el trabajador ni arranca.
  - **`ajuste-erp.ts`** (nuevo): leer el ajuste y saber si la integración
    corre. Lo usan la cola, las fichas y la pantalla;
  - **`erpnext.cliente.ts`:**
    - `contactoDe` y `actualizarContacto`, este último con la lista cerrada
      de 7 campos;
    - errores con el motivo que da el ERP, marcados como definitivos (4xx) o
      para reintentar (red, 5xx, clave);
  - **`integraciones.service.ts`:**
    - la vista previa suma "va al ERP" y lo que le falta al empleado en el
      ERP;
    - "Aplicar" anota el contacto distinto; las actualizaciones se hacen de a
      una;
    - la actualización automática corre al arrancar (+60 s) y cada 15
      minutos;
    - al cambiar o quitar un vínculo, se descarta lo que esa ficha tenía sin
      mandar;
  - **rutas nuevas:** `GET /integraciones/erpnext/envios` y
    `POST /integraciones/erpnext/envios/reintentar`. `PUT
    /integraciones/erpnext` acepta `automatico`;
  - **`fichas.service.ts`:** al guardar con algún dato de contacto (Mi perfil
    o RRHH), se anota el envío. Si anotarlo falla, la ficha se guarda igual;
  - **`areas.service.ts`:** `sincronizarRoles` acepta un actor vacío (la
    actualización automática), que queda así en la auditoría.
- **Dominio** (`libs/domain/src/integraciones/erp-contacto.ts`, 10 pruebas):
  - qué campo de la ficha va a cuál del ERP (`contactoHaciaErp`);
  - el estado civil al ERP;
  - qué teléfono y qué correo acepta el ERP;
  - cuándo dos valores son el mismo dato;
  - las diferencias;
  - qué le falta al empleado en el ERP.
- **Pantallas:**
  - **Integraciones:**
    - la sección 2 pasa a "2 · Datos de la persona", con la casilla "Traer
      los cambios del ERP solo, cada 15 minutos" y la última corrida;
    - la vista previa muestra filas "Va al ERP" y el aviso de datos
      obligatorios;
    - sección nueva **"3 · Envíos al ERP"**: en cola, errores con su motivo y
      "Reintentar", y los últimos enviados. Desde la fase 2 se llama "4 ·
      Envíos del contacto";
  - **Mi perfil:** el aviso dice que el contacto se guarda también en el ERP.
- **Auditoría:** `erp.reintentar`. `erp.traer_datos` sin usuario es la
  automática.
- **Herramienta de prueba:** `docker/erp-proxy-prueba.mjs` (arriba).

### Arreglo aparte: Mi perfil no guardaba con salario (`eecc7ed`)

- **El problema:** la API devuelve el salario como texto (`"5700"`) y el
  formulario lo manda de vuelta igual; la validación exigía un número y
  respondía 400.
  - En la base de dev de siempre (8081), **46 de 48 fichas tienen salario:**
    casi nadie podía guardar su perfil.
  - **Pasa también en `master`.**
- **El arreglo:** en `fichas.controller.ts`, la validación acepta el texto y
  lo convierte.
- Está en un commit aparte para poder llevarlo a `master` sin la integración:
  `git cherry-pick eecc7ed`.

### Qué quedó en la base de prueba (8083)

- Integración **apagada** y actualización automática **apagada**, como
  estaban.
- La cola, vacía: se borraron las filas de prueba.
- El teléfono de la persona de prueba, como estaba en la app y en el ERP.
- Su fecha de ingreso, que la prueba cambió a propósito, la devolvió la
  actualización automática.
- En la auditoría quedan las filas de las pruebas.

### Cómo deshacer

- **Apagar la integración**, o solo la casilla automática. Apagada no se anota
  ni se manda nada. Lo que quedó en cola espera sin salir.
- **Descartar lo que está en cola** (no hay botón):
  `delete from erp_envio where estado <> 'enviado'`.
- **Si algún día la app escribe en el ERP algo que no debía:** cada cambio
  está en el historial del empleado en el ERP, con el usuario de integración,
  y se revierte ahí.

---

## Fase 2 · Las marcas al ERP (2026-09-30, ADR-049)

Objetivo: que el ERP tenga todas las marcas de las fichas vinculadas, como
registro y desde siempre, y después cada marca nueva.

### En el ERP

- **Qué hace la app desde esta fase** (solo con la integración y la casilla
  "Mandar las marcas al ERP" prendidas):
  - **Crea** Employee Checkin, de a 100 con `frappe.client.insert_many`, o de
    a uno si una tanda falla. Cada una lleva `employee`, `time`, `device_id` y
    `skip_auto_attendance = 1`.
  - **Borra** un Employee Checkin (`DELETE`) cuando la marca se borra en la
    app, o cuando la ficha cambia de persona o se le quita el vínculo.
  - **Nunca** toca empleados, asistencias ni otra cosa.
- **Qué se escribió en `gemmatex-dev`:**
  - **26 062 marcas:** todo el historial de las 46 fichas vinculadas (44
    personas), del 2025-05-28 al 2026-09-23, en 222 segundos.
  - **Por equipo:** LPZ · LA_PAZ-ILLAMPU 23 144, LLOJETA · ALMACEN_CENTRAL
    2114, STCZ · SANTA_CRUZ 412, CBBA · COCHABAMBA 141, SATELITE ·
    El_ALTO-SATELITE 134 y CEIBO · El_ALTO-CEIBO 117.
  - **Pruebas que crearon y borraron marcas** (24 borradas en total):
    - 2 marcas manuales de prueba, creadas y borradas;
    - las 11 marcas de una ficha, movidas a un empleado del ERP sin ficha
      (HR-EMP-00018) y devueltas: se borraron 11 de cada lado y se volvieron
      a crear 11 en su persona.
  - **Quedaron las 26 062.** HR-EMP-00018 terminó sin marcas.

### Cómo se probó

- **Primera parte, con Playwright en 8083, contra el ERP de desarrollo (18
  comprobaciones):**
  - el historial completo, sin errores ni repetidos;
  - 5 marcas al azar son iguales en el ERP: persona, hora de La Paz, equipo
    y sin calcular;
  - una marca manual llega en menos de un minuto, y al borrarla se saca;
  - una respuesta perdida (se borró a propósito su fila en `erp_marca`) se
    vuelve a mandar: el ERP dice que ya está y se usa la que había, sin
    duplicar;
  - un error se ve con su motivo y se reintenta.
- **Un fallo, que era de la prueba:** revisó el texto de la confirmación
  antes de que el diálogo se dibujara.
- **Segunda parte (15/15):**
  - la pantalla dice "26.062 de 26.062 en el ERP";
  - cambiar el vínculo avisa y mueve las 11 marcas, y volverlo las devuelve;
  - con la casilla apagada no se manda nada;
  - al prenderla, la confirmación dice "Se manda 1 marca" y se pone al día;
  - la marca borrada se saca del ERP.
- **Después, leyendo el ERP directamente:** los números de arriba.

### En nuestra app

- **Base de datos:**
  - tabla nueva **`erp_marca`** (migración `20260930160000_erp_marca`): qué
    marca es qué registro del ERP, de qué ficha, a qué persona se mandó y en
    qué estado está (enviada, error o no se pudo borrar). Sin FK a
    `marcacion`, a propósito: si la marca se borra, la fila queda para
    sacarla del ERP;
  - el ajuste `integracion.erpnext` suma `marcas`.
- **API** (`apps/api/src/integraciones/`):
  - **`erp-marcas.service.ts`** (nuevo): el trabajador.
    - Cada 30 s compara las marcas con `erp_marca`: primero saca lo que
      sobra en el ERP y después manda lo que falta, en tandas de 100.
    - Si queda más, sigue enseguida. Si el ERP no responde, se pausa 1, 5, 15
      y 60 minutos.
  - **`erpnext.cliente.ts`:** `crearCheckins` (tandas, con 90 s de espera),
    `crearCheckin`, `checkinExistente` y `borrarCheckin`;
  - **`integraciones.service.ts`:**
    - el resumen de marcas y "Reintentar";
    - en "Emparejar", cuántas marcas de cada ficha están en el ERP;
    - la casilla nueva en la configuración;
  - **rutas nuevas:** `GET /integraciones/erpnext/marcas` y
    `POST /integraciones/erpnext/marcas/reintentar`. `PUT
    /integraciones/erpnext` acepta `marcas`.
- **Dominio** (`libs/domain/src/integraciones/erp-marcas.ts`, 5 pruebas): la
  hora como la guarda el ERP (`horaParaErp`) y el equipo (`equipoParaErp`).
- **Pantallas (Integraciones):**
  - **sección nueva "3 · Marcas al ERP":** la casilla (con confirmación de
    cuántas van), cuántas están en el ERP, cuántas faltan, cuántas sacar,
    errores por motivo con "Reintentar" y la barra de avance, que se
    actualiza sola mientras manda;
  - **cambiar, quitar o "no va"** en una ficha con marcas en el ERP avisa
    cuántas se mueven;
  - la cola del contacto pasa a **"4 · Envíos del contacto"**;
  - los números se muestran como en el resto de la app (26.062).
- **Auditoría:** `erp.reintentar_marcas`. Prender o apagar la casilla queda en
  `integracion.configurar`.

### Qué quedó en la base de prueba (8083)

- Integración **apagada** y casilla de marcas **apagada**. El registro
  `erp_marca` tiene las 26 062 enviadas, y el ERP, las mismas.
- Las 2 marcas manuales de prueba se borraron, en la app y en el ERP.
- La ficha que se movió volvió a su persona, con sus datos traídos otra vez.
- Al prender de nuevo, se pone al día solo: manda lo nuevo y saca lo borrado
  mientras estuvo apagado.

### Cómo deshacer

- **Apagar la casilla** (o la integración): no se manda ni se saca nada más.
- **Sacar del ERP todas las marcas de la integración:** son las de dueño
  `integracion.asistencia@gemmatex.test`. En el ERP: la lista Employee
  Checkin filtrada por ese dueño, y borrar. Por consola:
  `bench --site gemmatex-dev execute` con un script que borre los
  `Employee Checkin` de ese dueño.
- **Después de sacarlas, vaciar el registro de la app**
  (`delete from erp_marca`). Si no, la app cree que siguen allá. Con el
  registro vacío y la casilla prendida, las vuelve a mandar.

---

## Fase 3 · El día calculado al ERP (2026-09-30, ADR-050)

Objetivo: que el ERP tenga, por persona y día, lo que calcula nuestro motor:
presente (con entrada, salida, horas, retraso y salida temprana) o ausente.

### En el ERP

- **Qué hace la app desde esta fase** (solo con la integración y la casilla
  "Mandar el día calculado al ERP" prendidas):
  - **Crea y confirma** Attendance, de a 50 con `frappe.client.insert_many`
    y `docstatus = 1`, o de a una si una tanda falla. Lleva `employee`,
    `attendance_date`, `company`, `status` (Present o Absent) y, si está
    presente, `in_time`, `out_time`, `working_hours`, `late_entry` y
    `early_exit`.
  - **Anula** una asistencia (`frappe.client.cancel`) cuando el día cambió
    (y la manda de nuevo) o ya no va (un permiso aprobado, el vínculo
    quitado). No la borra: queda anulada como historial.
  - **Nunca** toca empleados, licencias ni marcas, ni vincula las marcas a
    la asistencia.
- **Qué se escribió en `gemmatex-dev`:**
  - **9427 asistencias confirmadas**, del 2025-05-28 al 2026-09-22, de 44
    personas, en 45 segundos: **7566 presentes y 1861 ausentes**.
  - **5 anuladas por las pruebas:**
    - una ausencia que pasó a presente al agregar marcas;
    - esa presencia, al borrarlas;
    - un día al que se le aprobó un permiso;
    - la de una respuesta perdida;
    - la de un error reintentado.
  - Cada día anulado se volvió a mandar, así que quedaron 9427 vigentes.
  - Ninguna persona con dos asistencias vigentes el mismo día.
- **Qué no se mandó, y por qué:**
  - 1882 días de descanso sin marcas;
  - 1956 anteriores a la fecha de ingreso del ERP;
  - 146 feriados sin marcas;
  - 30 con permiso aprobado (los marcará la licencia, fase 4);
  - del 2026-09-23 en adelante: la base de prueba no recibe marcas desde
    ese día, y el cálculo llega hasta el día anterior a la última marca.

### Cómo se probó

- **Con Playwright en 8083, contra el ERP de desarrollo (23/23):**
  - "Calcular" muestra los días sin mandar nada, y avisa del recorte por la
    última marca;
  - la confirmación dice cuántos van;
  - el historial completo, sin errores;
  - 8 días al azar son iguales en el ERP: estado, entrada, salida, horas,
    retraso y salida temprana;
  - un día cambia con marcas nuevas y vuelve al borrarlas (se anula y se
    reemplaza);
  - un permiso aprobado anula el día y, al quitarlo, vuelve;
  - una respuesta perdida no duplica;
  - un error se ve y se reintenta;
  - al final todo al día, 9427 vigentes en el ERP y en la app, y apagada.
- **Para probar los cambios hubo que cargar datos de prueba en la base 8083,
  y se borraron al terminar:**
  - dos marcas manuales;
  - un permiso aprobado cargado directo en la base.
- **Después, leyendo el ERP directamente:** los números de arriba.

### En nuestra app

- **Base de datos:**
  - tabla nueva **`erp_asistencia`** (migración
    `20260930200000_erp_asistencia`): por persona del ERP y día, qué
    asistencia del ERP es, de qué fichas salió, la huella de lo mandado, lo
    mandado y el estado (enviada, error o no se pudo anular);
  - el ajuste `integracion.erpnext` suma `asistencia`.
- **API:**
  - **`erp-asistencia.service.ts`** (nuevo, en `IntegracionesModule` porque
    usa el motor de los reportes):
    - planifica con `ReportesService.construir` (unos 1,5 s para todo el
      historial de dev);
    - anula lo que sobra o cambió y manda lo que falta, en tandas de 50;
    - corre cada 5 minutos, 90 s después de arrancar y al prender la
      casilla;
  - **`reportes.service.ts`:** el filtro `empleadoIds` (varias fichas a la
    vez). **El motor no cambió;**
  - **`erpnext.cliente.ts`:** `crearAsistencias`, `crearAsistencia`,
    `asistenciaDe` y `anularAsistencia`;
  - **rutas nuevas:** `GET /integraciones/erpnext/asistencia` (con
    `?calcular=1` corre el motor sin mandar) y
    `POST /integraciones/erpnext/asistencia/reintentar`. `PUT
    /integraciones/erpnext` acepta `asistencia`.
- **Dominio** (`libs/domain/src/integraciones/erp-asistencia.ts`, 11
  pruebas):
  - `asistenciaDelDia`: qué va por un día de una ficha;
  - `combinarDias`: una persona con varias fichas;
  - `huellaAsistencia`.
- **Pantallas (Integraciones):**
  - **sección nueva "4 · Días al ERP":** la casilla (calcula antes y
    confirma cuántos días van), el cálculo con lo que no va y por qué, el
    aviso de recorte, el avance y los errores por motivo con "Reintentar";
  - la cola del contacto pasa a **"5 · Envíos del contacto"**.
- **Auditoría:** `erp.reintentar_asistencia`. Prender o apagar la casilla
  queda en `integracion.configurar`.

### Qué quedó en la base de prueba (8083)

- Integración **apagada** y casilla de días **apagada**.
- `erp_asistencia` con los 9427 días enviados, los mismos que tiene el ERP.
- Las marcas y el permiso de prueba, borrados.

### Cómo deshacer

- **Apagar la casilla** (o la integración): no se manda ni se anula nada más.
- **Sacar del ERP las asistencias de la integración:**
  - son las de dueño `integracion.asistencia@gemmatex.test`: se anulan y,
    si hace falta, se borran;
  - después hay que vaciar `erp_asistencia` (`delete from erp_asistencia`)
    para que la app no crea que siguen allá.

### Para tener en cuenta

- **Un equipo sin conexión deja días sin marcas, y el motor los cuenta como
  faltas**, en los reportes de la app y en el ERP.
  - En dev, LLOJETA tiene solo 4 días con marcas en enero de 2026.
  - Se arregla recuperando las marcas del equipo o cargando permisos, y la
    app reemplaza esos días sola.
- **Los días con permiso no están en el ERP** hasta la fase 4.

---

## Fase 4a · Los permisos aprobados al ERP (2026-09-30, ADR-051)

Objetivo: que el ERP tenga cada permiso aprobado en la app como licencia
aprobada, y que marque esos días. El flujo y el saldo siguen en la app.

### En el ERP

- **Qué hace la app desde esta fase** (solo con la integración y la casilla
  "Mandar los permisos aprobados al ERP" prendidas):
  - **Prepara el ERP** en cada vuelta, solo si falta o cambió:
    - tipos de licencia (`Leave Type`);
    - listas de feriados (`Holiday List`), cuya tabla de días actualiza si
      cambian los feriados de la app;
    - asignaciones (`Holiday List Assignment`, confirmadas). Si una persona
      deja de ser de lunes a viernes, anula su asignación.
  - **Crea y confirma** licencias (`Leave Application`, `status = Approved`,
    `follow_via_email = 0`, aprobador = el usuario de integración). Al
    confirmarlas, el ERP crea él mismo la asistencia "On Leave" o "Half Day"
    de cada día.
  - **Anula** una licencia cuando el permiso se anula, se borra, se corrige o
    cambia de persona. El ERP anula sus días.
  - **Anula las asistencias de la fase 3** en los días de una licencia nueva,
    antes de crearla.
  - **Nunca** toca empleados, la configuración de RRHH (aprobador
    obligatorio, correos), asignaciones de vacaciones ni saldos.
- **Qué se escribió en `gemmatex-dev`:**
  - **5 tipos de licencia:** Vacación, Permiso con goce, Licencia médica y
    Otro permiso (con saldo negativo permitido), y Permiso sin goce
    (`is_lwp`). Ninguno cuenta feriados.
  - **6 listas de feriados:**
    - Lunes a sábado 2025, 2026 y 2027 (52, 58 y 58 días);
    - Lunes a viernes 2025, 2026 y 2027 (104, 110 y 108).
    - 2025 va sin feriados porque la app no los tiene cargados.
  - **6 asignaciones:**
    - la compañía "GEMMATEX (Demo)", con lunes a sábado desde el 1 de enero
      de cada año;
    - HR-EMP-00056, que no trabaja los sábados, con lunes a viernes.
  - **22 licencias aprobadas:**
    - por tipo: 10 de vacación, 9 con goce, 2 sin goce y 1 médica, 2 de ellas
      de medio día;
    - el ERP marcó con ellas 55 días "On Leave" y 2 "Half Day";
    - 22 movimientos en el libro de licencias (Leave Ledger Entry).
  - **Por las pruebas:**
    - 2 licencias anuladas (un permiso de prueba, y la de un error
      reintentado, que se volvió a crear) con sus 2 días "On Leave";
    - 1 asistencia de la fase 3 anulada y vuelta a mandar.
  - **1 permiso que no fue:** una vacación aprobada para un domingo
    (2026-08-23). Queda como "no va": todos sus días son libres.
  - **Sin correos:** la cola de correos y los avisos del ERP siguieron
    iguales (1 y 11).

### Cómo se probó

- **Con Playwright en 8083, contra el ERP de desarrollo (25 bien, 2 mal):**
  - la preparación: los 5 tipos con sus reglas, las 6 listas con los feriados
    de la app y las asignaciones;
  - los 23 permisos: 22 licencias y el domingo;
  - un permiso nuevo sobre un día con asistencia "Present": la asistencia se
    anula, el día queda "On Leave" y la fase 3 no lo vuelve a mandar;
  - anular el permiso anula la licencia, y el día vuelve como "Present";
  - un error se ve y se reintenta sin duplicar;
  - al final, todo al día y apagado.
- **Los 2 "mal" eran de la prueba:** comparaba el medio día con "t" y la base
  devuelve "true". Se verificó aparte que las 22 licencias coinciden con sus
  permisos, las 2 de medio día incluidas.
- **La vacación en domingo** salió primero como error ("son festivos, no es
  necesario que las solicite"). Se cambió para que la app la detecte antes y
  la marque "no va"; al reintentar, quedó así.
- **Datos de prueba en la base 8083,** borrados al terminar: un permiso
  aprobado cargado directo en la base.

### En nuestra app

- **Base de datos:**
  - tabla nueva **`erp_permiso`** (migración `20260930230000_erp_permiso`):
    qué permiso es qué licencia, a quién se mandó, la huella (tipo, fechas y
    medio día) y el estado (enviada, error, no se pudo anular o no va);
  - el ajuste `integracion.erpnext` suma `permisos`.
- **API** (`apps/api/src/integraciones/`):
  - **`erp-permisos.service.ts`** (nuevo): la preparación del ERP, el plan y
    el envío. Corre cada 5 minutos, 2 minutos después de arrancar y al
    prender la casilla;
  - **`erp-asistencia.service.ts`:** el candado compartido (`enExclusiva`) y
    `liberarDias`;
  - **`erpnext.cliente.ts`:** funciones genéricas `lista`, `documento`,
    `crear`, `actualizar` y `anular`;
  - **rutas nuevas:** `GET /integraciones/erpnext/permisos` y
    `POST /integraciones/erpnext/permisos/reintentar`. `PUT
    /integraciones/erpnext` acepta `permisos`.
- **Dominio** (`libs/domain/src/integraciones/erp-permisos.ts`, 9 pruebas):
  - los tipos y su correspondencia;
  - la licencia de un permiso y su huella;
  - las listas de feriados de un año;
  - cuántos días cuenta el ERP.
- **Pantallas (Integraciones):**
  - **sección nueva "5 · Permisos al ERP":** la casilla con confirmación,
    cuántos van, cuántos no van, la última preparación, la correspondencia de
    tipos y los errores;
  - la cola del contacto pasa a **"6 · Envíos del contacto"**.
- **Auditoría:** `erp.reintentar_permisos`.

### Qué quedó en la base de prueba (8083)

- Todo **apagado** (integración, días y permisos).
- `erp_permiso` con 22 enviadas y 1 que no va, las mismas que tiene el ERP.
- El permiso de prueba, borrado.

### Cómo deshacer

- **Apagar la casilla:** no se manda ni se anula nada más.
- **Sacar las licencias de la integración:** las de dueño
  `integracion.asistencia@gemmatex.test` se anulan (el ERP anula sus días
  "On Leave") y se vacía `erp_permiso`.
- **Los tipos, las listas y las asignaciones** son del usuario de
  integración: se pueden borrar desde el ERP. Primero se anulan las
  asignaciones, porque están confirmadas.

---

## Fase 1c · El cargo del ERP (2026-09-30, ADR-052)

Objetivo: el cargo del ERP es el real. Pasa a la ficha y al organigrama, y se
cambia allá.

### En el ERP

**Nada.** El cargo (`designation`) ya se leía en la fase 1.

### En nuestra app

- **`integraciones.service.ts`:**
  - el cargo del ERP es un dato del ERP más, buscado en el catálogo sin
    mayúsculas ni tildes;
  - la vista previa muestra el cambio de cargo y el de área ("mueve el
    organigrama"), y aparte los cargos que no están en el catálogo;
  - "Aplicar" y la automática lo aplican con `AreasService.asignarCargo`,
    recalculan los roles una vez y devuelven qué roles cambiaron;
  - se quitaron `aplicarCargo` y su ruta `POST datos/cargo/:empleadoId`.
- **`areas.service.ts`:**
  - `asignarCargo` (antes privado en `gestion.controller.ts`): cambia el
    cargo, mueve al área del cargo y deja auditoría (`empleado.cargo`, con
    `origen: erp` cuando viene del ERP);
  - con la integración prendida, rechaza un cargo que vino del ERP;
  - `conCargoDelErp`, para revisar antes de cambiar a varios.
- **`gestion.controller.ts`:** el organigrama y "Cargos → personas" usan
  `asignarCargo`. "Cargos → personas" no cambia ninguna si alguna tiene el
  cargo del ERP.
- **Dominio** (`erp-personas.ts`): `cargoDelCatalogo`, con 2 pruebas.
- **Pantallas:**
  - **Integraciones:** la sección 2 dice que el cargo mueve el organigrama.
    La confirmación de "Aplicar a todas" dice cuántos cargos cambian, y el
    aviso final, qué roles cambiaron;
  - **la ficha y Mi perfil:** el cargo con candado.

### Qué quedó en la base de prueba (8083)

- **34 cargos aplicados, 31 cambios de área y 8 roles recalculados:**
  - 7 pasaron a jefe: Roger Ramos, William Mamani, Andrés Pampa, Jhon
    Velásquez, José Mendoza, Yobaldo Melgarejo y la cuenta de prueba
    "123456789", que es el correo de Joel Laurel;
  - Victor Manuel dejó de serlo.
- **Las 45 fichas con cargo en el ERP** tienen el cargo del catálogo, su área
  y el candado. La restante no tiene cargo en el ERP.
- **La integración quedó apagada.** El cargo sigue aplicado: es la decisión.

### Cómo deshacer

- **Apagar la integración:** el cargo vuelve a ser editable en el
  organigrama y en la ficha.
- **Volver al cargo de antes:** el valor anterior de cada uno está en la
  auditoría (`empleado.cargo`, con `origen: erp`).

---

## Fase 1d · Sueldo, aportes y otros datos del ERP (2026-09-30, ADR-053)

Objetivo: ver en la ficha de la app, ordenados, el sueldo, los aportes y los
demás datos que tiene la ficha del ERP.

### En el ERP

**Nada.** Solo se leen más campos de `Employee` en el mismo pedido de
siempre:
- `custom_gx_seniority_bonus`;
- el `_enabled` y el `_rate` de los 6 aportes;
- `custom_gx_main_warehouse`, `custom_gx_can_sell` y `custom_gx_can_collect`;
- los teléfonos 2 y 3 y el SIP;
- `custom_gx_worker_pending` y `custom_gx_worker_review`;
- `custom_gx_kardex`;
- el motivo y las notas de la baja.

### En nuestra app

- **Base de datos:** columna nueva `erp_vinculo.datos_erp` (JSON, migración
  `20260930240000_erp_datos`).
- **API:**
  - "Aplicar" y la actualización automática guardan ahí la planilla y los
    otros datos;
  - la ficha los devuelve en `erp.datos`, solo con la integración prendida.
- **Dominio** (`erp-planilla.ts`, 5 pruebas):
  - `planillaDesdeErp`: básico, bono, total, cada aporte con su monto,
    totales y líquido, al centavo como el ERP;
  - `otrosDatosErp`.
- **Web:** el componente `app-datos-erp` ("Sueldo y aportes" y "Otros datos
  del ERP"), en la ficha debajo de los datos bancarios.

### Qué quedó en la base de prueba (8083)

- **Datos guardados:** las 46 fichas vinculadas tienen sus datos del ERP.
  Casi todas sin salario, porque el ERP de desarrollo no lo tiene.
- **La integración quedó apagada.**

---

## Fase 1e · Lo sensible queda en el ERP (2026-10-01, ADR-055)

Objetivo: que la app no tenga todos los datos de la persona. Lo sensible se
queda en el ERP; el sueldo se lee al momento y lo ven la persona y el admin;
los documentos, solo "tiene / no tiene". De paso, cada usuario ve solo lo
suyo y nada cruza entre empresas.

### En el ERP

**Nada.** Se leen menos campos que antes, y dos lecturas nuevas de un solo
empleado, al momento:
- **`planillaDe`:** el salario, el bono y los 6 aportes, para "Sueldo y
  aportes";
- **`kardexDe`:** el campo `custom_gx_kardex`, del que se usa solo el estado
  de cada requisito (`requirements[x].state`).

Ya no se piden el carnet (`employee_number`), el género, el estado civil, el
correo personal, la dirección, el banco, el contrato ni los "otros datos" de
la fase 1d.

### En nuestra app

- **Base de datos** (migración `20261001010000_minimizar_datos`):
  - se borró la columna `erp_vinculo.datos_erp` (la copia de la fase 1d);
  - se borró la tabla `documento_empleado` (el legajo con archivos);
  - tabla nueva `empleado_requisito`: el estado de cada requisito cuando la
    app trabaja sin el ERP.
- **Lo que queda solo en el ERP** (`CAMPOS_SOLO_EN_EL_ERP`, en
  `ajuste-erp.ts`):
  - carnet, género, estado civil y correo personal;
  - dirección y enlace del mapa;
  - contrato, salario, banco, cuenta y titular.
- **"Datos de la persona":**
  - la vista previa muestra "Se borra de la app: queda solo en el ERP", sin
    los valores;
  - "Aplicar" los pone en blanco en la app. La auditoría
    (`erp.traer_datos`) anota solo `quitados`, los nombres de los campos.
- **La ficha (API):**
  - con la integración prendida no devuelve esos campos ni los guarda;
  - el salario lo devuelve solo a la persona o a quien tiene `sueldos.ver`;
  - las observaciones, solo a RRHH.
- **Sueldo al momento:** `GET /mi-ficha/sueldo` y `GET /empleados/:id/sueldo`.
  El de otro deja `sueldo.ver` en la auditoría.
- **Documentos:** `GET`/`PUT /empleados/:id/requisitos`
  (`requisitos.service.ts`). Con el ERP se leen de allá y no se editan en la
  app.
- **Permisos:**
  - `sueldos.ver`, nuevo tipo `solo_admin`: el admin siempre lo tiene, y a
    los demás se les quita aunque se lo den;
  - se quitó `vacaciones.brecha`.
- **Se quitó la brecha salarial:** ruta, servicio, pantalla y menú. La
  plantilla de vacaciones ya no lleva carnet, género ni salario.
- **Seguridad** (lo que encontró la revisión):
  - **agenda:** el tipo de permiso de un invitado, solo para `agenda.todos`
    o su jefe. Además, el aviso no mira más de 62 días y los invitados se
    validan;
  - **permisos:**
    - el empleado tiene que ser de la empresa;
    - los solapes y "mis permisos" filtran por empresa;
    - aprobar o rechazar uno ajeno responde "no encontrado";
  - **ids de otra empresa:** `PrismaService.exigirDeLaEmpresa` los revisa en
    empleados, sucursales, equipos, tolerancias y horarios;
  - **logs:** el token del calendario ICS ya no queda escrito.
- **Pantallas:**
  - **la ficha:**
    - con el ERP, oculta lo que es solo del ERP y lo explica en un aviso;
    - "Sueldo y aportes" (`app-sueldo-erp`), solo para la persona y el admin;
    - "Documentos del expediente" (`app-requisitos`);
  - **el kardex:** sin carnet ni contrato; el sueldo, solo para el admin;
  - **Integraciones:** la sección 2 y la confirmación de "Aplicar a todas"
    dicen qué se borra.
- **Dominio:**
  - nuevo `erp-expediente.ts`, con sus pruebas;
  - se quitaron el mapeo de género, estado civil y contrato, `otrosDatosErp`
    y lo del legajo.

### Cómo se probó

- **Las escrituras:** la API apuntó al proxy de pruebas
  (`docker/erp-proxy-prueba.mjs`). Las lecturas fueron al ERP real y el
  proxy no recibió ninguna escritura.
- **Seguridad:** 63/63 sin la integración y 66/66 con ella. Se probó como
  Antonio (trabajador), RRHH, el admin y el admin de una segunda empresa
  creada solo para la prueba (y borrada al terminar).
- **Pantallas:** 24 comprobaciones.

### Qué quedó en la base de prueba (8083)

- **Aplicar:** se corrió con la integración prendida y borró 90 datos (género
  y salario) de 45 fichas vinculadas.
- **Lo que queda:** las fichas sin vínculo con el ERP conservan sus datos,
  porque para ellas la app trabaja sola.
- **La integración quedó apagada,** el proxy se quitó y la API volvió a
  apuntar al ERP.

### Cómo deshacer

- **Los datos borrados no se recuperan desde la app:** a propósito, no
  quedaron en ningún lado. Están en el ERP, que es de donde venían.
- **El código:** volver al commit anterior. La migración no se revierte sola:
  `datos_erp` y `documento_empleado` se recrean con el SQL de sus migraciones
  originales (vacías).

---

## Fase 4b · El saldo de vacaciones al ERP (2026-10-02, ADR-056)

Objetivo: que el ERP muestre el mismo saldo de vacaciones que la app, sin
calcular nada allá.

### En el ERP

- **Lo que crea la app:** una asignación de "Vacación" (Leave Allocation) por
  persona, desde su fecha de ingreso hasta 2099-12-31, a nombre del usuario
  de integración.
- **Lo que cambia la app:** los días de esa asignación (`new_leaves_allocated`)
  cuando cambia lo ganado o un ajuste. Si cambia la fecha de ingreso, la anula
  y crea otra.
- **El tipo "Vacación":** se revisa que exista y permita saldo negativo (como
  lo deja la fase 4a).
- **No toca:** las licencias, las políticas de licencia, ni asignaciones
  cargadas a mano (si hay una que se pisa, queda como error).

### En nuestra app

- **Base de datos:** tabla `erp_vacacion`, una fila por persona del ERP
  (migración `20261002120000_erp_vacacion`).
- **Dominio** (`erp-vacaciones.ts`, 8 pruebas): `asignacionVacacionErp` (de
  las fichas de una persona, la asignación o el problema) y
  `huellaAsignacion`.
- **API:**
  - `ErpVacacionesService`: cada 10 minutos, con la casilla prendida,
    compara lo deseado con `erp_vacacion` y crea, cambia o anula;
  - `ErpnextCliente.saldoLicencia`, para "Comparar saldos";
  - rutas `GET /integraciones/erpnext/vacaciones`, `POST .../reintentar` y
    `GET .../comparar`;
  - la casilla `vacaciones` en el ajuste de la integración.
- **Pantalla:** sección "6 · Saldos de vacaciones al ERP" en Integraciones,
  con la casilla, el resumen, los motivos de lo que no se mandó y "Comparar
  saldos". Los envíos del contacto pasaron a la 7.

### Cómo se probó

- **En 8083, contra `gemmatex-dev`** (17/17), con solo esta casilla prendida
  (sin marcas, días ni permisos).
- **15 asignaciones creadas,** con el mismo saldo en la app y en el ERP.
- **Un ajuste de +2,5 días** cambió la misma asignación (`HR-LAL-2026-00008`,
  de 3 a 5,5), el saldo siguió igual, y al borrarlo volvió a 3.
- **25 personas "para revisar":** sus ajustes de prueba restan más de lo
  ganado (vacaciones tomadas antes del sistema inventadas, de hasta 344
  días).

### Qué quedó en el ERP de prueba (`gemmatex-dev`)

- **15 asignaciones de "Vacación"** del usuario de integración, hasta
  2099-12-31. `HR-LAL-2026-00008` tiene dos versiones en su historial (el
  ajuste de prueba y la vuelta).
- **La integración de 8083 quedó apagada.**

### Cómo deshacer

- **En el ERP:** anular las asignaciones de "Vacación" del usuario de
  integración que van hasta 2099-12-31. Las licencias no se tocan.
- **En la app:** vaciar `erp_vacacion`.

---

## Fase 6 · El control de cada noche (2026-10-02, ADR-057)

Objetivo: enterarse al día siguiente si el ERP no tiene lo mismo que la app,
en vez de cuando alguien lo busca. El corte del 2026-10-01 (el servidor se
reinició y la API quedó sin los datos del ERP hasta el otro día) no lo vio
nadie hasta que se buscó.

### En el ERP

**Nada.** El control solo lee: cuenta (`frappe.client.get_count`) y lista
marcas y asistencias de los últimos 14 días, siempre de lo que creó el usuario
de integración.

### En nuestra app

- **API:**
  - `ErpControlService`: cada 30 minutos revisa si ya corrió el de la noche;
    desde las 3:00 de la empresa lo corre una vez por día;
  - compara marcas, días, permisos, saldos de vacaciones y envíos del
    contacto;
  - guarda el resultado en el ajuste `integracion.erpnext.control` y, si hay
    diferencias, avisa a los admin (plantilla `erp_control`);
  - `ErpnextCliente.cuenta`;
  - rutas `GET` y `POST /integraciones/erpnext/control`.
- **Pantalla:**
  - sección "8 · Control" en Integraciones: "Revisar ahora", el estado de
    cada área, qué no coincide y la tabla día por día;
  - en la conexión, una línea con el último control;
  - el aviso "Control del ERP" en la campana y en el Inicio, que lleva a
    `/configuracion?tab=integraciones`. Configuración ahora acepta `?tab=`.

### Cómo se probó

- **En 8083, contra `gemmatex-dev` (15/15).**
- **Con todo igual:** marcas (26 062), días (9427) y permisos (22)
  coinciden, en total y día por día.
- **Para provocar una diferencia** se anuló a mano en el ERP la asistencia
  `HR-ATT-2026-09277` (22/09). El control dijo "Falta 1 día en el ERP" y
  marcó el 22/09.
- **Para reponerla** se borró su fila de `erp_asistencia`, la app la volvió
  a mandar y el control volvió a coincidir.
- **El control de la noche:** con la integración prendida y la API recién
  levantada, corrió solo y dejó el aviso a los 2 admin.

### Qué quedó en el ERP de prueba (`gemmatex-dev`)

- **Asistencias del 22/09 anuladas** por las corridas de la prueba
  (`HR-ATT-2026-09277`, `09430`, `09490`, `09493`, `09494` y `09495`), cada
  una repuesta por la app con una nueva. El 22/09 quedó con 44 confirmadas,
  igual que la app.
- **La integración de 8083 quedó apagada.**

### Cómo deshacer

- **Nada que deshacer en el ERP.** En la app, el control se apaga solo con la
  integración. El resultado guardado se borra con el ajuste
  `integracion.erpnext.control`.

---

## Corrección · Bajas y datos sensibles (2026-10-02)

Objetivo: que "Aplicar" no pierda datos y que una baja no siga recibiendo
movimientos. Lo encontró RR.HH. del ERP al limpiar las fichas: ninguna tenía
género, y por eso el ERP rechazaba el contacto que manda la cola ("falta
gender").

### En el ERP

**Nada que crear.** Se lee, en un solo pedido y solo para las personas cuya
ficha de la app todavía tiene alguno, si el ERP tiene el carnet, el género,
el estado civil, el correo personal, la dirección, el salario, el banco y la
cuenta. El valor no se guarda ni se muestra.

### En nuestra app

- **"Aplicar" (a mano y en la actualización automática):**
  - un dato que vive solo en el ERP (ADR-055) se borra de la app **solo si
    el ERP ya lo tiene**;
  - antes se borraba siempre, sin guardar el valor. **No se perdió ningún
    dato real:**
    - el único borrado fue en la copia de prueba (8083), el 01/10, al probar
      la fase 1e: el género y el salario de 45 fichas, inventados por
      `scripts/dev/seed-vacaciones.sql`. El original sigue en desarrollo
      (8081);
    - en producción, las 45 fichas se crearon el 01/10 a las 13:04 con los
      datos del ERP y nunca tuvieron carnet, género ni salario. Ese
      "Aplicar" no borró nada (revisado en la base, la auditoría y las
      copias);
  - la ubicación en el mapa, el tipo de contrato y el titular de la cuenta no
    tienen campo en el ERP y se quedan en la app;
  - el mapa está en `erp-sensibles.ts` (dominio) y `CAMPO_ERP_DE` en
    `ajuste-erp.ts` comprueba que esté cada campo.
- **Asistencia del día (fase 3):**
  - no se manda un día posterior a la fecha de salida (`relieving_date`);
  - antes solo se saltaba a los `Inactive`, y una baja queda `Left`, a la
    que el ERP sí acepta días;
  - los días que ya se mandaron después de la salida se anulan solos en la
    próxima vuelta;
  - motivo nuevo en el resumen: "posteriores a la fecha de salida"
    (`fueraDelErp`, en el dominio).
- **Saldos de vacaciones (fase 4b):** a una persona de baja en el ERP (`Left`
  o `Inactive`) no se le toca la asignación; queda el saldo a la fecha de
  salida (`deBajaEnErp`). El resumen las cuenta como "de baja en el ERP".
- **Dominio:** 9 pruebas nuevas.

### Cómo se probó (en 8083, contra `gemmatex-dev`)

- **Datos de prueba:**
  - la ficha 106 recibió carnet, género, salario, banco y contrato. Su
    empleado en el ERP tiene carnet, género y salario, pero no banco;
  - la ficha 92 recibió carnet y género. Su empleado en el ERP no tiene
    carnet.
- **La vista previa y "Aplicar"** borraron de la 106 el carnet, el género y
  el salario, y dejaron el banco y el contrato. De la 92 borraron solo el
  género, y dejaron el carnet. La auditoría anotó solo esos nombres.
- **Sin escribir en el ERP:** la integración estuvo apagada (no se mandó el
  contacto), y las dos fichas quedaron vacías otra vez.
- **Bajas:** se emparejó un momento la ficha 101 con una baja del ERP (Left,
  salida el 21/09) y se calculó el plan sin mandar nada. El 22/09 salió como
  "posterior a la fecha de salida", y su saldo de vacaciones como "de baja,
  no se toca". Después se volvió a emparejar como estaba.
- **Las pruebas del dominio:** 135.

### Deshacer

Revertir el commit. No hay migraciones ni tablas nuevas.

---

## Fase 7a · El finiquito estimado (2026-10-02, ADR-058)

Objetivo: saber cuánto le pagaría la empresa a una persona si renuncia hoy,
para que lo que deba en adelantos y préstamos nunca pase de eso. Es el primer
paso de la fase 7 (doc 19).

### En el ERP

**Nada.** Se lee el sueldo y los aportes de la persona (como "Sueldo y
aportes" del kardex), al momento y sin guardarlos.

### En nuestra app

- **Dominio:** `finiquitoEstimado` (`libs/domain/src/finiquito`):
  indemnización, aguinaldo proporcional, vacaciones y sueldo del mes; el
  total y el tope (el menor entre 3 sueldos y el total). 10 pruebas.
- **API:**
  - `FiniquitoService`: el sueldo sale del ERP si la persona está emparejada
    y la integración prendida; si no, del salario de la ficha. Las
    vacaciones salen del saldo de la app;
  - rutas `GET /mi-ficha/finiquito` (el suyo), `GET /empleados/:id/finiquito`
    (solo `sueldos.ver`, queda en la auditoría como `finiquito.ver`) y
    `GET`/`PUT /config/finiquito` (la casilla, auditada como
    `finiquito.configurar`).
- **Pantalla:**
  - "Finiquito estimado" en el kardex, solo para el admin, con la casilla
    "Que cada persona vea el suyo en Mi perfil";
  - en Mi perfil, solo con la casilla prendida. Apagada, no ocupa lugar.
- **La deuda es 0** hasta que existan los adelantos (fase 7b).

### Cómo se probó (en 8083)

- **Permisos y pantallas (19/19):** el admin lo ve en el kardex; una persona
  ve el suyo solo con la casilla prendida; RRHH recibe 403 al pedir el de
  otro; la auditoría anota `finiquito.ver`.
- **Los montos, a mano,** con la ficha 150 (sin emparejar, sueldo 4550,
  ingreso 28/03/2022), al 02/10/2026: indemnización 20 525,56; aguinaldo
  3425,14; vacaciones 10 616,67 (60 + 10 días); sueldo del mes 264,78; total
  34 832,15; tope 13 650.
- **Con el ERP no se pudieron ver montos:** en `gemmatex-dev`, los sueldos y
  el género de casi todos los empleados se vaciaron el 02/10 entre las 15:43
  y las 18:08 (usuario Administrator, no la integración). Solo queda un
  sueldo, de una baja sin emparejar. La lectura del ERP es la misma que la de
  "Sueldo y aportes", que ya estaba probada.

### Qué quedó

- **En 8083,** la casilla quedó apagada y la integración también.

### Cómo deshacer

- **Nada que deshacer en el ERP.** En la app, se borra el ajuste
  `finiquito`.

---

## Revisión · Los datos del ERP para el finiquito y los préstamos (2026-10-05)

Objetivo: ver que la app traiga del ERP todo lo que hace falta para el
finiquito, los adelantos y los préstamos, y el historial de pagos.

### En el ERP

- **Nada cambió.** En producción solo se leyó, contando personas y sin leer
  montos. El detalle está en el doc 19, fase 7: "Los datos que hacen falta".
- **Lo que se encontró:** el usuario de integración lee todos los campos de
  sueldo, pero en las 48 personas activas están en 0 (salario básico, bono
  de antigüedad y aportes marcados). No hay boletas, planillas ni estructuras
  salariales. Las 8 bajas tienen fecha de salida y motivo.

### En nuestra app

- **Historial de pagos:** "Sueldo y aportes" (kardex y Mi perfil) muestra
  también las boletas del ERP (Salary Slip), leídas al momento y con los
  mismos permisos: la persona y el admin.
  - `ErpnextCliente.historialBoletas`.
  - Si el ERP no deja leerlas, el sueldo se muestra igual.

### Cómo se probó

- **`historial-pagos.js`, 5/5:** el admin y la persona leen el historial;
  RRHH no puede; el kardex dice que todavía no hay boletas (el ERP de prueba,
  como producción, no tiene).
- **Se volvieron a correr** `seguridad.js` (63/63) y `finiquito-7.js`
  (19/19).

---

## Fase 7b · El adelanto, camino completo con el ERP (2026-10-05, ADR-059)

Objetivo: probar el adelanto de punta a punta con el ERP: pedido, aprobación,
pago y devolución.

### En el ERP (`gemmatex-dev`)

- **El usuario de integración tiene el rol "Expense Approver".** Lo agregó el
  usuario.
- **Sueldo de prueba:** a Jhammil Nestor (`HR-EMP-00044`) se le puso Bs
  5.000 durante la prueba, y al terminar se le devolvió a 0, como estaba.
- **Creado por la prueba:**
  - el adelanto `HR-EAD-2026-00005` (Bs 1.500), creado por la app y ya
    devuelto;
  - el pago `ACC-PAY-2026-00088`: debe "1610 - Avances de Empleado" (a
    nombre del empleado), haber "Demo Bank Account";
  - las devoluciones `ACC-JV-2026-00003` (500) y `ACC-JV-2026-00004`
    (1000): debe "1110 - Efectivo", haber "1610 - Avances de Empleado";
  - `HR-EAD-2026-00004`, de un intento que no guardó el pago, quedó
    anulado.
- **No se tocó** el adelanto `HR-EAD-2026-00001` (Bs 2.000), que creó el
  usuario Administrator a mano.

### Cómo se probó (`adelanto-erp.js`, 18/18)

- con el sueldo del ERP, la app calcula el tope y Jhammil pide Bs 1.500;
- RRHH aprueba, y la cola crea el adelanto confirmado, "sin pagar" y marcado
  "descontar del sueldo", con quién lo aprobó. No hay asiento;
- el pago deja el asiento esperado, y la app lo ve "Pagado, falta descontar"
  (debe 1.500, también en el finiquito del kardex);
- tras una devolución de 500, la app sigue en "pagado", con 1.000 por
  descontar. Con los otros 1.000 queda "Descontado", y Jhammil vuelve a poder
  pedir;
- el control de la noche dice "1 adelanto en los dos";
- RRHH y la sección 9 lo muestran.
- **Al terminar,** la integración de 8083 quedó apagada y los permisos, como
  estaban.

### Lo que no se pudo probar

- **El descuento en la planilla:** el ERP no tiene el concepto "Adelanto de
  sueldo" ni la planilla armada. La app lee lo mismo (lo devuelto) venga de
  la planilla o de una devolución.

---

## Vacaciones como el kardex: lo que llega al ERP (2026-10-05, ADR-060)

Objetivo: que todo lo de vacaciones quede también en el ERP. Esto incluye lo
que registra RRHH con su documento, las colectivas y lo registrado sin
fecha.

### En el ERP (`gemmatex-dev`)

- **Nada nuevo que configurar.** Va por la sección 5 (permisos) y la 6
  (saldos), que ya estaban.
- **Creado por la prueba:**
  - **11 licencias de "Vacación"** del caso del kardex en papel: 7 de Luis
    Mamani (`HR-EMP-00025`) y las colectivas de CEIBO de Jhon Velasquez
    (`HR-EMP-00023`) y Joanapaza (`HR-EMP-00012`);
  - **una colectiva de prueba anulada:** sus 3 licencias quedaron
    anuladas;
  - **la asignación de Luis Mamani** pasó a 34 (45 ganados − 11 sin fecha).

### En nuestra app

- **La descripción de la licencia** suma el documento (`documento` de
  `licenciaParaErp`). No entra en la huella: nada de lo que ya está en el ERP
  se anula ni se vuelve a mandar.

### Cómo se probó

- **`erp-vacaciones.js`, 22/22:**
  - las 11 licencias con las mismas fechas;
  - el ERP cuenta los mismos días hábiles que la app (5, 5, 3, 1, 1, 6 y
    5);
  - la descripción dice el formulario o el comunicado;
  - la asignación es 34 y el saldo del ERP (8) es el "puede pedir ya" de la
    app;
  - anular una colectiva anula su licencia en el ERP.
- **Borrar permisos en la app** (lo hace la prueba de pantallas): la
  siguiente vuelta anula sus licencias en el ERP y manda las nuevas. No
  quedaron licencias huérfanas.
- **Al terminar,** la integración de 8083 quedó apagada.

### Cómo deshacer

- **En el ERP:** anular las licencias de esas personas filtrando por el
  usuario de integración, como en la fase 4a.

---

## Estado de cuenta y avisos de cobro (2026-10-07, ADR-064)

Objetivo: que cada anticipo o préstamo tenga su historial de plata y que
RR.HH. se entere si algo pagado no se está descontando.

### En el ERP (`gemmatex-dev`)

- **Revisado, sin cambiar nada:** el usuario de integración lee los
  adelantos, las boletas y los Salarios Adicionales, pero no los pagos ni
  los asientos. Por eso la fecha del pago es la del cambio del adelanto, y
  las devoluciones en caja se deducen de lo que el adelanto da por devuelto.
- **Creado y anulado por la prueba:**
  - un préstamo de Jhammil con su pago y una devolución de 200;
  - sus boletas de septiembre y octubre, su asignación y los Salarios
    Adicionales;
  - sueldo de prueba de 5.000, devuelto a 0.

  La planilla de octubre de otras personas (el borrador de Jose Luis) no se
  tocó.
- **`adelanto-erp.js` ahora anula al empezar lo que dejaron sus corridas
  anteriores:**
  - los adelantos `HR-EAD-2026-00005`, `00018` y `00019`;
  - sus pagos y sus devoluciones.

  Antes la app los borraba y el ERP los guardaba, y el control veía
  "adelantos que la app no tiene".

### Cómo se probó (`cobros-f1.js`, 23/23)

1. El préstamo pagado: el estado de cuenta tiene el pago y cuadra.
2. Septiembre: el aviso "sin mandar" en la pantalla y en la campana, que no
   se repite el mismo día.
3. El borrador, la cuota mandada (en una planilla sin confirmar) y la
   confirmada: debe 500.
4. Devuelve 200 en caja: debe 300; mirar otra vez no lo anota de nuevo.
5. Octubre: la última cuota se achica a 300. La boleta confirmada sin ella
   avisa una sola vez, y "Mandar" no la mete.
6. Las pantallas: el estado de cuenta, y el aviso arriba en Descuentos al
   entrar desde la campana (`?mes=`).

---

## Fase 7c · Préstamos en cuotas (2026-10-06, ADR-062)

Objetivo: un préstamo pedido en la app, pagado en el ERP y descontado una
cuota por mes en la Planilla del mes.

### En el ERP (`gemmatex-dev`)

- **Queda creado** (lo necesita la integración): el concepto de deducción
  "Cuota de préstamo", con cuenta "1610 - Avances de Empleado", la misma de
  "Adelanto de sueldo".
- **Sueldo de prueba:** Jhammil, Bs 5.000 durante la prueba y de vuelta a 0.
- **Anulado o borrado al terminar cada corrida:**
  - las boletas de septiembre y octubre, y sus asignaciones;
  - los Salarios Adicionales;
  - el pago y el adelanto.
- **Lo que dejó la primera corrida, y se limpió a mano:**
  - **Una boleta confirmada de septiembre de MADELEIN MURILLO**
    (`HR-EMP-00019`), con su asignación. La Planilla del mes arma la boleta
    de todos los que tienen sueldo, y ella tiene Bs 3.500 desde el 02/10.
    Se anularon y se borraron. Su sueldo no se tocó.
  - **Un Salario Adicional de Jose Luis** de Bs 8.333,33 (septiembre), del
    error de los días sin datos.

  Desde entonces, la limpieza de las pruebas anula todo lo creado desde que
  empiezan, sea de quien sea.
- **Verificado al final:** ningún Salario Adicional vigente del usuario de
  integración, ninguna boleta y ninguna asignación.

### En nuestra app

- **Préstamos:** cuotas en el adelanto, la pantalla "Adelantos y
  préstamos", la cuota del mes en Descuentos y el permiso "Pedir préstamos
  en cuotas".
- **Arreglos que salieron de la prueba:**
  - **Un día sin marcas de nadie en la sucursal ya no es falta:** va "para
    revisar". Los datos de 8083 se cortan a mediados de septiembre, y la
    primera corrida le cobró a Jhammil Bs 2.166,67 de inasistencias por esos
    días.
  - **La cuota de un mes cuenta solo los meses anteriores.** Mirando
    septiembre después de octubre, la cuota 1 salía como la 2.
  - **El menú "Adelantos"** también aparece para quien solo puede pedir
    préstamos.

### Cómo se probó (`prestamos-erp.js`, 29/29)

1. Jhammil pide Bs 1.000 en 2 cuotas desde la pantalla, que le muestra "2
   cuotas de Bs 500,00". Más de 12 cuotas no se acepta.
2. RRHH lo ve "en 2 cuotas de Bs 500, dentro del límite" y lo aprueba. El
   Employee Advance dice "Préstamo en 2 cuotas mensuales de Bs 500,00".
   Finanzas lo paga.
3. Septiembre (el pago se anotó en la app como del 20/09):
   - los borradores, y Descuentos dice "cuota 1 de 2, Bs 500";
   - agosto no lo muestra;
   - se manda "Cuota de préstamo" ligada al adelanto, sin duplicar;
   - al confirmar, la boleta trae los 500, y la app dice "Descontado Bs 500
     de 1000".
4. Octubre: la cuota 2 y la boleta. La app dice "Descontado", aunque el ERP
   sigue en "Paid" (sin Entrada de Nómina).
5. Septiembre sigue mostrando la cuota 1 mandada. Jhammil ya no debe nada.

También pasan:
- adelantos (61/61, con los dos permisos), seguridad (63/63), la pantalla de
  descuentos (7/7) y el dominio (177);
- `descuentos-octubre.js` con el arreglo de los días sin datos: 42/43. La
  que faltaba era una fecha fija de la prueba, que ya se calcula.

### Un choque con la planilla de otra persona (2026-10-06, 09:35)

- **Lo que pasó:**
  - entre dos corridas de `descuentos-octubre.js`, alguien guardó en el ERP
    el borrador de octubre de Jose Luis (`Sal Slip/HR-EMP-00016/00001`, 30
    días, sin extras), con su asignación `HR-SSA-26-10-00003`;
  - la corrida siguiente le sumó el descuento de atrasos de prueba y
    confirmó todas las boletas de octubre, también esa;
  - la limpieza no pudo anular nada, porque los descuentos ya estaban en
    boletas confirmadas.
- **Cómo se dejó:**
  - se anuló y borró todo lo de la prueba: 3 boletas, 3 asignaciones, 5
    descuentos, la licencia, el pago y el adelanto;
  - la boleta de Jose Luis se anuló y se volvió a armar como borrador, con
    los mismos datos y con la Planilla del mes. Quedó con el mismo nombre;
  - su asignación no se tocó.
- **Desde entonces, las dos pruebas de planilla no corren** si en el ERP hay
  boletas o descuentos de esos meses que no son suyos. Lo avisan y salen sin
  tocar nada.
- **Hoy no se pueden volver a correr:** el borrador de octubre de Jose Luis
  sigue en el ERP.

La integración de 8083 quedó solo "activa".

---

## Fase 5 · Descuentos del mes a la planilla (2026-10-05, ADR-061)

Objetivo: probar octubre de punta a punta. Las sanciones del artículo 45 y
los adelantos van de la app a la planilla del ERP, y de ahí a la boleta.

### En el ERP (`gemmatex-dev`)

- **Lo que ya estaba:** la app `gemmatex_inventory`, instalada ese día por
  otra sesión, con la "Planilla del mes" (estructura "Planilla Bolivia -
  GXD"). La prueba usó esa planilla tal cual, sin cambiarla.
- **Queda creado por la prueba** (lo necesita la integración): los conceptos
  de deducción
  - "Descuento por atrasos" y "Descuento por inasistencias", con cuenta
    "5020101001 - SUELDOS Y SALARIOS";
  - "Adelanto de sueldo", con cuenta "1610 - Avances de Empleado".
- **Se creó y se deshizo:**
  - una estructura propia de prueba ("Planilla mensual (prueba)"), sus 4
    asignaciones, una Entrada de Nómina y dos conceptos de aportes. Se
    borraron al ver que ya estaba la Planilla del mes, porque sus
    asignaciones le habrían bloqueado octubre a esas 4 personas;
  - la cuenta "2120 - Nómina por Pagar" se puso "Payable" para esa Entrada
    de Nómina y se devolvió sin tipo.
- **Sueldos de prueba:** Jhammil Bs 5.000, Luis Mamani 4.000 y Antonio
  3.500. Antes de la prueba los tres estaban en 0, según el respaldo del ERP
  de las 18:20 de ese día; al terminar se devolvieron a 0. Jose Luis
  (10.000, cargado por el usuario) no se tocó.
- **Anulado o borrado al terminar:**
  - las 4 boletas de octubre y sus 4 asignaciones;
  - los Salarios Adicionales;
  - la licencia sin goce de Luis;
  - el pago y el adelanto de Jhammil.

  El ERP quedó como estaba, más los tres conceptos y los documentos
  anulados de las corridas.

### En nuestra app

- La pantalla Descuentos del mes, `descuento_mes` y las rutas
  `/descuentos` (ADR-061).
- **Lo que salió de la prueba y se arregló:**
  - **Faltaba la asignación salarial.** El ERP no acepta un Salario
    Adicional sin asignación. La app ahora dice "arma primero los borradores
    de la Planilla del mes".
  - **Se podía mandar después de confirmar.** Una corrida mandó descuentos
    con las boletas ya confirmadas: no habrían entrado a ninguna. Ahora la
    app no toca a quien tiene la boleta del mes confirmada, y lo dice.
  - **No se podía anular.** Si el ERP no deja anular, el descuento anterior
    sigue valiendo (queda "enviado", con "no se pudo cambiar"). Antes quedaba
    en error y se reintentaba siempre.
  - **El adelanto seguía "Paid" en el ERP.** La Planilla del mes confirma
    sin Entrada de Nómina, así que el ERP lo deja así. La app lo da por
    descontado cuando su Salario Adicional está en una boleta confirmada.
  - **Los días sin goce:** la Planilla del mes paga 30 días aunque haya
    licencia sin goce. La app muestra los días sin goce del mes para que
    RRHH los reste.

### Cómo se probó (`descuentos-octubre.js`, 43/43)

1. Marcas de prueba del 1 al 3/10:
   - Jose Luis 42 min (el almuerzo no cuenta) → medio día;
   - Jhammil no vino y llegó 40 min tarde → 3 días;
   - Luis 50 min tarde → 1 día, y 1 día sin goce;
   - Antonio puntual.
2. Adelanto de Jhammil de Bs 800, aprobado por RRHH y pagado en el ERP.
3. RRHH ajusta a Antonio: 1 día por ausencia en el puesto. RRHH no ve los
   montos y el admin sí.
4. Mandar antes de armar la planilla: 5 errores con el mensaje claro.
5. RRHH arma los borradores. A Luis, la planilla le pone 30 días y RRHH lo
   baja a 29.
6. Mandar: 5 Salarios Adicionales del usuario de integración.
   - Jhammil: 500 de inasistencias y 800 del adelanto.
   - Jose Luis: 166,67. Luis: 133,33. Antonio: 116,67.
   - Mandar otra vez no duplica.
7. Corregir a Antonio (2 días): el ERP no deja anular. La app lo dice y el
   anterior sigue valiendo. Al volver a 1 queda todo igual.
8. RRHH confirma. Las 4 boletas traen esos descuentos y cuadran con las
   reglas de la planilla.
   - Jhammil: ganado 5.000, descuentos 1.935,50 (Gestora 635,50 + 500 +
     800), líquido 3.064,50.
9. La app ve el adelanto "Descontado", la boleta confirmada y el historial
   de pagos con el líquido de la boleta.
10. Corregir con la boleta confirmada: la app no toca nada y lo dice.

También pasan `descuentos-ui.js` (la pantalla, con y sin la columna de
montos), adelantos (58/58), seguridad (63/63) y el dominio (172). La
integración de 8083 quedó solo "activa", como estaba.

### Cómo deshacerlo

- **En el ERP:** anular los Salarios Adicionales del mes (filtro
  *Propietario = integracion.asistencia@gemmatex.test*). Hace falta un
  usuario con permiso para anular (de fábrica, System Manager).
- **En la app:** las filas de `descuento_mes` del mes.

---

## Fase 7b · Adelantos de sueldo (2026-10-03, ADR-059)

Objetivo: que la persona pida un adelanto hasta lo que puede deber, que RRHH
lo apruebe y que Finanzas lo pague desde el ERP, con todo registrado.

### En el ERP

- **Nada creado.** Solo un intento en la prueba de la cola, que el ERP
  rechazó: "Permiso insuficiente para Employee Advance".
- **Se quiso dar el rol "Expense Approver"** al usuario de integración de
  `gemmatex-dev`, y no se hizo: es un cambio de permisos y lo hace el
  usuario. Sin ese rol, la app no puede crear adelantos en el ERP.
- **Revisado, solo lectura** (en `gemmatex-dev` y en producción):
  - no hay boletas, planillas ni estructuras salariales;
  - para un adelanto, el ERP exige una cuenta "por cobrar". Ninguna de las
    dos candidatas lo es:
    - "1010211002 - ANTICIPO DE SUELDOS Y SALARIOS" no tiene tipo;
    - "1610 - Avances de Empleado", la de la compañía, es "por pagar".
  - Si al adelanto no se le da una cuenta, el ERP usa la de la compañía al
    confirmarlo.

### En nuestra app

- **Permisos:**
  - `adelantos.pedir`: de fábrica nadie; desde el 2026-10-05, todos;
  - `adelantos.ver`: RRHH y admin;
  - `adelantos.aprobar`: solo RRHH.
- **Base:** tabla `adelanto` (migración `20261003120000_adelanto`).
- **Dominio:** `sueldoBase` (el promedio de 3 boletas o el actual),
  `deudaAdelantos` y `limiteAdelanto` (90 días y tope − deuda − lo pedido).
  10 pruebas, 155 en total.
- **API:**
  - rutas `/adelantos` (pedir, cancelar, listar, aprobar, rechazar y marcar);
  - el finiquito usa el promedio de las boletas y la deuda real;
  - la cola `erp_envio` lleva el tipo `adelanto`, y la sección 7 y el
    control del contacto ya no lo mezclan;
  - el control de la noche suma el área "Adelantos";
  - un 403 del ERP dice qué permiso falta.
- **Pantalla:**
  - "Adelantos" en Mi espacio;
  - "9 · Adelantos al ERP" en Integraciones;
  - avisos `adelanto_pendiente`, `adelanto_aprobado` y
    `adelanto_rechazado`;
  - en el Inicio, el aviso "Control del ERP" ahora lleva a Integraciones
    (antes iba a la Agenda).

### Cómo se probó (en 8083)

- **`adelantos-7b.js`, 62/62:**
  - permisos y menú;
  - el tope con Luis Quispe (ficha 150 sin emparejar, sueldo 4550): hasta
    13 650, y lo pedido cuenta;
  - aprobar, rechazar y cancelar, con avisos y auditoría;
  - "Pasa el límite" al bajarle el sueldo;
  - pagado y descontado a mano;
  - menos de 90 días;
  - las tres pantallas;
  - la cola al ERP sin el rol.
- **Se volvieron a correr** `finiquito-7.js` (19/19) y `seguridad.js`
  (63/63).

### Qué quedó

- **En 8083:**
  - 5 adelantos de prueba de Luis Quispe;
  - la integración apagada;
  - el 2026-10-05, `adelantos.pedir` pasó a venir de fábrica para todos.
- **En `gemmatex-dev`:** nada.

### Cómo deshacer

- **En el ERP, nada.**
- **En la app:**
  - borrar las filas de `adelanto` y las de `erp_envio` con tipo `adelanto`;
  - la tabla puede quedar.

---

## Producción · Despliegue y conexión con el ERP (2026-10-01)

Objetivo: llevar la integración a producción **apagada** y dejarla conectada
a un ERP, sin emparejar ni mandar nada todavía.

### En el VPS (`gemmatex@2.25.217.127`, `/srv/gemmatex/apps/ASISTENCIA_BIOMETRICOS-V2`)

- **Despliegues** (con `deploy.sh`, cada uno con copia de la base antes):
  - `c358295`: los arreglos de seguridad y el de guardar la ficha con
    salario. Producción venía de `9e02c4d` (2026-09-16): fueron 82 commits y
    16 migraciones;
  - `c55f229`: la integración, apagada (8 migraciones);
  - `eec59a8`: el favicon.
- **Configuración:** en el `.env` se agregaron `ERP_URL`, `ERP_API_KEY`,
  `ERP_API_SECRET` y `ERP_COMPANIA`, y se reinició la API con
  `--update-env`. La clave no está en el repositorio ni en este documento.

### En el ERP (`https://erm-dev.gemmatex.store`, compañía `GEMMATEX`)

- **Usuario de integración:** `asistencia@gemmatex.com.bo`.
- **Roles que quedaron:** "Usuario de recursos humanos" (HR User) y "Gerente
  de recursos humanos (RRHH)" (HR Manager). Se le sacaron Usuario de Cuentas,
  Gerente de Cuentas, Expense Approver y Leave Approver: con los de cuentas
  el usuario veía facturas.
- **Restricciones borradas:** tenía dos "Permisos de Usuario", "Compañía =
  GEMMATEX" y "Almacén = Sucursales - GXD", creadas junto con el usuario. Con
  la del almacén, la app veía **0 empleados**. Cómo se encontró: con la clave,
  `Employee/HR-EMP-00001` respondía 403 (existe pero no se puede ver) y
  `HR-EMP-99999` respondía 404.
- **Resultado:** la clave ve los 56 empleados (48 activos y 8 inactivos), todos
  de `GEMMATEX`, y ya no ve facturas. "Probar conexión" en la app muestra 56.
- **No se escribió nada en el ERP.** Todas las pruebas fueron de lectura.

### En la app de producción

- **Integración:** configurada y apagada. Sin vínculos (`erp_vinculo`
  vacía), nada aplicado y ningún envío prendido.
- **Organigrama, por consola, a pedido del usuario** (detalle en
  `10_DESPLIEGUE_VPS_STAGING.md` §12): las 6 áreas y los 30 cargos de
  desarrollo, sin personas; todos los empleados quedaron sin área, y se
  borraron las 10 áreas viejas.

### Pendiente antes de seguir

- **Confirmar que `erm-dev` es el ERP de verdad.** Por el nombre y los datos
  (1 factura, 2 asientos) parece de prueba. Hasta confirmarlo: emparejar y
  "Ver qué cambia" sí; "Aplicar" y los envíos, no.
- **Generar un secreto nuevo para la clave:** el actual se compartió por
  chat. Después, actualizar el `.env` y reiniciar la API.
- **El género de los empleados en el ERP** (doc 25, paso 10).

---

## Horas extra · contrato E6 (2026-10-13 al 2026-10-15)

### En el ERP (`gemmatex_inventory`, lo hizo ERP-CAMBIOS, en dev el 13 y en su `main` el 13)

- Método `rrhh.payroll.api.integration_overtime(year, month, hours)`
  (POST, HR Manager o System Manager): `hours = {empleado: {hours
  (ponderadas), real_hours, lines[{date, hours, kind, factor, reason}]}}`.
  Responde `{empleado: ok | boleta_confirmada | sin_estructura}`.
- Doctype nuevo **"Gemmatex Overtime"** (uno por persona y mes,
  `HR-EMP-xxxxx-AAAA-MM`, con historial): lo crea `overtime.install()`.
  Nómina lo muestra como "Horas extra · de asistencia" con el detalle, lo
  copia a la boleta al guardar los borradores (`custom_gx_overtime_hours` y
  `custom_gx_overtime_detail`), recalcula una boleta en borrador (y avisa el
  líquido antes y después) y no toca una confirmada. El Excel del
  Ministerio usa `real_hours`, salvo que RRHH haya editado las horas a mano.
- Validaciones que rechazan el envío entero: días fuera del mes, horas
  fuera de rango (0 a 200 por mes, 0 a 24 por día), persona de otra
  empresa. `verify_overtime` 12/12.

### En la app (commit `84f6908`)

- `ErpnextCliente.mandarHorasExtra` y, en "Mandar a la planilla", un envío
  por persona después de los adelantos (doc 27 y 31). Se registra en
  `descuento_mes` con concepto `horas_extra`.
- Probado en 8083 contra `gemmatex-dev`: envío normal (registro
  `HR-EMP-00044-2026-09`, 2,25 h), reenvío igual ("ya estaba"), boleta
  confirmada de octubre ("quedó fuera"), persona sin haber básico en el ERP
  (`sin_estructura`: guardado con aviso).

### Qué quedó pendiente con ERP-CAMBIOS

- **Horas de un mes con boleta confirmada.** El contrato no acepta `lines`
  con días de otro mes, así que la app no puede arrastrarlas sola a la
  planilla siguiente: quedan "fuera" y RRHH las carga a mano en Nómina.
  Propuesta: aceptar líneas de un mes anterior cuya boleta esté confirmada
  (marcadas, por ejemplo, `kind: 'atrasado'`), para que viajen con el mes
  siguiente.

---

## Compañía del ERP equivocada (2026-10-28)

- **Qué pasó:**
  - en el ERP de producción, "GEMMATEX (Demo)" pasó a llamarse "GEMMATEX";
  - el ajuste de la pantalla seguía con el nombre viejo, y ese ajuste manda sobre `ERP_COMPANIA`, que ya decía
    `GEMMATEX`;
  - con una compañía que no existe, el ERP devuelve la lista de empleados vacía, sin error;
  - el 21/10 la app creyó que nadie estaba en el ERP y anuló los 9.934 días que había mandado.
- **Corregido el 28/10 a las 12:12:**
  - el ajuste de producción pasó a `GEMMATEX` (auditoría 774, `integracion.configurar`);
  - en 8083, `.env.erp` pasó a `ERP_COMPANIA="GEMMATEX"`, porque el ERP local es una copia del de producción.
- **Para que no se repita:**
  - al prender la integración o al cambiar la compañía, la API la busca en el ERP y no deja guardar una que no
    existe;
  - si la compañía desaparece después (por ejemplo, la renombran en el ERP), la lista vacía de empleados se toma
    como un error y no como que se fueron todos: la integración se pausa y no anula nada;
  - si el ERP no devuelve ningún empleado y hay personas emparejadas, los días tampoco se anulan;
  - la pantalla prueba la conexión al abrirse. Si la compañía no existe, lo dice en la tarjeta del ERP y esconde
    las secciones hasta que se elija la correcta.
- **Queda pendiente del punto 5 de la revisión del 27/10:** frenar también cuando el ERP devuelve muchos menos
  empleados que los emparejados, y poner un tope a las anulaciones de cada vuelta.

---

## Prueba de varios meses con la sesión ERP (2026-11-03)

- **Pedido del usuario:** que la sesión ERP revisara con la integración los cambios de permisos (ADR-099 y ADR-100),
  probara el flujo en distintos meses y revisara cada asiento.
- **Cómo:** en `gemmatex-dev`, con rollback, de junio a septiembre de 2026 y de diciembre a enero. Usó las mismas
  llamadas de la app (licencias, anulación, Salario Adicional de adelantos, E6 y E7) y confirmó y pagó cada mes como
  Tesorería.
- **Bien (40 de 40):**
  - vacaciones que cruzan de mes y de año (cada día con la lista de feriados de su año);
  - sin goce con el día 31, y E7 (básico ÷ 240) con sus cruces;
  - el valor del día, igual en todos los meses;
  - un préstamo de 3 cuotas hasta saldo 0, un adelanto pagado después del mes y horas extra del mes anterior;
  - los asientos: debe igual a haber, cuentas y centro de costo, fecha a fin de mes, sin duplicados, y las reversiones
    con el GL en cero.
- **El hueco entre el jefe y el registro (ADR-099):** la boleta no lee Attendance para los días pagados. Los sin goce
  salen de las licencias sin goce y de las suspensiones, así que un día en el hueco se paga entero. Si la boleta se
  confirma en el hueco, el registro posterior es el caso que sigue.
- **Registro tardío (cambio en la app):** HRMS no acepta una licencia sin goce en un período con la boleta confirmada
  ("Salary already processed…").
  - Antes la app la dejaba como error. Ahora queda "fuera" (`erp_permiso.estado = 'fuera'`), como en Descuentos.
  - El texto dice de quién es, qué boleta estaba confirmada y que RR.HH. la descuenta a mano en la planilla siguiente.
  - Integraciones la cuenta aparte, y "Reintentar" la vuelve a probar por si la boleta se revirtió.
- **Asignación salarial (cambio en la app):** la crea la planilla del mes al guardarla en Nómina. El aviso de
  "Mandar" ahora dice "RR.HH. tiene que guardar la planilla del mes en Nómina y volver a mandar"; antes decía "arma
  primero los borradores".
- **Lo decide el usuario (lo preguntó la sesión ERP):**
  - **Corregir un sin goce registrado y sacarlo de un mes con la boleta confirmada.** Hoy el ERP anula la licencia
    vieja y entra la nueva, así que quedan dos días descontados hasta que RR.HH. devuelva uno a mano. La sesión ERP
    propone que el ERP rechace esa anulación; la app la dejaría en "no_se_anula".
  - **La prueba de punta a punta desde 8083 con septiembre.** Deja datos en `gemmatex-dev`, y "Mandar" manda el mes
    de toda la empresa.
  - **Los aportes apagados** en el kardex de los 10 trabajadores de la planilla de octubre de `gemmatex-dev`.
- **Datos de `gemmatex-dev`:**
  - solo 10 de 48 activos tienen haber básico (de ahí "El ERP no le da valor del día");
  - los "fuera" de octubre de 8083 citan boletas que se anularon en las reversiones del 28/10 y un Salario Adicional
    que ya no existe.

---

## Pendiente

- **Decisiones del usuario:**
  - **Género en el ERP:** sin él, el ERP no acepta el contacto de nadie.
    ¿Lo completa RRHH en el ERP, o la app deja de mandar el contacto?
  - **Confirmar el ERP de producción** (`erm-dev` parece de prueba) y
    generar un secreto nuevo para la clave.
- **Hecho el 2026-10-01:**
  - los arreglos que también sirven sin el ERP están en `master`: guardar la
    ficha con salario (`b89ef60`) y la seguridad de ADR-055 (`c358295`).
    Se probaron con el código de `master` (35/35). Producción los recibe
    con el próximo `deploy.sh`;
  - la rama `feat/erpnext` y el tag `antes-de-erpnext` están subidos.
- **Fases que siguen** (doc 19, §5): la 5 (planilla) y la 7 (adelantos,
  préstamos y descuentos). La 5a, "Sanciones del mes" según el artículo 45,
  espera 4 respuestas de RRHH. La 6, la 7a (finiquito estimado) y la 7b
  (adelantos) están hechas y falta desplegarlas. De la 7 quedan los
  préstamos y los descuentos del mes.
- **Producción:** lo que hay que repetir allá está en
  [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).
- **Para las fases 3 y 4, en `gemmatex-dev`:** tipos de licencia en español
  y listas de feriados.
