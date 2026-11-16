# Integración con ERPNext (RRHH)

> **Estado (2026-10-03):** decidido, con las **fases 1 a 1e, 2, 3, 4a, 4b, 6,
> 7a y 7b hechas** (ADR-047 a 059). Falta la 5 (planilla) y el resto de la 7
> (préstamos y descuentos).
> - **En producción desde el 2026-10-01,** conectada a
>   `erm-dev.gemmatex.store`, con marcas, días y permisos prendidos.
> - **La 4b está desplegada** (apagada); la 6, la 7a y la 7b están en
>   `master` sin desplegar.
> - El tag `antes-de-erpnext` es la versión de antes.
> - Fase 1: conexión, emparejar personas y datos desde el ERP.
> - Fase 1b: el contacto hacia el ERP, por una cola, y la actualización
>   automática.
> - Fase 2: las marcas al ERP, todo el historial y las nuevas.
> - Fase 3: el día calculado al ERP, como asistencia confirmada.
> - Fase 4a: los permisos aprobados al ERP, como licencias.
> - Fase 4b: el saldo de vacaciones al ERP, como una asignación por persona
>   que las licencias consumen.
> - Fase 6: el control de cada noche, que compara la app con el ERP y avisa.
> - Fase 7a: el finiquito estimado, la base del tope de adelantos y
>   préstamos (ADR-058).
> - Fase 7b: los adelantos de sueldo. Los pide la persona, los ven RRHH y el
>   admin, los aprueba RRHH y van al ERP para que Finanzas los pague
>   (ADR-059).
> - Fase 1e: lo sensible (carnet, sueldo, banco y otros datos personales)
>   queda solo en el ERP; el sueldo se lee al momento y lo ven la persona y
>   el admin; los documentos, solo "tiene / no tiene" (ADR-055).
>
> Las decisiones están en §0 y el análisis con datos reales en §9, que
> corrigen partes de §1 a §7.
> - **Qué se cambió en cada fase, en la app y en el ERP, y cómo deshacerlo:**
>   [`22_BITACORA_ERPNEXT.md`](22_BITACORA_ERPNEXT.md).
> - **Qué hay que repetir en producción y por qué:**
>   [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).
> - **La guía corta (cómo funciona, qué datos usa y cómo conectarla):**
>   [`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md).

Objetivo: tener conectadas las dos apps. La asistencia, los permisos y el
organigrama viven acá; ERPNext usa esos datos para la planilla, las ventas y
la contabilidad.

## 0. Decisiones (2026-09-29)

Las tomó el usuario después de revisar los datos reales de los dos lados (§9).

| # | Tema | Decisión |
|---|---|---|
| 1 | Producto | **Una sola app con el módulo ERPNext opcional**, apagado por defecto. Es el mismo repositorio, sin clon ni proyecto aparte (§8) |
| 2 | Datos de la persona | **Manda el ERP:** nombre completo, cargo, fecha de ingreso y baja. "Todo lo del ERP es el real". El cargo también mueve el organigrama (ADR-052, 2026-09-30) |
| 3 | Asistencia | **Manda nuestra app:** PIN, sucursal, horario, organigrama y jefe, marcas y el cálculo del día |
| 4 | Usuarios (cuentas para entrar) | **No se sincronizan.** Cada sistema maneja las suyas |
| 5 | Marcas | Van al ERP **solo como registro** (Employee Checkin con `skip_auto_attendance`), con el código `HR-EMP` y no con el PIN. **Desde siempre** (todo el historial) |
| 6 | Día calculado | Lo calcula **nuestro motor** |
| 7 | Permisos | El flujo sigue en nuestra app. **Solo los aprobados** viajan al ERP como Leave Application |
| 8 | Licencia médica y "otro" | **Con goce** |
| 9 | Saldo de vacaciones | Lo calcula **nuestra app** (ley boliviana, ADR-022), con la fecha de ingreso del ERP. El ERP registra las vacaciones aprobadas; la copia de saldos se decide después (§5, fase 4b) |
| 10 | Compañía | En `gemmatex-dev` es "GEMMATEX (Demo)", que es de desarrollo: la compañía tiene que ser **configurable** |
| 11 | Sitio de pruebas | `gemmatex-dev` (`127.0.0.1:8090`). Se puede usar para probar: crear tipos de licencia, feriados y un usuario de integración |
| 12 | Producción | **Todavía no hay producción:** no hay saldos viejos que cuidar |

**Quedan abiertas** (no bloquean empezar):
- dónde vivirá ERPNext en producción, y con eso la forma de conexión (§4);
- si la planilla se hace en ERPNext (fase 5);
- la copia de saldos en el ERP (fase 4b).

---

## 1. Lo que hay instalado (2026-09-29)

| | |
|---|---|
| Versión | ERPNext **16.36**, Frappe **16.35**, **Frappe HR 16.20** (el módulo de RRHH) |
| Cómo corre | Docker, desde `~/frappe_docker`, compose `pwd.yml`, imagen propia `gemmatex/erpnext-gemmatex:v16`. Backend en el contenedor `erpnext-backend-1`, base MariaDB 11.8 |
| Sitio `frontend` | Default, puerto **8080 abierto a toda la red**. Empresas "Gemmatex" y "Gemmatex (Demo)". Sucursales COCHABAMBA y SANTA CRUZ |
| Sitio `gemmatex-dev` | `127.0.0.1:8090`, solo desde la PC. Empresas GEMMATEX y **GEMMATEX (Demo)** (la de los empleados). Tiene la app propia **gemmatex_inventory** |
| App propia | `gemmatex_inventory` 0.1.0: POS, tesorería, precios, compras, ventas, CRM |
| Zona horaria / idioma | America/La_Paz · español (igual que nosotros) |

> **Corrección (2026-09-29, tarde):** esto decía que el RRHH estaba vacío
> en los dos sitios. **En `gemmatex-dev` no es así:** tiene 56 empleados (48
> activos), cargados el 21 y 22/09. Ver §9. Lo que sigue vale para
> `frontend` y para todo lo que no son empleados.

**El RRHH de ERPNext, fuera de los empleados, está vacío:**
- 0 asistencia, 0 marcas, 0 permisos y 0 asignaciones de vacaciones.
- Sin lista de feriados, sin turnos y sin estructuras salariales. Solo están
  los 4 componentes de sueldo que vienen de fábrica.
- Tipos de licencia de fábrica, en inglés: Leave Without Pay, Privilege
  Leave, Sick Leave, Compensatory Off, Casual Leave.
- Departamentos de fábrica ("Cuentas - GX"…) y cargos de fábrica en inglés.
  No coinciden con el organigrama de 6 áreas.
- Nadie tiene API key todavía. No hay webhooks creados.

**Nuestra app tiene** 47 empleados activos con PIN, el organigrama (ADR-024),
los permisos con aprobaciones, el saldo de vacaciones (ADR-022), las marcas y
el motor. Quién manda en cada dato quedó decidido en §0 y §2.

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

## 2. Quién manda en cada dato (decidido 2026-09-29)

| Dato | Dueño | Hacia dónde viaja |
|---|---|---|
| Nombre completo, cargo, fecha de ingreso, estado y baja | **ERPNext** | ERPNext → nuestra app (la ficha toma esos datos) |
| Venta, cobranza, sucursal de venta, aportes, salario (`custom_gx_*`) | **ERPNext** | No se tocan desde nuestra app. El sueldo y los aportes se leen al momento, sin guardarlos (ADR-055) |
| Carnet, género, estado civil, correo personal, dirección, contrato, banco | **ERPNext** | Con la integración, solo allá: la app no los guarda (ADR-055) |
| Documentos del expediente (`custom_gx_kardex`) | **ERPNext** | La app lee solo si tiene o no cada uno (ADR-055) |
| PIN y enrolamiento, sucursal, horario, organigrama y jefe | **Nuestra app** | No viajan (el jefe podría ir a `reports_to` más adelante) |
| Vínculo persona ↔ empleado del ERP | **Nuestra app** (tabla de vínculos) | No viaja: el ERP no se toca para esto |
| Marcas | **Nuestra app** | → ERPNext como registro (Employee Checkin, sin calcular) |
| Día calculado (asistencia, retraso, horas) | **Nuestra app** (el motor) | → ERPNext (Attendance), salteando los días con licencia |
| Permisos y aprobaciones | **Nuestra app** | Solo los aprobados → ERPNext (Leave Application) |
| Saldo de vacaciones | **Nuestra app** (ley boliviana) | Copia opcional → ERPNext (fase 4b) |
| Feriados | **Nuestra app** | → ERPNext (Holiday List) |
| Usuarios (cuentas) | Cada sistema los suyos | No viajan |
| Planilla | ERPNext, si la usan | Nuestra app manda horas extra y descuentos (Additional Salary) |

## 3. Correspondencia de datos

| Nuestra app | ERPNext (DocType) | Nota |
|---|---|---|
| Ficha de empleado (sucursal + PIN) | `Employee` (`name` = `HR-EMP-00001`) | **Por el vínculo, no por el PIN**: el PIN se repite entre sucursales y una persona puede tener varias fichas (§9.2). `attendance_device_id` queda vacío (o "LPZ-19", solo informativo) |
| Nombre, cargo, fecha de ingreso | `employee_name`, `designation`, `date_of_joining` | Del ERP a nuestra ficha |
| Estado y baja | `status`, `relieving_date`, `custom_gx_termination_*` | Del ERP: la baja desactiva la ficha acá |
| Sucursal | `custom_gx_area` (LPZ-…, SUC-SCZ, EA-CEIBO…) | Sirve para desempatar al emparejar; `Branch` está vacío |
| Área (6) | `Department` | Vacío en el ERP; no se manda por ahora |
| Marcación | `Employee Checkin` | `employee` = HR-EMP, `time` en hora de La Paz, `device_id` = equipo y sucursal, `skip_auto_attendance = 1`. El ERP rechaza la misma marca dos veces |
| Día calculado | `Attendance` (confirmada) | No se manda en días con licencia: la licencia crea la suya. Una vez confirmada no se edita: se anula y se reemplaza |
| Permiso aprobado | `Leave Application` (Approved, confirmada) | Una corrección de RRHH anula y rehace. Lo pendiente, rechazado o cancelado no viaja |
| Tipos de permiso | `Leave Type` (crear en español) | Vacación y a cuenta → **Vacación**; con goce → Permiso con goce; sin goce → **Permiso sin goce** (`is_lwp`); licencia médica → Licencia médica (con goce); otro → Otro permiso (con goce). Los con goce y Vacación permiten saldo negativo, porque el saldo lo lleva nuestra app |
| Medio día | `half_day` + `half_day_date` | |
| Feriados y días libres | `Holiday List` | "Lunes a sábado" (domingos libres, casi todos) y "Lunes a viernes" (sábados y domingos libres), más los feriados de nuestra app |
| Saldo de vacaciones | `Leave Allocation` y `Leave Adjustment` | Solo si se hace la copia (fase 4b) |
| Horas extra / descuentos | `Additional Salary` | Fase 5, si la planilla va en ERPNext |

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

## 5. Plan por fases (revisado 2026-09-29)

Las estimaciones son gruesas. Cada fase termina con un merge a `master` con el
módulo **apagado** (§8).

**Fase 0: preparar el ERP de desarrollo** (1 día, en `gemmatex-dev`)
- **Tipos de licencia en español:** Vacación, Permiso con goce, Permiso sin
  goce, Licencia médica y Otro permiso (§3).
- **Listas de feriados:** "Lunes a sábado" y "Lunes a viernes", con los
  feriados de nuestra app, asignadas a la compañía.
- **Usuario de integración:** con rol HR Manager (**no** System Manager) y su
  API key. El aprobador de las licencias es ese usuario.
- **Segundo entorno de dev** en `localhost:8083` (§8).

**Fase 1: conector y personas** (hecha, ADR-047)
- **Módulo `integraciones`:**
  - la dirección y la clave van en variables del servidor, no en la base; la
    compañía se elige en la pantalla;
  - "Probar conexión";
  - la cola de envíos con reintentos llegó en la fase 1b, con la primera
    escritura.
- **Tabla de vínculos** ficha ↔ `HR-EMP-…` y pantalla **Emparejar personas**:
  - propuestas por nombre, desempatadas por sucursal (`custom_gx_area`);
  - RRHH confirma cada una;
  - varias fichas pueden ir a una misma persona.
- **Datos de la persona desde el ERP:** nombre completo, cargo, fecha de
  ingreso y baja. Al cambiar la fecha de ingreso cambia el saldo de
  vacaciones, que se recalcula solo.

**Fase 1e: lo sensible queda en el ERP** (hecha, ADR-055)
- **La app guarda** solo lo que necesita para la asistencia y el
  organigrama.
- **El sueldo y los aportes** se leen del ERP al momento y no se guardan. Los
  ven la persona y el admin.
- **Los documentos:** "tiene / no tiene" de cada requisito del kardex del
  ERP.
- **Solo en el ERP:** carnet, género, estado civil, correo personal,
  dirección, contrato, salario y banco. "Aplicar" los borra de la app
  solo si el ERP ya los tiene. Si no, se quedan guardados (sin mostrarse)
  hasta que RRHH los cargue allá.

**Fase 1d: sueldo, aportes y otros datos del ERP en la ficha** (hecha,
ADR-053; cambiada por la 1e: ya no se copian)
- **Qué se trae:** salario, bono, los 6 aportes con su porcentaje y si
  aplican, y el resto de la ficha del ERP (sucursal principal, ventas,
  teléfonos, SIP, observaciones, baja).
- **Cómo se muestra:** ordenado en la ficha, solo para ver, con los montos
  calculados como en el ERP.

**Fase 1c: el cargo del ERP** (hecha, ADR-052)
- **El cargo del ERP es el real:** se aplica como el resto de los datos y
  mueve el organigrama (área y roles).
- **Queda con candado:** en la ficha, en el organigrama y en Cargos.
- **Si no está en el catálogo,** se avisa y no se aplica.

**Fase 1b: el contacto hacia el ERP y la actualización automática** (hecha,
ADR-048)
- **Cola de envíos** (`erp_envio`): lo que la app escribe en el ERP sale por
  ahí, con reintentos. Se ve en Configuración → Integraciones → "Envíos del
  contacto".
- **El contacto** que se edita en la app (Mi perfil o RRHH) va al empleado
  del ERP. Son 7 campos, solo los distintos, y nunca se borra nada allá.
- **La vista previa muestra los dos sentidos:** lo que viene del ERP y lo que
  "Va al ERP".
- **Actualización automática opcional:** al arrancar y cada 15 minutos, sin
  cargos ni contacto hacia el ERP.
- **Bloqueo encontrado:** el ERP exige el género para guardar un empleado, y
  los 56 de `gemmatex-dev` no lo tienen. Hasta que RRHH lo complete allá, el
  ERP rechaza el contacto (§6).

**Fase 2: marcas** (hecha, ADR-049)
- **Todo el historial** de las fichas emparejadas, en tandas de 100 y sin
  duplicar. En dev fueron 26 062 marcas en unos 4 minutos.
- Después, cada marca nueva, en menos de un minuto. Las manuales también
  van, y las que se borran en la app se sacan del ERP.
- **Si una ficha cambia de persona,** sus marcas se mueven: se sacan de la
  anterior y se mandan a la nueva.
- Es una casilla aparte en Integraciones, con el avance y los errores.

**Fase 3: asistencia** (hecha, ADR-050)
- **El día calculado de cada persona** va como Attendance confirmada: Present
  (con entrada, salida, horas, retraso y salida temprana) o Absent.
- **No van:** los días con permiso aprobado (los marca la licencia en la
  fase 4), el descanso y los feriados sin marcas, y lo anterior al ingreso en
  el ERP.
- **Desde y hasta:** desde la primera marca de cada ficha, hasta ayer, y
  nunca después del día anterior a la última marca recibida.
- **Correcciones:** un día que cambia se anula y se reemplaza; uno que ya no
  va, se anula.
- **Pendiente:** un equipo sin conexión deja días sin marcas que el motor
  cuenta como faltas, en la app y en el ERP. Hay que recuperar esas marcas o
  cargar los permisos (en dev, LLOJETA en enero de 2026).

**Fase 3b: control diario** (hecha, ADR-107, contrato E8)
- **El día de cada persona con todas sus marcas** va a RR.HH. → Asistencia →
  Control diario del ERP: horario, cada marca con su momento, equipo o celular
  (ubicación, alertas, comentario y revisión), atrasos, horas, y si el día es
  una compensación. Van también descanso, feriado y permiso.
- **Desde y hasta:** del primer día del mes anterior hasta ayer; lo de antes
  queda como se mandó. Lo que cambia se manda de nuevo y lo que ya no va sale
  en `removed`.
- **Interruptor propio** en Integraciones → Control diario, apagado de fábrica.

**Fase 4: permisos y vacaciones**
- **4a (hecha, ADR-051):**
  - **Cada permiso aprobado** va como Leave Application aprobada, con uno de
    los 5 tipos de licencia en español. Una corrección o anulación anula la
    licencia y la rehace.
  - **La app prepara el ERP sola:** tipos, listas de feriados por año con los
    feriados de la app, y las asignaciones.
  - **Antes de mandar** anula las asistencias de la fase 3 en esos días.
  - **No va** el permiso que cae entero en días libres o feriados.
- **4b (hecha, ADR-056): el saldo como cuenta corriente.**
  - **El ERP no calcula nada.** No soporta la ley boliviana (15, 20 o 30
    días según la antigüedad, gestiones por aniversario de ingreso, medias
    jornadas).
  - **Cada persona del ERP tiene UNA asignación de "Vacación"** (Leave
    Allocation), desde su fecha de ingreso hasta 2099-12-31, con los días
    ganados más los ajustes de RRHH.
  - **Las licencias de la 4a la consumen,** así el saldo del ERP es el de la
    app.
  - **Se actualiza sola** al cumplir otro año o cuando RRHH carga un ajuste:
    se cambian los días de la misma asignación.
  - **Por qué una sola:** el ERP no deja dos asignaciones del mismo tipo que
    se pisen, ni más de un ajuste (Leave Adjustment) por asignación. Sí deja
    cambiar los días de una asignación ya confirmada.
  - **"Comparar saldos"** lee el saldo del ERP persona por persona y lo pone
    al lado del de la app.

**Fase 5: planilla** (solo la parte del ERP depende de que la hagan en
ERPNext)
- **La regla es el reglamento interno, artículo 45** ("Faltas leves con
  sanción económica"):
  - **Atrasos:** cuentan los minutos posteriores a los 5 de tolerancia,
    acumulados en el mes. La app ya los cuenta así, y producción tiene 5
    minutos de tolerancia.

    | Minutos de atraso en el mes | Sanción en días de haber |
    |---|---|
    | 1 a 30 | Sin sanción |
    | 31 a 45 | Medio día |
    | 46 a 60 | 1 día |
    | 61 a 90 | 2 días |
    | 91 a 120 | 3 días |
    | 121 o más | 4 días |

  - **Inasistencia:** no ir todo el día sin justificar, o marcar más de 30
    minutos tarde sin justificar.
  - **Ausencia en el puesto:** irse sin justificar después de marcar.
  - **Escala de inasistencia y ausencia:** medio día da 1 día de sanción; un
    día da 2. La sanción ya incluye el día no trabajado.
  - **Se comunican por memorándum** del Jefe de Gestión del Talento Humano.
- **Hecha el 2026-10-05 (ADR-061):** la pantalla Descuentos del mes y el
  envío a la planilla del ERP.
  - **Lo que confirmó el usuario:** el regreso tarde del almuerzo no cuenta
    ("No, solo la entrada"). Más de 30 minutos tarde es medio día de
    inasistencia y no suma además como atraso. Justifica un permiso
    aprobado, y un día de haber es el sueldo ÷ 30.
  - **En la app:** por persona, los minutos de atraso, las inasistencias,
    los días de sanción, el detalle día por día y el ajuste de RRHH con su
    motivo (la ausencia en el puesto se carga así).
  - **Hacia el ERP:** un Salario Adicional (Additional Salary) por persona y
    concepto ("Descuento por atrasos", "Descuento por inasistencias" y
    "Adelanto de sueldo"), días × (sueldo ÷ 30), con el sueldo leído al
    mandar.
  - **Con la Planilla del mes de `gemmatex_inventory`** (instalada en
    `gemmatex-dev` el 2026-10-05), el orden es:
    1. RRHH guarda la planilla del mes en Nómina, que crea la asignación
       salarial;
    2. la app manda;
    3. RRHH confirma.

    A una boleta confirmada no entra nada.
  - **Falta decidir:**
    - la base del día: el básico más el bono de la ficha (lo que usa hoy la
      app) o el total ganado de la planilla, que calcula su propio bono;
    - que la planilla reste sola los días sin goce. Hoy paga 30 y RRHH los
      resta a mano;
    - darle a HR Manager "Cancelar" en Salario Adicional, para corregir
      después de mandar.

**Fase 6: control** (hecha, ADR-057)
- **Cada noche desde las 3, y con "Revisar ahora":** compara la app con lo que
  hay de verdad en el ERP. Marcas y días en total y día por día (14 días),
  licencias, saldos de vacaciones, y lo que quedó en espera o con error.
- **Avisa a los admin en la campana** si algo no coincide. No corrige nada.

**Fase 7: adelantos de sueldo, préstamos y finiquito** (decidido el
2026-10-02; contabilidad tiene que validar los cálculos)

- **Lo que decidió el usuario:**
  - es un **adelanto de sueldo**: se paga antes una parte y se descuenta en la
    planilla;
  - **lo aprueba RRHH, Finanzas paga, y todo queda registrado;**
  - **la planilla se va a hacer en el ERP;**
  - **el tope:** "3 sueldos… veamos el finiquito y los descuentos con la
    realidad boliviana… para que la empresa no pueda perder".
- **Cómo lo lleva el ERP** (revisado en `gemmatex-dev` y `erm-dev`):
  - **adelanto:** el documento "Adelanto de empleado" (Employee Advance)
    registra la deuda en la cuenta "1610 - Avances de Empleado". Finanzas lo
    paga con un pago (Payment Entry) y pasa a "pagado". Se descuenta del
    sueldo con un pago adicional (Additional Salary) que el ERP arma solo
    (`create_return_through_additional_salary`);
  - **préstamo:** el ERP 16 no lo trae (está en la app aparte "Lending", no
    instalada). Se arma sin instalar nada: el mismo Employee Advance, y una
    cuota por mes como Additional Salary ligado a él (ADR-062; se descartó
    el recurrente, que la app no podría cortar);
  - **no guarda quién aprobó:** el adelanto no tiene campo de aprobador y no
    hay flujos de aprobación configurados;
  - **el módulo de tesorería de Gemmatex** son traspasos entre cajas, no
    pagos a personas.
- **El flujo de un adelanto:**

  | Paso | Dónde | Qué queda registrado |
  |---|---|---|
  | 1. La persona lo pide (monto y motivo) | App | La solicitud |
  | 2. RRHH aprueba o rechaza | App, como los permisos | Quién y cuándo, en la auditoría |
  | 3. Aprobado, la app crea el adelanto en el ERP, marcado "descontar del sueldo", con quién lo aprobó | ERP | La deuda (cuenta 1610) |
  | 4. Finanzas lo paga desde el ERP | ERP | El pago y el movimiento de caja o banco |
  | 5. La app lee el estado | App | Pedido, aprobado, pagado, descontado |
  | 6. En la planilla del mes se descuenta | ERP | El descuento en la boleta, ligado al adelanto |

  **El préstamo** sigue el mismo camino, con un plan de cuotas, y se
  descuenta una cuota fija por mes.
- **El tope, para que la empresa nunca pierda:** lo que una persona debe
  nunca pasa de lo que la empresa le tendría que pagar si renuncia hoy. Así,
  si se va, la deuda se descuenta de su finiquito.
  - **Puede pedir** = el menor entre **3 sueldos** y su **finiquito
    estimado**, menos **lo que ya debe** (adelantos sin descontar y lo que le
    falta del préstamo).
  - **Finiquito estimado** (el peor caso para la empresa es la renuncia; el
    desahucio, 3 sueldos, solo va en un despido y no entra):

    | Concepto | Cómo se calcula (a validar) |
    |---|---|
    | Indemnización | Un sueldo por año trabajado; los meses en doceavos y los días en 360 avos. Desde los 90 días, también en un retiro voluntario |
    | Aguinaldo proporcional | Sueldo × meses trabajados del año ÷ 12, si trabajó más de 3 meses en el año |
    | Vacaciones | Las que le corresponden y no tomó, más las duodécimas de la gestión en curso (las calcula la app), × sueldo ÷ 30. Si tomó de más, resta |
    | Sueldo del mes | Los días trabajados del mes × sueldo ÷ 30, menos los aportes del trabajador |

    - **"Sueldo"** es el total ganado: básico más bono de antigüedad, leído
      del ERP en el momento, sin guardarlo.
    - **Mientras el ERP no tenga planilla,** se usa el total ganado actual,
      no el promedio de los últimos 3 meses.
  - **Quién lo ve:** el finiquito y el tope salen del sueldo. Los ven la
    persona (el suyo) y el admin. RRHH ve solo "dentro del límite" o "pasa el
    límite", y la deuda de la persona.
- **Orden:**
  1. **Finiquito estimado** (hecho, ADR-058): al principio lo ve solo el
     admin. Con una casilla se muestra a cada persona el suyo, cuando
     contabilidad valide el cálculo;
  2. **adelantos** (hecho, ADR-059). Lo que se decidió el 2026-10-03:
     - lo ven solo RRHH y el admin, y lo aprueba RRHH;
     - el sueldo de los 3 sueldos es el promedio de las últimas 3 boletas.
       El ERP todavía no tiene boletas, así que hoy es el sueldo actual;
     - se puede pedir desde los 90 días de trabajo;
     - la cuenta contable es la de la compañía del ERP. La elige
       contabilidad, y tiene que ser "por cobrar" (doc 23, fase 7b);
  3. **préstamos** (hecho, ADR-062): un adelanto en hasta 12 cuotas
     mensuales. Cada mes, Descuentos del mes manda la cuota que toca, en vez
     de un Salario Adicional recurrente, que no se podría cortar desde la
     app;
  4. **descuentos del mes** (hecho, ADR-061: sanciones, adelantos y cuotas);
  5. **todo a la boleta del ERP**, cuando contabilidad configure la planilla.
- **Hace falta en el ERP:**
  - el rol "Expense Approver" en el usuario de integración, para crear y
    confirmar adelantos;
  - que contabilidad configure la planilla: estructuras salariales y los
    conceptos "Adelanto de sueldo", "Cuota de préstamo" y "Descuento por
    atrasos".
- **Los datos que hacen falta y qué hay en el ERP** (revisado el 2026-10-05
  en producción, solo lectura, contando personas, sin leer montos):

  | Dato | Para qué | De dónde lo lee la app | En producción (48 activos) |
  |---|---|---|---|
  | Fecha de ingreso | Antigüedad, indemnización, aguinaldo, vacaciones | `date_of_joining` (se trae a la ficha) | 47 |
  | Salario básico | La base de todo | `custom_gx_basic_salary`, al momento | **0** |
  | Bono de antigüedad | Total ganado | `custom_gx_seniority_bonus`, al momento | **0** |
  | Aportes del trabajador | Sueldo del mes líquido, capacidad de pago del préstamo | `custom_gx_*_enabled` y `_rate`, al momento | Tasas sí; marcados **0** |
  | Total ganado de las 3 últimas boletas | Promedio para el finiquito y el tope | Salary Slip, al momento | **No hay boletas** |
  | Historial de pagos | Lo que cobró cada mes, sus descuentos y el líquido | Salary Slip, al momento (Sueldo y aportes → Historial de pagos) | **No hay boletas** |
  | Vacaciones pendientes y duodécimas | Finiquito | La app | Sí |
  | Adelantos que debe | Tope y descuento del finiquito | La app, con el estado del ERP | Sí |
  | Fecha de salida | Finiquito de una baja | `relieving_date` | 8 de 8 bajas |
  | Motivo de la baja | El desahucio va solo en un despido | `custom_gx_termination_reason` (Despido, Renuncia, Fin de contrato, Jubilación, Abandono) | 8 de 8 bajas; la app todavía no lo lee |
  | Cuotas de préstamos vigentes | Que el descuento del mes no pase el límite | Additional Salary recurrente | No hay |

  - **El usuario de integración puede leer todos esos campos:** vienen,
    pero en 0. El que bloquea es que **RRHH cargue en el ERP el salario
    básico, el bono de antigüedad y los aportes de cada persona**. Hasta
    entonces, en producción nadie puede pedir un adelanto ("no hay sueldo
    cargado en el ERP"), y el finiquito sale en cero.
  - **El historial de pagos no existe todavía:** el ERP no tiene planilla,
    boletas ni estructuras salariales. Los pagos de la contabilidad (Journal
    Entry, Payment Entry) no los puede leer el usuario de integración, y no
    hace falta: cuando contabilidad haga la planilla en el ERP, las boletas
    aparecen solas en la app.
- **Lo que tiene que confirmar contabilidad antes de usarlo:**
  - el cálculo del finiquito (promedio de 3 meses, qué entra en el total
    ganado, aportes);
  - **cuánto se puede descontar por mes** según la ley boliviana;
  - si hace falta una autorización firmada del trabajador para los
    descuentos.

### Fase 8 · Los ajustes de asistencia se configuran en el ERP (ADR-116, 2026-11-15)

Es la única parte donde **la app lee una configuración** del ERP y el ERP no escribe.

- **Lee:** `GET /api/method/gemmatex_inventory.rrhh.attendance_schedules.integration_settings?known_version=<v>`
  (rol HR Manager). Sin cambios responde `{version, unchanged: true}`.
- **Acusa:** `POST …attendance_schedules.integration_settings_applied {version, ok, detail}`.
- **Trae:** `schedules` (7 días, bloques `start`/`end`), `employees` (`periods` ya
  resueltos por persona, `exempt_periods`, `hour_bank` con `status`), `tolerance` y
  `rules` (listas con `from`), `holidays` (con `units`).
- **En la app:** `ErpAjustesService` (cada 5 minutos y "Traer ahora"), la copia en
  `ajuste`, `turnoDelDia` y `reglasDelDia` de `ReportesService`, los descuentos y las
  pantallas de solo lectura. Casilla `ajustes` de la integración.
- **Probado** con un ERP simulado contra la base de dev (2026-11-16): lo anterior al
  primer tramo no cambia, feriado de una unidad, confianza, banco de horas, respuesta mal
  formada, ERP caído y vuelta atrás apagando la casilla.

### Fase 9 · Reglas de las solicitudes y documentos desde el ERP (ADR-117, 2026-11-16)

Va en la misma consulta de la fase 8, con partes opcionales: sin ellas nada cambia.

- **`employees[].area`:** el área de la persona en el organigrama del ERP (los 7 nombres
  de la app), o null.
- **`request_rules`:** `{vacation[], advance_and_loan[], overtime[]}`; cada elemento lleva
  `from` y los nombres de campo de la app (`diasAnticipacion`, `anticipo.diaDesde`,
  `prestamo.cuotasMaximas`, `recargoDescanso`…). En `overtime`, `diasMes`, `horasDia`,
  `recargoExtra` y `max_month_hours` salen de la planilla del ERP. En
  `advance_and_loan`, `bloqueados[]` = `{employee, motivo}`.
- **`documents[]`:** `{id, code, title, description, category, version, issued, order,
  archived, audience: {roles[], designations[], units[], areas[]}, file: {name, size,
  sha256, mime}, modified}`. Solo viajan los que alguna vez se publicaron.
- **Archivo:** `GET /api/method/gemmatex_inventory.rrhh.company_documents.integration_file?id=<id>`,
  con la misma llave; devuelve el PDF de un documento publicado.
- **En la app:** `leerAjustesErp` e `indiceAjustesErp` (reglas por fecha),
  `ErpDocumentosService` (copia de los PDF en cada consulta que sale bien),
  `reglasDesdeErp`, `documentosDesdeErp` y sus guardas en `ajustes-copia.ts`;
  `VacacionesService.configVista`, `ReglasFinanzasService.obtenerConOrigen`,
  `HorasExtraService.reglasPorDia` y `DocumentosService` (origen y audiencia por unidad).
- **Probado** (2026-11-16) con un ERP simulado contra la base de dev: ERP sin estas
  partes, reglas con versión futura, bloqueados, tope del mes, documentos con audiencia
  por unidad, rol y área, archivo que no coincide, que no es PDF y área desconocida,
  reintento de pendientes, archivo que cambia, archivado, ERP caído, regla fuera de rango
  y vuelta atrás apagando la casilla. Y con la salida real del ERP de pruebas (versión
  1566715a04c296e7) leída desde un archivo. La llamada con la llave real sigue pendiente
  de las llaves nuevas de 8083.

### Fase 10 · El ERP lee la app con una llave (ADR-118, 2026-11-16)

Es el otro sentido: lo que el ERP consulta de la app (`rrhh/attendance_bridge.py`).

- **Cabecera:** `Authorization: token <clave>:<secreto>` en cada pedido. Sin login.
- **Base:** `/api/v1/integracion/`. Las rutas se llaman como las de la web
  (`reportes`, `empleados`, `permisos/historial`, `adelantos`, `vacaciones`,
  `vacaciones/previa`, `marcas-fuera/:id`, `marcas-fuera/:id/foto`,
  `horarios/semanales`, `config/feriados`) más `estado`.
- **Respuestas:** 401 sin llave o con una que no vale (no dice por qué), 403 si a la
  llave le falta el alcance, 429 con `Retry-After` al pasar el límite, 404 para lo
  que no sea `GET` (no existe ninguna ruta que escriba).
- **En la app:** `llave-app.ts` del dominio (cabecera, alcances, `recortar`, límite),
  `LlavesService`, `LlaveGuard`, `LecturaController` y `LlavesController` en
  `apps/api/src/integraciones`; en la web, `llaves-integracion.ts`.
- **En el ERP:** dos campos nuevos en «Gemmatex Data Settings» (clave y secreto, este
  como Password) y, en `_http`, la cabecera en lugar del login con cookie.
- **Paso a paso en desarrollo y prueba completa:**
  [`34_GUIA_LLAVE_DE_INTEGRACION.md`](34_GUIA_LLAVE_DE_INTEGRACION.md).

### Fase 11 · Los permisos de cada rol desde el ERP (ADR-119, 2026-11-16)

Un bloque opcional más en la copia de ajustes (`integration_settings`).

- **Qué manda el ERP:** `app_permissions`, con `roles` (por `trabajador`, `jefe_area`,
  `rrhh`, `admin`) y `employees` (por código de empleado), cada uno con
  `{ "<clave>": true|false }` y solo lo que difiere de fábrica. `null` o ausente = rigen
  los permisos de la app. Cambiar un permiso sube la `version`, como todo lo demás.
- **Qué puede definir:** Personal, Equipo y Toda la empresa. El grupo Sistema y lo que
  tiene candado se quedan en la app aunque vengan.
- **El catálogo:** el ERP lo lee de `GET /api/v1/integracion/permisos/catalogo` con su
  llave (Fase 10) y guarda la última copia.
- **Antes de encender:** el ERP trae lo que la app tiene hoy con
  `GET /api/v1/integracion/permisos/actual` (misma forma del bloque), para que nadie gane
  ni pierda nada ese día.
- **Marcar fuera de la oficina** se cambia en los dos lados. Desde la app, con el ERP
  rigiendo, se guarda en el ERP con
  `rrhh.app_permissions.integration_set_app_permission` (`employee`, `key`, `value`
  sí/no o `null` para volver a lo de su rol, `by`); el ERP responde `ok`, `changed` y
  la `version` nueva. Si el ERP no responde, no cambia nada.
- **En la app:** Configuración → Permisos muestra lo que rige, con esas filas de solo
  lectura y el aviso; Configuración → Integraciones dice si los permisos vienen del ERP.
- **En el ERP:** RRHH › Configuración › «Permisos de la app de asistencia»: el
  interruptor, la matriz permiso × rol, las excepciones por persona y su historial. Lo
  construye la sesión que lleva `integration_settings` cuando el usuario lo apruebe allá.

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
- **Licencias y asistencia:** al aprobar una licencia, el ERP crea la
  asistencia de esos días, y la rechaza si ya hay "Presente". Por eso la
  licencia va antes que el día calculado, y nunca se manda "Presente" en un
  día con licencia.
- **Fecha de ingreso del ERP:** cambia el saldo de vacaciones (en dev, de
  4480 a 850 días ganados, §9.4). Sin producción todavía no hay saldos que
  cuidar, pero RRHH tiene que verlo al cargar.
- **Historial de marcas:** unas 30 000 en dev. Van en tandas, con registro de
  lo enviado, para poder retomar.
- **Datos obligatorios del ERP (encontrado en la fase 1b):**
  - Frappe HR exige género, fecha de nacimiento y fecha de ingreso para
    guardar un empleado.
  - En `gemmatex-dev` faltan el género en los 56 y la fecha de nacimiento o
    de ingreso en 8.
  - Mientras falten, el ERP rechaza **cualquier cambio** en ese empleado,
    como el contacto que manda la app. Crear marcas o licencias no guarda la
    ficha del empleado, así que en principio no las frena (se confirma en la
    fase 2).
  - Se completa en el ERP, que es el dueño de esos datos.

## 7. Decisiones

Las tomadas están en §0. Quedan abiertas:
1. **Dónde vive ERPNext en producción:** esta PC, un servidor en la oficina,
   Frappe Cloud o el mismo VPS. De eso depende la forma de conexión (§4; la
   recomendada es la 1).
2. **Planilla:** si se hace en ERPNext (fase 5) o solo se guarda la ficha.
3. **Copia de saldos de vacaciones en el ERP** (fase 4b).

## 8. Dos modos de venta, un solo código (decidido 2026-09-29)

El usuario quiere dos versiones: una que funcione **con ERPNext** y otra
**independiente**. Se decidió que sean **la misma app con un módulo
opcional**, en este mismo repositorio, no dos copias del proyecto.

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
1. **Tag `antes-de-erpnext`** sobre `master` (ecbdace, creado): la versión
   independiente tal como quedó el 2026-09-29. Es una foto fija; se puede
   volver o desplegar desde ahí.
2. **Rama `feat/erpnext`** desde `master` (creada), en el worktree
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

**Usar el entorno 8083:**
- **Levantar:**
  `docker compose -p asistencia-erp -f docker/compose.yml -f docker/compose.erp.yml --env-file .env.erp up -d --build`.
  El archivo `.env.erp` (no se sube) tiene `ERP_URL`, `ERP_API_KEY`,
  `ERP_API_SECRET` y `ERP_COMPANIA`.
- **Volver a empezar con la base de dev:**
  1. `docker exec asistencia-v2-db-1 pg_dump -U asistencia -d asistencia -Fc > dev.dump`
  2. En el proyecto `asistencia-erp`: `stop api`, borrar el schema `public`,
     `pg_restore` del dump y `start api`. La API aplica las migraciones que
     falten.
- **Usuario de integración en `gemmatex-dev`:**
  `integracion.asistencia@gemmatex.test`, con roles HR User y HR Manager.
- **Probar escrituras sin tocar el ERP:** la API del 8083 puede apuntar a un
  intermediario que lee del ERP real y se queda con las escrituras en memoria.
  Levantarla con `ERP_URL=http://erp-proxy-prueba:8099` delante del mismo
  `docker compose … up -d api`. Así se probó la fase 1b; cómo armarlo está en
  la bitácora (22, fase 1b).

## 9. Análisis con datos reales (2026-09-29, solo lectura)

Se revisaron los dos lados sin tocar nada: `gemmatex-dev` con `bench execute`
de solo lectura y la base de dev de nuestra app. Van cantidades y casos, sin
nombres de trabajadores.

### 9.1 El ERP (`gemmatex-dev`)

- **56 empleados** (48 activos, 8 inactivos), **todos de la compañía
  "GEMMATEX (Demo)"**. Los cargó Administrator el 21 y 22/09 desde capturas.
  - Tienen nombre completo, cargo (`designation`), fecha de ingreso y un
    código de área propio, `custom_gx_area`: LPZ-COM, LPZ-CONTA, SUC-SCZ,
    LPZ-LL, LPZ-SOP, LPZ-GER, EA-SAT, SUC-LPZ, SUC-CBBA, EA-CEIBO, LPZ-MKT y
    SCZ-GER.
  - Sin departamento, sucursal (`branch`) ni jefe (`reports_to`).
- **`attendance_device_id` está vacío en los 56** y el ERP exige que sea
  **único en todo el sitio**.
- **Solo 7 tienen usuario vinculado** (`user_id`), con correos que no son los
  de nuestra app.
- **No hay clave común:** no hay carnet, y `custom_gx_worker_import_key` es un
  código al azar de la importación.
- **La app propia suma a la ficha** datos de planilla (salario básico, bono de
  antigüedad, caja de salud, aportes, pro-vivienda, riesgos), el flujo de baja
  (motivo, responsable, fecha, notas), si vende o cobra, teléfonos y sucursal
  principal. No trae pantallas propias de RRHH.
- **El sitio `frontend`** no tiene empleados.

### 9.2 Nuestra app (dev)

- **47 empleados activos** en 6 sucursales (LPZ 28, STCZ 5, LLOJETA 5, CEIBO 3,
  SATELITE 3, CBBA 3) y 48 usuarios, todos con ficha.
- **El PIN es único solo por sucursal** (`@@unique([empresaId, sucursalId,
  pin])`): los PIN 1, 2 y 3 son 6 personas distintas cada uno. Por eso **el PIN
  no puede ser la clave con el ERP.**
- **Una persona puede tener varias fichas,** una por sucursal donde se enroló.
  Hay una persona con 4 fichas, y 4 o 5 personas con 2 (en un caso, las dos
  activas). El marcaje global (doc 13, fase 1) todavía no está implementado.
- **Las fichas no tienen carnet ni nombre completo:** el nombre es el del
  biométrico ("Nombre.Apellido").

### 9.3 Emparejamiento de prueba (por nombre)

Se cruzaron las 64 fichas (47 activas) contra los 56 empleados del ERP. El
cruce tolera puntos, abreviaturas y errores de tipeo.

| Fichas activas | Resultado |
|---|---|
| 43 | Una sola candidata |
| 2 | Dos candidatas; la sucursal (`custom_gx_area`) o descartar la otra lo resuelve |
| 2 | A mano: una es la segunda ficha de una persona, y la otra una ficha del organigrama sin marcas |

- **Activos del ERP sin ficha nuestra:** 3. Son gerencia o externos, que no
  marcan.
- **Fichas inactivas sin pareja:** ex-empleados o pruebas. No hace falta
  llevarlas.
- **Conclusión:** el vínculo se hace **por ficha** (varias pueden apuntar al
  mismo `HR-EMP`), con propuestas automáticas y confirmación de RRHH.

### 9.4 Fecha de ingreso

- **No coincide en 45 de las 47 fichas.** El ERP es el dato real (decisión
  2).
- **De esa fecha sale el saldo de vacaciones:** con las fechas de dev, las 43
  personas emparejadas suman **4480 días ganados**; con las del ERP, **850**.
  Las de dev eran de prueba.
- **Sin producción,** no hay saldos reales que cuidar. Al cargar la fecha del
  ERP, el saldo se recalcula solo.

### 9.5 Usuarios

- **Son cuentas distintas, con fines distintos.**
  - Nuestra app: 48 usuarios; el rol sale del organigrama (ADR-024/029).
  - El ERP: 11 usuarios activos, para trabajar en el ERP (ventas, caja,
    contabilidad).
- **No se sincronizan (decisión 4).**
- **`Employee.user_id` no se toca:** la app propia solo deja cambiarlo a un
  System Manager.
- Entrar a nuestra app con la cuenta del ERP (OAuth de Frappe) sería un
  proyecto aparte.

### 9.6 Permisos en el ERP

- **Nada configurado ni en uso:**
  - 0 licencias, 0 asignaciones, 0 períodos, 0 listas de feriados, 0 turnos;
  - solo los 5 tipos de fábrica, en inglés;
  - sin flujos de aprobación;
  - la app propia no engancha nada en las licencias (sí en `Employee` y
    `User`).
- **Reglas de Frappe HR 16 que importan** (leídas en `leave_application.py`):
  - **Un solo aprobador y un estado** (Open, Approved, Rejected, Cancelled). Se
    confirma aprobada o rechazada.
  - **Aprobador obligatorio:** `leave_approver_mandatory_in_leave_application`
    está activado, y ningún empleado tiene aprobador. Va el usuario de
    integración.
  - **Al confirmar aprobada, crea la asistencia** de cada día: "On Leave", o
    "Half Day" en el medio día. Si el tipo no incluye feriados, los saltea.
  - **Rechaza la licencia** si alguno de esos días ya tiene asistencia
    "Present" o "Work From Home".
  - **Controla el saldo** salvo en tipos sin paga (`is_lwp`) o con saldo
    negativo permitido (`allow_negative`).
  - **Necesita la lista de feriados** de la persona o de la compañía para
    contar los días.

### 9.7 Vacaciones en el ERP

- **Frappe HR trae el control completo, pero está sin usar:**
  - vacación anual en la fecha de ingreso;
  - políticas por empleado y arrastre de saldo;
  - ajustes, pago de vacaciones y bloqueo de fechas;
  - reportes de saldo y libro de movimientos.
- **"VACACIONES" en la app propia** son **cuentas contables** del plan de
  cuentas (PUCT), no control de días.

| Regla boliviana (doc 16) | Nuestra app | Frappe HR |
|---|---|---|
| Se gana al cumplir cada año desde el ingreso | ✓ | ✓ |
| Escala 15 / 20 / 30 según antigüedad | ✓ automática | ✗ (una política por tramo, que se reasigna a mano) |
| No caduca; alerta con 2 gestiones sin tomar | ✓ | Acumula; sin alerta |
| Hasta 3 períodos por gestión | ✓ | ✗ |
| Medias jornadas: máximo 5 días por gestión | ✓ | ✗ |
| Día hábil según el horario de cada persona | ✓ | Solo por lista de feriados y días libres |
| Proporcional de la gestión, para liquidación | ✓ | ✗ |

**Decisión 9:** el saldo lo calcula nuestra app. En el ERP, el tipo Vacación
permite saldo negativo y solo registra. La copia de saldos (fase 4b) se decide
cuando la pidan contabilidad o los reportes del ERP.

### 9.8 Horarios y días libres

- **Casi todos trabajan de lunes a sábado,** con el sábado corto y el
  domingo libre: "Horario general", Llojeta, STCZ, CEIBO, SATELITE y CBBA.
- **Solo el horario "MEDIO DIA"** (1 persona) libra el sábado.
- **En el ERP bastan dos listas de feriados:** "Lunes a sábado" (domingos
  libres) y "Lunes a viernes" (sábados y domingos), con los feriados de
  nuestra app.
