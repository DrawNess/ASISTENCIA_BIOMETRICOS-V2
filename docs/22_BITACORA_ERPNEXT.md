# Bitácora de la integración con ERPNext

Qué se cambió en cada fase, **en nuestra app** y **en el ERP**, cómo se probó
y cómo deshacerlo. Se completa al cerrar cada fase.

El plan y las decisiones están en
[`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md), y el porqué de cada
cosa en los ADR-046, 047 y 048 de
[`01_VISION_Y_DECISIONES.md`](01_VISION_Y_DECISIONES.md).

## Resumen

| Fase | Fecha | Commits (`feat/erpnext`) | En nuestra app | En el ERP (`gemmatex-dev`) |
|---|---|---|---|---|
| 0 · Preparar | 2026-09-29 | `ca1bd54`, `7c20921` | Documentos, segundo entorno de dev (8083) | **Se creó** el usuario de integración con su clave |
| 1 · Personas | 2026-09-29 | `d185a4d` | Emparejar personas, datos desde el ERP, candados en la ficha | **Nada.** Solo lectura |
| 1b · Contacto y automático | 2026-09-30 | `eecc7ed` (arreglo) y `feat(erpnext): fase 1b` | Cola de envíos, contacto hacia el ERP, actualización automática | **Nada cambió.** La app ya puede escribir el contacto, pero el ERP rechazó los dos intentos (falta el género) |

**Lo único que existe hoy en el ERP por esta integración** es el usuario
`integracion.asistencia@gemmatex.test` y su clave (fase 0). No se creó ni
cambió ningún empleado, licencia, feriado ni configuración.

### Cómo ver en el ERP lo que hizo la app

- Todo lo que la app hace en el ERP lo hace con el usuario
  `integracion.asistencia@gemmatex.test`: ni un administrador ni otra cuenta.
- Frappe guarda cada cambio de un documento en su historial ("Version"), con
  el usuario que lo hizo. En la ficha del empleado se ve abajo, en la
  actividad.
- Para ver todo junto: la lista **Version** filtrada por
  *Propietario = integracion.asistencia@gemmatex.test*.
- **Verificado el 2026-09-30:** 0 versiones de ese usuario, y 0 empleados,
  marcas, asistencias, licencias, tipos de licencia o listas de feriados
  modificados por él.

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
    contacto…") y en "Envíos al ERP" muestra el motivo. Se completa en el ERP,
    que es el dueño de esos datos.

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
      "Reintentar", y los últimos enviados;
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

## Pendiente

- **Decisiones del usuario:**
  - **Género en el ERP:** sin él, el ERP no acepta el contacto de nadie.
    ¿Lo completa RRHH en el ERP, o lo cargamos en `gemmatex-dev` para
    probar?
  - **Cargos:** ¿el organigrama adopta los cargos del ERP? Difieren en 33 de
    43 personas.
  - Subir la rama `feat/erpnext` y el tag `antes-de-erpnext`.
  - Llevar el arreglo `eecc7ed` a `master`.
- **Fases que siguen** (doc 19, §5): 2 (marcas, desde siempre), 3 (día
  calculado), 4a y 4b (permisos y copia de saldos), 5 (planilla) y 6
  (control).
- **Para las fases 3 y 4, en `gemmatex-dev`:** tipos de licencia en español
  y listas de feriados.
