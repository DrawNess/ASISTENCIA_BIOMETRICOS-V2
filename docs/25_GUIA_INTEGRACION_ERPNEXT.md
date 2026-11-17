# Guía de la integración con ERPNext

Cómo funciona la integración, qué datos usa y cuáles no, y cómo conectarla
paso a paso. Es la versión corta. El detalle está en:
- **La lista para conectar los dos sentidos y la tabla de errores:**
  [`35_GUIA_CONECTAR_APP_Y_ERP.md`](35_GUIA_CONECTAR_APP_Y_ERP.md).
- **El plan y las decisiones:** [`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md).
- **Qué se hizo en cada fase:** [`22_BITACORA_ERPNEXT.md`](22_BITACORA_ERPNEXT.md).
- **El porqué de cada paso en producción:**
  [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).

> **Desde el 2026-11-16 (ADR-120)** la pantalla ya no es una lista de secciones
> numeradas: a la izquierda están los apartados, agrupados por el sentido en que
> viaja el dato, y a la derecha se ve uno solo.
>
> | Antes | Ahora (columna de la izquierda) |
> | --- | --- |
> | Conexión | Conexión → ERPNext |
> | 1 · Emparejar personas | La app toma del ERP → Personas |
> | 2 · Datos de la persona | La app toma del ERP → Datos de la persona |
> | 3 · Marcas al ERP | La app manda al ERP → Marcas |
> | 4 · Días al ERP | La app manda al ERP → Días calculados |
> | 4 · Control diario | Retirado el 2026-11-17: el ERP lo lee de la app con su llave (ADR-122) |
> | 4 · Ajustes de asistencia desde el ERP | La app toma del ERP → Ajustes de asistencia |
> | 5 · Solicitudes al ERP | La app manda al ERP → Permisos y vacaciones, Saldos de vacaciones, Anticipos y préstamos |
> | 6 · Envíos del contacto | La app manda al ERP → Contacto |
> | 7 · Control | Revisión → Control de cada noche |
> | Llaves para que el ERP lea la app | El ERP lee la app → Llaves |
>
> Las casillas son ahora interruptores, y "Prender todo" se llama "Prender las
> tres de Solicitudes": aparece en esos tres apartados mientras falte alguno.
>
> **Desde el 2026-10-07 (ADR-065)** las secciones de la pantalla son 7: lo que
> eran "5 · Permisos", "6 · Saldos de vacaciones" y "9 · Adelantos" es ahora
> una sola, **"5 · Solicitudes al ERP"**, con tres partes y su casilla cada
> una (Permisos y vacaciones, Saldos de vacaciones, Anticipos y préstamos) y
> un botón "Prender todo". "Envíos del contacto" pasa a ser la 6 y "Control"
> la 7. El estado de abajo es del 2026-10-02.
>
> **Estado (2026-10-02):**
> - La integración está en `master` y desplegada en producción
>   (`10_DESPLIEGUE_VPS_STAGING.md` §11). La sección 6 (saldos de
>   vacaciones, fase 4b) está en `master` y falta desplegarla.
> - **Producción está conectada** a `https://erm-dev.gemmatex.store`,
>   compañía `GEMMATEX`, con el usuario `asistencia@gemmatex.com.bo`.
> - **Funcionando en producción:** 45 personas emparejadas, con marcas, días
>   y permisos prendidos y mandándose al ERP.
> - La sección 8 (control de cada noche, fase 6), el finiquito estimado del
>   kardex (fase 7a) y la sección 9 (adelantos de sueldo, fase 7b) están en
>   `master` y falta desplegarlos.
> - Se probó entera contra el ERP de desarrollo (`gemmatex-dev`).

## 1. Cómo funciona

**Una sola app, dos modos.** Sin el ERP, la app funciona sola, como hoy. Con
el ERP, cada sistema manda en lo suyo:

| Manda | En qué |
|---|---|
| **El ERP** | La persona: nombre, nacimiento, ingreso, cargo, correo corporativo, estado y baja. También el sueldo, los aportes, los documentos y los datos personales sensibles |
| **La app** | La asistencia: PIN, enrolamiento, sucursal, horarios, organigrama, marcas, el cálculo del día, permisos y saldo de vacaciones |

**Cómo viajan los datos:**

```
            ERP  ──── persona, cargo, baja (al "Aplicar" o cada 15 min) ───►  App
            ERP  ◄─── teléfono y contacto de emergencia (si cambian) ───────  App
            ERP  ◄─── cada marca, en menos de un minuto ────────────────────  App
            ERP  ◄─── el día calculado, desde ayer hacia atrás ─────────────  App
            ERP  ◄─── cada permiso aprobado, como licencia ─────────────────  App
            ERP  ···· sueldo y documentos: se leen al abrir, no se guardan ··  App
```

- **El vínculo:** cada ficha de la app (sucursal + PIN) se empareja con un
  empleado del ERP (`HR-EMP-…`). El vínculo se guarda en la app; el ERP no se
  toca para eso.
  - Varias fichas pueden ir a la misma persona, por ejemplo si marca en dos
    sucursales.
  - El PIN no sirve para emparejar: se repite entre sucursales.
- **Una cola con reintentos:** lo que la app manda al ERP no se pierde. Si
  el ERP no responde, espera (1, 5, 15 y 60 minutos) y reintenta. Si el ERP
  rechaza algo, queda el motivo en pantalla.
- **Los cambios se corrigen solos:**
  - si una marca se borra en la app, se saca del ERP;
  - si un día cambia (una marca tardía, un permiso aprobado), se anula en el
    ERP y se manda de nuevo;
  - si un permiso se corrige o se cancela, la licencia se anula.
- **Firmado:** todo lo que la app hace en el ERP queda a nombre del usuario
  de integración. Se puede auditar y, si hace falta, deshacer.
- **Apagar es seguro:** con la integración apagada, la app no llama al ERP.
  Lo que estaba en camino queda esperando.

## 2. Qué datos se usan y cuáles no

### Del ERP a la app: se guardan

| Dato | Campo del ERP | Para qué |
|---|---|---|
| Nombre | `first_name`, `middle_name`, `last_name`, `employee_name` | La ficha |
| Nacimiento | `date_of_birth` | Cumpleaños |
| Fecha de ingreso | `date_of_joining` | Antigüedad y saldo de vacaciones |
| Correo corporativo | `company_email` | La ficha |
| Cargo | `designation` | El cargo real: mueve el organigrama (área, jefe, quién aprueba) |
| Estado y baja | `status`, `relieving_date` | Una baja en el ERP desactiva la ficha (nunca la reactiva) |
| Teléfono y contacto de emergencia | `cell_number`, `person_to_be_contacted`, `relation`, `emergency_phone_number` | Solo si en la app están vacíos: el contacto se edita en la app |
| Sucursal del ERP | `custom_gx_area` | Solo para sugerir el emparejamiento |

Los datos que vienen del ERP quedan con candado en la app: se cambian en el
ERP.

### Del ERP a la app: se leen al momento y no se guardan

| Dato | Campo del ERP | Quién lo ve |
|---|---|---|
| Salario, bono de antigüedad y los 6 aportes | `custom_gx_basic_salary`, `custom_gx_seniority_bonus`, `custom_gx_*_enabled` y `custom_gx_*_rate` | La persona (el suyo) y el admin. Nadie más |
| Documentos del expediente: tiene / no tiene | `custom_gx_kardex`, solo el estado de cada uno de los 20 requisitos | La persona (los suyos), RRHH y quien ve el kardex |

### De la app al ERP

| Qué | Dónde queda en el ERP | Cuándo |
|---|---|---|
| Teléfono y contacto de emergencia | `Employee`: solo `cell_number`, `person_to_be_contacted`, `relation`, `emergency_phone_number` | Cuando cambian en la app |
| Cada marca, sin calcular | `Employee Checkin` (con `skip_auto_attendance`) | Todo el historial y después cada marca nueva |
| El día calculado | `Attendance` confirmada: presente (entrada, salida, horas, retraso) o ausente | Hasta ayer |
| Cada permiso aprobado | `Leave Application` aprobada; el ERP marca esos días "On Leave" | Al aprobarse |
| Tipos de licencia y feriados | `Leave Type`, `Holiday List` y su asignación | Los crea la app sola al prender los permisos |
| El saldo de vacaciones | Una asignación de "Vacación" (`Leave Allocation`) por persona, desde su fecha de ingreso | Al prender "Saldos de vacaciones"; se actualiza al cumplir otro año o con un ajuste |
| Los descuentos del mes y las cuotas de anticipos | `Additional Salary` por persona y concepto (doc 27) | Cuando RRHH toca "Mandar a la planilla" |
| Las horas extra aprobadas del mes | El registro "Gemmatex Overtime" de esa persona y mes (horas ponderadas, reales y detalle por día); Nómina las toma como las horas del mes (doc 31) | Con el mismo "Mandar a la planilla"; cada envío reemplaza el mes |

**Lo que no va al ERP:**
- los días de descanso o feriado sin marcas;
- los días con permiso (los marca la licencia);
- los días anteriores a la fecha de ingreso del ERP;
- los permisos pendientes, rechazados o cancelados.

### Lo que la app no usa: queda solo en el ERP

- **Datos personales sensibles:**
  - carnet (`employee_number`), género, estado civil, correo personal y
    dirección;
  - contrato, banco, cuenta y titular.
  - Con la integración, la app no los muestra ni deja cambiarlos. Si los
    tenía, "Aplicar" los borra de la app **solo cuando el ERP ya los
    tiene**. Si no, se quedan guardados hasta que RRHH los cargue en el ERP:
    así no se pierden.
  - La ubicación en el mapa, el contrato y el titular de la cuenta no tienen
    campo en el ERP: se quedan en la app.
- **El resto del kardex del ERP:** garante, referencias, historiales, notas y
  archivos adjuntos.
- **Otros datos del ERP:**
  - los pedidos de correo a Sistemas;
  - venta y cobranza, almacén principal, otros teléfonos y SIP;
  - el usuario del ERP (`user_id`).
- **La app nunca escribe** en los campos `custom_gx_*` ni en `user_id`.

### Lo que la app no manda: queda solo en la app

- PIN, enrolamiento y huellas.
- Horarios, tolerancias, organigrama y jefes.
- Usuarios, contraseñas y permisos de acceso.
- El cálculo del saldo de vacaciones: lo hace la app con la ley boliviana. Al
  ERP va solo el resultado (apartado Saldos de vacaciones).
- Anuncios, agenda y documentos de la empresa.

### Permisos y vacaciones

**Lo que sigue en la app:**
- la solicitud, la aprobación del jefe y de RRHH, la hoja impresa y el
  historial;
- el saldo de vacaciones (ley boliviana).

**Lo que va al ERP** (apartado Permisos y vacaciones, solo hacia el ERP):
- **Cada permiso aprobado** va como licencia aprobada (*Leave Application*).
  El ERP marca esos días "On Leave", o "Half Day" si es de medio día.
- **El tipo se traduce:**

  | En la app | En el ERP (*Leave Type*) |
  |---|---|
  | Vacación y "a cuenta de vacación" | Vacación |
  | Permiso con goce | Permiso con goce |
  | Permiso sin goce | Permiso sin goce (sin goce de haber, `is_lwp`) |
  | Licencia médica | Licencia médica |
  | Otro | Otro permiso |

- **Al prender "Permisos y vacaciones"**, la app crea en el ERP esos tipos, y una lista
  de feriados por año (*Holiday List*) con los feriados de la app y los días
  libres, asignada a la compañía.
- **Quien aprueba en el ERP** es el usuario de integración, y el ERP **no
  manda correos**: el aviso al trabajador lo da la app.
- **Si RRHH corrige o anula un permiso**, la licencia se anula en el ERP y,
  si corresponde, se manda de nuevo.

**Lo que no va:**
- los permisos pendientes, rechazados o cancelados;
- los que caen enteros en días libres o feriados: el ERP no necesita
  licencia para esos días;
- el saldo de vacaciones va aparte, en "Saldos de vacaciones" (ver abajo);
- **nada vuelve del ERP:** una licencia cargada directo en el ERP no llega a
  la app.

**El saldo de vacaciones** (apartado Saldos de vacaciones; fase 4b):
- **La app calcula y el ERP refleja.** Cada persona tiene en el ERP una
  asignación de "Vacación" desde su fecha de ingreso, con los días ganados
  más los ajustes de RRHH. Las licencias de "Permisos y vacaciones" la consumen, así el
  saldo del ERP es el de la app.
- **Se actualiza sola** cuando la persona cumple otro año o RRHH carga un
  ajuste.
- **"Comparar saldos"** pone el saldo de la app al lado del del ERP, persona
  por persona.
- **No se manda** a quien no tiene fecha de ingreso, tiene fichas con fechas
  distintas o tiene ajustes que restan más de lo ganado: queda "para
  revisar".

## 3. Cómo conectarla, paso a paso

### Antes de empezar

1. **Que el VPS llegue al ERP.** El ERP tiene que estar en una dirección que
   el VPS alcance: un servidor accesible, un túnel (como el de Cloudflare de
   los biométricos) o una VPN. En producción se usa
   `https://erm-dev.gemmatex.store`, que se abre desde internet.

   Para probar, desde el VPS:
   `curl -s https://<erp>/api/method/ping` tiene que responder
   `{"message":"pong"}`.
2. **Desplegar `master` con todo apagado** (la integración ya está ahí; ver
   `10_DESPLIEGUE_VPS_STAGING.md` §11).
   - Apagada, la app funciona como hoy. El despliegue solo agrega las tablas
     de la integración, vacías.
   - Trae 8 migraciones nuevas.
   - **Cambia aunque no se conecte el ERP:**
     - el sueldo lo ven solo la persona y el admin; RRHH ya no lo ve;
     - se quita la brecha salarial;
     - llega el kardex del trabajador.
3. **Sacar copia de las dos bases:**
   - la de la app: `bash tools/backup/backup-db.sh`;
   - la del ERP: `bench --site <sitio> backup`.
   - Aplicar cambia fichas y saldos y borra datos sensibles. Las marcas crean
     miles de registros en el ERP.

### En el ERP

Lo hace un administrador del ERP.

4. **Crear el usuario de integración:** Usuarios → Usuario → Nuevo, tipo
   "Usuario del sistema" (*System User*). En producción es
   `asistencia@gemmatex.com.bo`. No hace falta que reciba correos.
5. **Darle solo estos roles** (pestaña "Roles" del usuario):

   | Rol (como se ve en el ERP) | En inglés | ¿Va? | Para qué |
   |---|---|---|---|
   | **Usuario de recursos humanos** | HR User | Opcional | Lo cubre HR Manager: en desarrollo la cuenta funciona solo con HR Manager y Expense Approver (comprobado el 2026-11-16) |
   | **Gerente de recursos humanos (RRHH)** | HR Manager | **Sí** | Crear tipos de licencia, listas de feriados y su asignación; anular asistencias y licencias |
   | Usuario de Cuentas, Gerente de Cuentas | Accounts User, Accounts Manager | No | La app no toca la contabilidad. Con ellos el usuario ve facturas |
   | Expense Approver | (igual) | **Sí, si se mandan anticipos y préstamos** | Crear el "Adelanto de empleado" confirmado (fase 7b) |
   | Leave Approver | (igual) | No | No hace falta: en desarrollo las licencias se aprobaron sin él |
   | Administrador del sistema | System Manager | **Nunca** | Con él podría cambiar venta, cobranza, sucursal y usuario de los empleados |

6. **Sin restricciones:** el usuario no tiene que tener ningún "Permiso de
   Usuario" (*User Permission*).
   - **Dónde se ven:** Usuarios → Permisos → Permiso de Usuario, filtrando
     por el usuario, o directo en
     `https://<erp>/app/user-permission?user=<correo-del-usuario>`.
   - **Cómo se borran:** marcar las filas y Acciones → Eliminar. O con
     "Eliminar a granel", eligiendo el usuario y el tipo de documento.
   - **Lo que pasó en producción:** al crear el usuario aparecieron dos,
     "Compañía = GEMMATEX" y "Almacén = Sucursales - GXD". Con la del almacén,
     el usuario solo veía a los empleados de ese almacén, que es un grupo:
     **"Probar conexión" daba 0 empleados.** Se borraron las dos y pasó a ver
     los 56.
7. **Que no sea el "User ID" de ningún empleado.** Si lo es, el ERP lo limita
   a ese empleado.
8. **Generar la clave** (*API key* y *API secret*):
   - **Desde la pantalla:** abrir el usuario, pestaña "Configuración"
     (*Settings*), sección "Acceso API" (*API Access*), botón "Generar
     claves" (*Generate Keys*). El ERP muestra el **secreto una sola vez**:
     copiarlo en ese momento. La **clave** (*API Key*) queda a la vista en el
     mismo usuario. Los nombres pueden variar un poco según el idioma.
   - **Por consola, en el servidor del ERP:**
     ```bash
     bench --site <sitio> execute frappe.core.doctype.user.user.generate_keys --args "['<correo-del-usuario>']"
     bench --site <sitio> execute frappe.db.get_value --args "['User', '<correo-del-usuario>', 'api_key']"
     ```
     El primero imprime el secreto y el segundo la clave.
   - **Generar de nuevo invalida la anterior:** hay que actualizar el `.env`
     del VPS. Hacerlo siempre que el secreto se haya visto en otro lado (un
     chat, una captura, un correo).
9. **Anotar la dirección y la compañía:**
   - **`ERP_URL`:** la dirección con que se abre el ERP en el navegador, solo
     el dominio, sin `/app` ni barra al final. Ejemplo:
     `https://erm-dev.gemmatex.store`.
   - **`ERP_COMPANIA`:** el nombre exacto de la compañía, como figura en
     Contabilidad → Compañía (`https://<erp>/app/company`). En producción,
     `GEMMATEX`.
10. **Completar el género, el nacimiento y el ingreso de cada empleado.** El
    ERP los exige para guardar un empleado. Sin ellos rechaza el teléfono y
    el contacto que manda la app. Las marcas, los días y las licencias andan
    igual.

### En el VPS

11. **Agregar al `.env`** de la raíz del repo (nunca al repositorio):
    ```
    ERP_URL=https://<direccion-del-erp>
    ERP_API_KEY=<api key>
    ERP_API_SECRET=<api secret>
    ERP_COMPANIA=<nombre exacto de la compañía en el ERP>
    ```
12. **Reiniciar la API con esos datos:**
    ```bash
    cd /srv/gemmatex/apps/ASISTENCIA_BIOMETRICOS-V2
    . $HOME/.nvm/nvm.sh
    set -a; . ./.env; set +a
    pm2 restart asist-api --update-env
    pm2 save
    ```
    **`pm2 save` no se puede saltar.** Sin él, si el servidor se reinicia,
    `pm2` levanta la API con la copia vieja, sin los datos del ERP, y la
    integración vuelve a decir "Sin configurar". Pasó el 2026-10-01: el
    servidor se reinició a las 17:16 y la copia de `pm2` era del 21 de
    septiembre.

### En la app: Configuración → Integraciones

Lo hace el admin, o quien tenga el permiso "Integraciones".

13. **ERPNext → "Probar conexión"** y elegir la compañía. Tiene que mostrar el usuario
    de integración, la compañía y la cantidad de empleados del ERP.
14. **Personas:** "Actualizar". Después revisar cada
    sugerencia y "Confirmar", o "No va" para quien no está en el ERP.
    - RRHH confirma una por una: un vínculo equivocado manda las marcas de una
      persona a otra.
    - En desarrollo, 46 de 47 se sugirieron bien solas.
15. **Datos de la persona:** "Ver qué cambia", revisar y recién
    después "Aplicar a todas". Hay que mirar:
    - **las fechas de ingreso:** cambian el saldo de vacaciones (en
      desarrollo, de 4480 a 850 días ganados);
    - **los cargos:** mueven el organigrama. Un cargo que no está en
      Configuración → Cargos no se aplica: primero se agrega ahí;
    - **los datos que se borran de la app** porque quedan solo en el ERP.

    Opcional: "Traer los cambios del ERP solo, cada 15 minutos".
16. **ERPNext → prender "Integración prendida".**
17. **Marcas → "Mandar las marcas al ERP"**, fuera del horario de trabajo.
    - Primero va todo el historial: en desarrollo, 26 062 marcas en menos de
      4 minutos.
    - Al terminar, "en el ERP" tiene que dar todas, con 0 errores.
18. **Días calculados → "Mandar el día calculado al ERP"**, después de las marcas.
19. **Permisos y vacaciones → "Mandar los permisos aprobados al ERP"**, después de los
    días.
    - Antes, revisar los feriados de la app: con ellos se arma la lista de
      cada año en el ERP.
    - El orden importa: la licencia anula la asistencia de ese día.
20. **Saldos de vacaciones → "Mandar los saldos de vacaciones al ERP"**, después de los
    permisos.
    - Antes, revisar que el ERP no tenga asignaciones de "Vacación" cargadas a
      mano: la app no las pisa y esa persona queda con error.
    - Después, "Comparar saldos": la app y el ERP tienen que dar lo mismo.
21. **Contacto:** mirar los errores los primeros días.
22. **Control de cada noche:** "Revisar ahora" al terminar, y después mirar el
    aviso de la campana.
    - Corre solo cada noche desde las 3 y compara la app con lo que hay de
      verdad en el ERP: marcas y días (en total y día por día, los últimos
      14), licencias, saldos y lo que quedó en espera o con error.
    - Si algo no coincide, deja el aviso "Control del ERP" a los admin. No
      corrige nada.

### Si no anda

| Lo que se ve | Por qué | Qué hacer |
|---|---|---|
| Integraciones dice "Sin configurar" | La API no tomó el `.env` nuevo, o el servidor se reinició y `pm2` levantó una copia vieja | Paso 12, con `pm2 save` al final |
| "Probar conexión" da error de clave (401 o 403) | La clave o el secreto están mal, o se generaron de nuevo | Paso 8 y actualizar el `.env` |
| "La compañía no existe en el ERP" | La compañía elegida en la pantalla (manda sobre `ERP_COMPANIA`) o `ERP_COMPANIA` no es el nombre exacto, o la renombraron en el ERP | Elegirla en "Compañía del ERP": la lista sale del ERP. Mientras tanto la integración no manda ni anula días. Paso 9 |
| El ERP no responde | El VPS no llega a esa dirección | Paso 1: probar el `ping` desde el VPS |
| El aviso "Control del ERP" en la campana | Anoche algo no coincidía entre la app y el ERP | La sección 7 dice qué área y qué día. Casi siempre se arregla con "Reintentar" en la sección de esa área (3 a 7) |
| **0 empleados** | Faltan los roles, hay un "Permiso de Usuario" o el usuario es el "User ID" de un empleado | Pasos 5, 6 y 7 |

**Cómo saber si es un tema de permisos:** pedir un empleado con la clave.
Si el ERP responde "sin permiso" (403), el empleado existe pero el usuario no
lo puede ver. Si responde "no existe" (404), el código está mal.

**Volver atrás:** apagar la integración y la app sigue sola. Cómo sacar del
ERP lo que mandó la app está en
[`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md) §5.

## 4. Lo que hay que saber

- **Si el ERP no responde:**
  - la asistencia, los permisos y la app siguen igual;
  - lo que va al ERP espera en la cola;
  - la tarjeta del sueldo dice que el ERP no respondió.
- **Lo que no está resuelto:**
  - el género en el ERP (paso 10);
  - la planilla (fase 5);
  - los préstamos y los descuentos del mes (fase 7). Ya están el finiquito
    estimado y los adelantos (sección 5, Anticipos y préstamos: el usuario de integración necesita
    el rol "Expense Approver").
- **Un hueco conocido:** si una sucursal tiene meses sin marcas (en
  desarrollo, LLOJETA en enero de 2026), esos días van al ERP como faltas.
- **Seguridad:**
  - la clave del ERP vive solo en el `.env` del VPS. Si el secreto se ve en
    otro lado, se genera uno nuevo (paso 8);
  - el usuario de integración no tiene System Manager;
  - en la app, cada usuario ve solo lo suyo, y el sueldo solo la persona y
    el admin (ADR-055).
