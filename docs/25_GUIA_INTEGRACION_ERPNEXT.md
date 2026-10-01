# Guía de la integración con ERPNext

Cómo funciona la integración, qué datos usa y cuáles no, y cómo conectarla
paso a paso. Es la versión corta. El detalle está en:
- **El plan y las decisiones:** [`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md).
- **Qué se hizo en cada fase:** [`22_BITACORA_ERPNEXT.md`](22_BITACORA_ERPNEXT.md).
- **El porqué de cada paso en producción:**
  [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).

> **Estado (2026-10-01):**
> - La integración está en `master` desde el 2026-10-01, **apagada**. El
>   despliegue está en `10_DESPLIEGUE_VPS_STAGING.md` §11.
> - Todavía no hay ERP de producción accesible desde el VPS.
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
  - Con la integración, la app no los guarda ni los muestra. Si los tenía,
    "Aplicar" los borra de la app.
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
- El saldo de vacaciones: lo calcula la app con la ley boliviana. La copia al
  ERP (fase 4b) está sin decidir.
- Anuncios, agenda y documentos de la empresa.

## 3. Cómo conectarla, paso a paso

### Antes de empezar

1. **Que el VPS llegue al ERP.** Hoy el ERP está en una PC detrás del router
   y el VPS no la ve. Hace falta una de tres:
   - el ERP en un servidor accesible;
   - un túnel, como el de Cloudflare que ya usan los biométricos;
   - una VPN.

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

4. **Crear el usuario de integración** con los roles **HR User y HR
   Manager**, sin System Manager.
5. **Generarle la clave:** en el usuario, sección "API Access", "Generate
   Keys". El secreto se ve una sola vez: copiarlo en ese momento.
6. **Completar el género, el nacimiento y el ingreso de cada empleado.** El
   ERP los exige para guardar un empleado. Sin ellos rechaza el teléfono y el
   contacto que manda la app. Las marcas, los días y las licencias andan
   igual.

### En el VPS

7. **Agregar al `.env`** de la raíz del repo (nunca al repositorio):
   ```
   ERP_URL=https://<direccion-del-erp>
   ERP_API_KEY=<api key>
   ERP_API_SECRET=<api secret>
   ERP_COMPANIA=<nombre exacto de la compañía en el ERP>
   ```
8. **Reiniciar la API con esos datos:**
   ```bash
   cd /root/Gemmatex/ASISTENCIA_BIOMETRICOS-V2
   . $HOME/.nvm/nvm.sh
   set -a; . ./.env; set +a
   pm2 restart asist-api --update-env
   ```

### En la app: Configuración → Integraciones

Lo hace el admin, o quien tenga el permiso "Integraciones".

9. **"Probar conexión"** y elegir la compañía.
10. **Sección 1 · Emparejar personas:** "Actualizar". Después revisar cada
    sugerencia y "Confirmar", o "No va" para quien no está en el ERP.
    - RRHH confirma una por una: un vínculo equivocado manda las marcas de una
      persona a otra.
    - En desarrollo, 46 de 47 se sugirieron bien solas.
11. **Sección 2 · Datos de la persona:** "Ver qué cambia", revisar y recién
    después "Aplicar a todas". Hay que mirar:
    - **las fechas de ingreso:** cambian el saldo de vacaciones (en
      desarrollo, de 4480 a 850 días ganados);
    - **los cargos:** mueven el organigrama. Un cargo que no está en
      Configuración → Cargos no se aplica: primero se agrega ahí;
    - **los datos que se borran de la app** porque quedan solo en el ERP.

    Opcional: "Traer los cambios del ERP solo, cada 15 minutos".
12. **Prender "Integración prendida".**
13. **Sección 3 · "Mandar las marcas al ERP"**, fuera del horario de trabajo.
    - Primero va todo el historial: en desarrollo, 26 062 marcas en menos de
      4 minutos.
    - Al terminar, "en el ERP" tiene que dar todas, con 0 errores.
14. **Sección 4 · "Mandar el día calculado al ERP"**, después de las marcas.
15. **Sección 5 · "Mandar los permisos aprobados al ERP"**, después de los
    días.
    - Antes, revisar los feriados de la app: con ellos se arma la lista de
      cada año en el ERP.
    - El orden importa: la licencia anula la asistencia de ese día.
16. **Sección 6 · Envíos del contacto:** mirar los errores los primeros días.

**Volver atrás:** apagar la integración y la app sigue sola. Cómo sacar del
ERP lo que mandó la app está en
[`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md) §5.

## 4. Lo que hay que saber

- **Si el ERP no responde:**
  - la asistencia, los permisos y la app siguen igual;
  - lo que va al ERP espera en la cola;
  - la tarjeta del sueldo dice que el ERP no respondió.
- **Lo que no está resuelto:**
  - el género en el ERP (paso 6);
  - la copia de saldos de vacaciones (fase 4b);
  - la planilla (fase 5);
  - el control de que los dos sistemas coinciden (fase 6).
- **Un hueco conocido:** si una sucursal tiene meses sin marcas (en
  desarrollo, LLOJETA en enero de 2026), esos días van al ERP como faltas.
- **Seguridad:**
  - la clave del ERP vive solo en el `.env` del VPS;
  - el usuario de integración no tiene System Manager;
  - en la app, cada usuario ve solo lo suyo, y el sueldo solo la persona y
    el admin (ADR-055).
