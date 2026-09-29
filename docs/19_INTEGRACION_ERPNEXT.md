# Integración con ERPNext (RRHH)

> **Estado:** investigación y plan, sin código. Se retoma **cuando se termine el
> frontend y los arreglos pendientes**. Investigado el 2026-09-29 sobre el
> ERPNext instalado en la PC de desarrollo (solo lectura: no se tocó nada).

Objetivo: tener conectadas las dos apps. La asistencia, los permisos y el
organigrama viven acá; ERPNext usa esos datos para la planilla, las ventas y
la contabilidad.

---

## 1. Lo que hay instalado (2026-09-29)

| | |
|---|---|
| Versión | ERPNext **16.36**, Frappe **16.35**, **Frappe HR 16.20** (el módulo de RRHH) |
| Cómo corre | Docker, desde `~/frappe_docker`, compose `pwd.yml`, imagen propia `gemmatex/erpnext-gemmatex:v16`. Backend en el contenedor `erpnext-backend-1`, base MariaDB 11.8 |
| Sitio `frontend` | Default, puerto **8080 abierto a toda la red**. Empresas "Gemmatex" y "Gemmatex (Demo)". Sucursales COCHABAMBA y SANTA CRUZ |
| Sitio `gemmatex-dev` | `127.0.0.1:8090`, solo desde la PC. Empresa GEMMATEX. Tiene la app propia **gemmatex_inventory** |
| App propia | `gemmatex_inventory` 0.1.0: POS, tesorería, precios, compras, ventas, CRM |
| Zona horaria / idioma | America/La_Paz · español (igual que nosotros) |

**El RRHH de ERPNext está vacío en los dos sitios:**
- 0 empleados, 0 asistencia, 0 marcas, 0 permisos, 0 asignaciones de
  vacaciones.
- Sin lista de feriados, sin turnos y sin estructuras salariales. Solo están
  los 4 componentes de sueldo que vienen de fábrica.
- Tipos de licencia de fábrica, en inglés: Leave Without Pay, Privilege
  Leave, Sick Leave, Compensatory Off, Casual Leave.
- Departamentos de fábrica ("Cuentas - GX"…) y cargos de fábrica en inglés.
  No coinciden con el organigrama de 6 áreas.
- Nadie tiene API key todavía. No hay webhooks creados.

**Hoy todo el RRHH vive en nuestra app:** 48 empleados con PIN, organigrama
(ADR-024), permisos con aprobaciones, saldo de vacaciones (ADR-022), marcas y
el motor. Es el mejor momento para decidir quién manda en cada dato, antes de
que se dupliquen.

### La app propia ya usa la ficha del empleado

`gemmatex_inventory` engancha `validate` y `on_update` de **Employee**:
- Campos `custom_gx_*`: sucursal principal, "¿puede vender?", "¿realiza
  cobranza?", montos de referencia, y la baja con motivo, responsable, fecha,
  observaciones y adjuntos.
- **Solo un System Manager** puede cambiar la sucursal, venta, cobranza o el
  usuario del empleado.
- `reports_to` (el jefe) tiene que ser de la misma empresa y no el mismo
  empleado.
- Existe la idea de una "ficha importada incompleta"
  (`custom_gx_worker_pending`).
- Consecuencia: todo lo que cree o actualice empleados por API pasa por estas
  reglas. La integración **no toca los campos `custom_gx_*`**.

### Lo que ofrece para conectarse (verificado en esta versión)

- **API REST:**
  - `/api/resource/{DocType}` para listar, crear, actualizar y anular.
  - `/api/method/{ruta}` para métodos.
  - Autenticación con cabecera `Authorization: token api_key:api_secret`.
- **Webhooks** en eventos de un documento (creado, actualizado, confirmado,
  anulado). Vienen firmados con HMAC-SHA256 en la cabecera
  `X-Frappe-Webhook-Signature`.
- **Marcas:** el método
  `hrms.hr.doctype.employee_checkin.employee_checkin.add_log_based_on_employee_field`
  busca al empleado por `attendance_device_id` (**= nuestro PIN**). Acepta
  `device_id`, `log_type` (IN/OUT), `skip_auto_attendance`, `latitude` y
  `longitude`. La latitud y longitud sirven para la futura app de vendedores.
- **Asistencia (Attendance):** `status` (Present, Absent, Half Day, On Leave,
  Work From Home), `in_time`, `out_time`, `working_hours`, `late_entry`,
  `early_exit`, `shift`, `leave_type`, `leave_application`.
- **Una exigencia de la configuración actual:** "Leave approver mandatory in
  leave application" está activado. Cada permiso que mandemos necesita
  aprobador, o se desactiva esa exigencia.

### Conexión

- **En dev:** desde nuestra API en Docker, ERPNext responde en
  `http://172.17.0.1:8080` (`/api/method/ping` → `pong`).
- **En producción:** nuestra app está en el VPS y ERPNext en una PC detrás del
  router. **El VPS no llega a ERPNext; ERPNext sí llega al VPS.**

---

## 2. Quién manda en cada dato (propuesta)

| Dato | Dueño | Hacia dónde viaja |
|---|---|---|
| Personas, PIN, área, cargo, jefe (organigrama) | **Nuestra app** | Nuestra app → ERPNext |
| Venta, cobranza, sucursal de venta, cuentas (`custom_gx_*`) | **ERPNext** | No se tocan desde nuestra app |
| Bajas con motivo | **ERPNext** (ya tiene el flujo) | ERPNext → nuestra app, por webhook (se desactiva el empleado) |
| Marcas y día calculado (retraso, horas) | **Nuestra app** (el motor) | Nuestra app → ERPNext (Attendance) |
| Permisos y aprobaciones | **Nuestra app** | Aprobados → ERPNext (Leave Application) |
| Saldo de vacaciones | **Nuestra app** (a confirmar) | Nuestra app → ERPNext (Leave Allocation) |
| Feriados | Nuestra app | Nuestra app → ERPNext (Holiday List) |
| Planilla | ERPNext, si la usan | Nuestra app manda horas extra y descuentos (Additional Salary) |

## 3. Correspondencia de datos

| Nuestra app | ERPNext (DocType) | Nota |
|---|---|---|
| `empleado.pin` | `Employee.attendance_device_id` | La clave que une las dos apps |
| Área (6) | `Department` (en la empresa elegida) | Crear las nuestras; las de fábrica no sirven |
| Cargo | `Designation` | Crear en español |
| Sucursal | `Branch` | Tabla de equivalencias (OFICINA_CENTRAL…, COCHABAMBA, SANTA CRUZ) |
| Jefe según el organigrama | `Employee.reports_to` | Misma empresa; nunca el mismo empleado |
| Marcación | `Employee Checkin` | Opcional, como rastro, con `skip_auto_attendance=1` |
| Día calculado | `Attendance` (confirmada) | Una vez confirmada no se edita: si cambia, se anula y se reemplaza |
| Permiso aprobado | `Leave Application` (Approved, confirmada) | Si se cancela acá, se anula allá |
| Tipos de permiso | `Leave Type` | vacacion → Vacación (Privilege), licencia_medica → Baja médica (Sick), permiso_goce → Con goce (nuevo), permiso_sin_goce → Sin goce (Leave Without Pay), a_cuenta_vacacion → a cuenta de Vacación, otro → Otro permiso |
| Saldo de vacaciones | `Leave Allocation` | Al comienzo de cada período |
| Feriados | `Holiday List` (asignada a la empresa) | **Sin ella, los permisos y la asistencia dan error** |
| Horas extra / descuentos | `Additional Salary` | Hace falta que contabilidad arme los componentes |

## 4. Cómo conectarlas

1. **Nuestra app llama a la API de ERPNext (recomendada).**
   - Toda la lógica queda en nuestro producto, se prueba en un solo lugar y
     sirve para venderlo a otros clientes con ERPNext.
   - Como el VPS no llega a la PC, hace falta un **túnel o VPN**: Cloudflare
     Tunnel (ya se usa con los biométricos) con acceso restringido, o
     Tailscale entre el VPS y la PC.
   - Si ERPNext pasa a un servidor accesible, el túnel sobra.
2. **ERPNext le pide los datos a nuestra API.**
   - Un conector en Python, en su app propia o en una nueva, con tareas
     programadas.
   - Funciona detrás del router, pero la lógica queda repartida en dos
     repositorios y hay que publicar una API nuestra con credenciales.
3. **En las dos opciones, los avisos de ERPNext viajan por webhook firmado**
   hacia el VPS (bajas, cambios). Esa dirección ya funciona.

## 5. Plan por fases

Las estimaciones son gruesas.

**Fase 0: decisiones y preparación, sin código** (1–2 días)
- Decidir dónde vive ERPNext en producción y armar la conexión.
- Decidir el sitio real.
- En ERPNext:
  - Crear las 6 áreas, los cargos y las sucursales.
  - Crear la lista de feriados de Bolivia.
  - Renombrar o crear los tipos de licencia.
- Crear un usuario de integración con rol de RRHH (HR Manager), **no**
  System Manager, y su API key.
- Resolver la exigencia de aprobador en los permisos.
- Cerrar o proteger el puerto 8080 abierto a la red.

**Fase 1: el conector en nuestra app** (~1 semana)
- Módulo `integraciones` pensado para varios ERP, con ERPNext como el primero.
- Tabla de vínculos: entidad, id nuestro, `name` en ERPNext, huella y último
  envío. Así no se duplica nada.
- Cola de envíos con reintentos (patrón outbox, como las notificaciones) y
  registro de cada envío.
- Endpoint de webhooks con verificación de firma.
- Pantalla **Configuración → Integraciones**:
  - Dirección y sitio, y credenciales guardadas cifradas.
  - Qué se sincroniza, y "Probar conexión".
  - Última sincronización y errores.

**Fase 2: personas** (~1 semana)
- Carga inicial de los 48 empleados, con el PIN y el jefe según el
  organigrama, sin tocar `custom_gx_*`.
- Después, sincronización continua de altas y cambios.
- Las bajas se hacen en ERPNext y llegan a nuestra app por webhook.

**Fase 3: asistencia** (~1 semana)
- Cada día, el día calculado de cada persona va a ERPNext como Attendance
  confirmada.
- Correcciones: anular y reemplazar.
- Opcional: mandar las marcas como rastro.

**Fase 4: permisos y vacaciones** (1–2 semanas)
- Cada permiso aprobado va a ERPNext como Leave Application aprobada y
  confirmada; si se cancela, se anula allá.
- Los saldos se cargan como Leave Allocation.

**Fase 5: planilla** (~1 semana, solo si la hacen en ERPNext)
- Al cerrar el mes: horas extra, descuentos por retraso y faltas como
  Additional Salary.

**Fase 6: control**
- Conciliación cada noche (cantidades por día, diferencias) y alertas.

## 6. Riesgos

- **Validaciones de `gemmatex_inventory`:** no tocar `custom_gx_*`; el
  usuario de integración no es System Manager.
- **Documentos confirmados** (asistencia, permisos): no se editan; se anulan
  y se reemplazan.
- **Dos empresas en `frontend`:** indicar siempre a cuál van los datos.
- **Sin lista de feriados:** los permisos y la asistencia fallan.
- **Seguridad:**
  - API key guardada cifrada, con permisos mínimos.
  - Túnel con acceso restringido.
  - El puerto 8080 hoy está abierto a toda la red.
- **El motor no cambia:** la integración solo lee sus resultados y los manda.

## 7. Decisiones pendientes (las toma el usuario antes de empezar)

1. **Dónde vive ERPNext en producción:** esta PC, un servidor en la oficina,
   Frappe Cloud o el mismo VPS. De eso depende la conexión.
2. **Sitio real:** `gemmatex-dev` (con la app propia) o `frontend`.
3. **Planilla:** si se hace en ERPNext o solo se guarda la ficha.
4. **Vacaciones:** si el saldo sigue en nuestra app (recomendado).
5. **Opción de conexión:** la 1 (recomendada), la 2 o la 3 de la sección 4.
6. **Modelo de producto:** confirmar "un solo código con el módulo opcional"
   (sección 8) en vez de dos proyectos.
7. **Sitio para desarrollar:** se sugiere `gemmatex-dev` (`127.0.0.1:8090`,
   con la app propia) y no `frontend`, que está abierto a la red.

## 8. Dos modos de venta, un solo código (propuesta 2026-09-29)

El usuario quiere dos versiones: una que funcione **con ERPNext** y otra
**independiente**. La propuesta es que sean **la misma app con un módulo
opcional**, no dos copias del proyecto.

**Por qué no dos copias:**
- Cada arreglo y cada mejora habría que hacerlos dos veces, y en pocos meses
  serían dos productos distintos.
- Se duplican los builds, los despliegues, las pruebas y la documentación.

**Cómo quedaría:**
- **Modo independiente** (el de hoy, por defecto): el módulo está apagado.
  - La app no llama a ERPNext para nada.
  - El menú no cambia.
  - Las tablas del módulo existen, pero quedan vacías.
- **Modo con ERPNext:** en Configuración → Integraciones se cargan la
  dirección, el sitio y las credenciales, y se elige qué se sincroniza. Es la
  misma imagen de Docker; lo decide la configuración de cada instalación.
- **Si ERPNext no responde,** la app sigue marcando y calculando igual, y los
  envíos quedan en cola con reintentos (fase 1).
- **Para vender:** "independiente" es el producto de hoy, y "con ERPNext" un
  complemento que se puede cobrar aparte. El módulo se piensa para varios
  sistemas (`integraciones`), así que más adelante podría sumar otros.
- **Solo tendría sentido separar** si en la versión con ERPNext cambiara quién
  manda. Por ejemplo, si los empleados se crearan en ERPNext o los permisos se
  aprobaran allá. Aun así, se resuelve con un ajuste ("de dónde salen las
  personas: de la app o de ERPNext"), no con otro proyecto.

**Cómo se organiza el trabajo:**
1. **Tag `antes-de-erpnext`** sobre `master` (74177b2): la versión
   independiente tal como quedó el 2026-09-29. Es una foto fija; se puede
   volver o desplegar desde ahí.
2. **Rama `feat/erpnext`** desde `master`, en el worktree
   `ASISTENCIA_BIOMETRICOS-V2-wt`. Mientras tanto, `master` sigue siendo la
   versión independiente, lista para desplegar, y los arreglos urgentes van a
   `master` (y se traen a la rama).
3. **Segundo entorno de dev,** porque la integración agrega tablas
   (migraciones). Si caen en la base de dev de siempre, al volver a `master`
   Prisma pediría resetearla, y **nunca se resetea**.
   - `localhost:8081`: la versión independiente, con su base de siempre
     (proyecto compose `asistencia-v2`).
   - `localhost:8083`: la conectada a ERPNext, con proyecto compose aparte
     (`asistencia-erp`), su propia base (copia de la de dev, en el puerto
     5433) y el receptor apagado, porque el 8000 lo usa el otro entorno.
   - Hace falta un archivo chico de Docker para los puertos
     (`docker/compose.erp.yml`); no toca el resto.
4. **Al terminar el módulo,** se mergea a `master` **apagado por defecto**.
   Los clientes sin ERPNext no notan nada.
