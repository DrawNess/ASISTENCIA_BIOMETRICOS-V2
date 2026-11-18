# Llevar la integración con ERPNext a producción

Qué hay que repetir en producción de lo que se hizo en desarrollo, en qué
orden y **por qué**. Todo lo de las fases 0 a 2 se hizo contra el ERP de
desarrollo (`gemmatex-dev`) y la base de prueba (8083). **Nada de eso llega
solo a producción.**

- El plan y las decisiones están en
  [`19_INTEGRACION_ERPNEXT.md`](19_INTEGRACION_ERPNEXT.md).
- Lo que se cambió en cada fase está en
  [`22_BITACORA_ERPNEXT.md`](22_BITACORA_ERPNEXT.md).
- La guía corta, con los datos que usa y los pasos en orden:
  [`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md).

> **Estado (2026-10-01):** producción tiene la integración desplegada y
> apagada, conectada a `https://erm-dev.gemmatex.store` (compañía
> `GEMMATEX`), que ve 56 empleados. Hechos: §2 pasos 1 a 3 y la fase 0,
> salvo el género. Falta confirmar que `erm-dev` es el ERP definitivo antes
> de la fase 1 en adelante. Lo hecho está en `22_BITACORA_ERPNEXT.md`,
> "Producción".

## 1. Por qué hay que repetirlo

Lo que hace funcionar la integración es de cuatro tipos, y **solo el primero
viaja con el código**:

| Qué | ¿Llega solo a producción? | Ejemplos |
|---|---|---|
| **Código y migraciones** | **Sí**, con el merge a `master` y `deploy.sh` | el módulo `integraciones`, las tablas `erp_vinculo`, `erp_envio`, `erp_marca`, `erp_asistencia` y `erp_permiso`, las pantallas |
| **Configuración del servidor de la app** | **No:** se escribe en cada servidor | `ERP_URL`, `ERP_API_KEY`, `ERP_API_SECRET`, `ERP_COMPANIA` |
| **Configuración del ERP** | **No:** se hace en cada sitio del ERP | el usuario de integración y su clave; el género y las fechas de cada empleado; los tipos de licencia y las listas de feriados, que la app crea sola al prender los permisos |
| **Datos y decisiones** | **No:** viven en cada base | qué ficha es qué empleado del ERP, los datos traídos, las marcas y los días mandados, la compañía elegida, las casillas prendidas |

**En concreto, lo que hoy está hecho en desarrollo no sirve en producción:**
- **Las 26 062 marcas y las asistencias de cada día** están en
  `gemmatex-dev`, un sitio de prueba con la compañía "GEMMATEX (Demo)". El
  ERP de producción no tiene ninguna.
- **Los 46 vínculos** están en la base 8083, una copia de desarrollo.
  - Apuntan a los códigos `HR-EMP-…` de `gemmatex-dev`, que en el ERP real
    pueden ser otros.
  - Las fichas de producción también son otras: sus números no coinciden.
- **La clave del usuario de integración** es de `gemmatex-dev`. No abre otro
  sitio, y no debe abrirlo: cada sitio tiene su usuario y su clave.
- **Los datos de prueba no son reales:** el teléfono cambiado o la fecha de
  ingreso tocada a propósito se hicieron solo para probar.

**Y lo que se aprendió en desarrollo va a pasar igual en producción** si los
datos están igual:
- El ERP rechaza cualquier cambio de un empleado sin género, fecha de
  nacimiento o fecha de ingreso. En desarrollo faltaba el género en los 56.
- Al traer la fecha de ingreso del ERP, cambian los saldos de vacaciones. En
  desarrollo, de 4480 a 850 días ganados.
- El cargo del ERP no coincide con el del organigrama en 33 de 43 personas.

Por eso se repite **paso a paso y revisando**: no se copia nada de
desarrollo.

## 2. Antes de empezar

1. **Decidir dónde vive el ERP de producción y cómo se conectan** (doc 19 §4
   y §7).
   - **Por qué:** la app está en el VPS y hoy el ERP está en una PC detrás
     del router. **El VPS no llega a la PC:** sin túnel, VPN o un ERP en un
     servidor accesible, no hay integración.
2. **Sacar copia de las dos bases:** la de la app (doc 11) y la del ERP
   (`bench --site <sitio> backup`).
   - **Por qué:**
     - la fase 1 cambia datos de las fichas y los saldos;
     - la fase 2 crea miles de registros en el ERP.
   - Con copia se vuelve atrás en minutos.
3. **Desplegar `master` con la integración apagada.** El módulo está en
   `master` desde el 2026-10-01; el despliegue está en
   `10_DESPLIEGUE_VPS_STAGING.md` §11.
   - **Por qué:**
     - apagada, la app no llama al ERP y funciona como hoy (modo
       independiente);
     - desplegar solo agrega las tablas, vacías;
     - se prende recién cuando todo lo de abajo está listo.

## 3. Paso a paso, con el porqué de cada uno

### Fase 0 · En el ERP de producción

1. **Crear el usuario de integración**, con roles **HR User y HR Manager**
   ("Usuario de recursos humanos" y "Gerente de recursos humanos (RRHH)")
   y ningún otro: ni de cuentas, ni aprobadores, ni System Manager. En
   desarrollo es `integracion.asistencia@gemmatex.test`; en producción,
   `asistencia@gemmatex.com.bo`.
   - **Sin "Permisos de Usuario" (User Permission).** En producción el
     usuario nació con dos ("Compañía" y "Almacén") y con ellas la app veía 0
     empleados.
   - **Por qué:** una restricción por almacén o compañía esconde empleados
     sin dar error, y la app no puede emparejarlos. Cómo revisarlo y cómo
     sacar la clave: `25_GUIA_INTEGRACION_ERPNEXT.md`, pasos 4 a 9.
   - **Por qué:**
     - la app entra con su propia cuenta y lo mínimo que necesita;
     - todo lo que haga queda firmado con ese usuario en el historial del
       ERP: se puede auditar, y deshacer si hace falta;
     - la app propia (`gemmatex_inventory`) no deja que alguien sin System
       Manager toque venta, cobranza, sucursal o usuario de un empleado.
2. **Generar su clave y cargarla en el servidor de la app** (el `.env` de
   producción: `ERP_URL`, `ERP_API_KEY`, `ERP_API_SECRET`, `ERP_COMPANIA`).
   - **Por qué:**
     - la clave nunca va al repositorio ni a la base;
     - cada instalación tiene la suya;
     - sin ella, la app no llama al ERP.
3. **Completar en el ERP el género, la fecha de nacimiento y la fecha de
   ingreso de cada empleado.**
   - **Por qué:**
     - Frappe HR los exige para guardar un empleado;
     - sin ellos, el ERP rechaza el contacto que manda la app (fase 1b);
     - lo completa RRHH en el ERP, que es el dueño de esos datos.
4. **Tipos de licencia y listas de feriados:** no hay que crearlos a mano.
   La app los deja listos sola al prender "Mandar los permisos aprobados al
   ERP" (fase 4).
   - **Por qué hacen falta:**
     - los permisos aprobados van al ERP con su tipo;
     - el ERP cuenta los días según la lista de feriados;
     - sin ellos, el ERP rechaza las licencias.
   - **Por qué conviene revisarlos:** si en el ERP de producción ya existen
     tipos con esos nombres o una lista de feriados de la compañía, la app
     ajusta los tipos (saldo negativo, sin goce) y asigna sus listas desde el
     1 de enero de cada año. RRHH tiene que estar de acuerdo.

### Fase 1 · Personas

1. **Elegir la compañía y "Probar conexión"** (Configuración →
   Integraciones).
   - **Por qué:** en desarrollo era "GEMMATEX (Demo)". En producción es la
     compañía real, y la prueba confirma que el servidor llega al ERP con la
     clave nueva.
2. **Emparejar las personas otra vez.**
   - **Por qué:**
     - los vínculos viven en la base de cada instalación;
     - los de desarrollo apuntan a `gemmatex-dev`;
     - la app sugiere por nombre (en desarrollo acertó sola en 46 de 47),
       pero **RRHH confirma cada una**: un vínculo equivocado manda los datos
       y las marcas de una persona a otra.
3. **"Ver qué cambia", revisar los saldos de vacaciones y recién después
   "Aplicar".**
   - **Por qué:** la fecha de ingreso del ERP recalcula el saldo de cada
     persona. RRHH tiene que estar de acuerdo antes de que la gente vea un
     saldo distinto.
4. **Cargar en el ERP el sueldo, el bono y los aportes que aplican** a cada
   persona.
   - **Por qué:**
     - la app muestra el sueldo y los aportes que tiene el ERP, calculados
       como allá. Los lee al abrir la pantalla y no los guarda; los ven la
       persona y el admin (ADR-055);
     - en desarrollo casi no había sueldos (1 de 56) y ningún aporte
       habilitado: la tarjeta dice que falta cargarlos.
5. **Antes de "Aplicar", revisar los cargos:** el del ERP es el real
   (ADR-052), y al aplicarlo mueve el organigrama.
   - **Por qué:**
     - de él salen el área, el jefe, quién aprueba los permisos y quién es
       jefe en la app;
     - en desarrollo, aplicarlos cambió de área a 31 personas, hizo jefes a 7 y
       le sacó el rol a 1;
     - la vista previa muestra cada cambio de cargo y de área, y al aplicar se
       ve qué roles cambiaron;
     - un cargo del ERP que no está en el catálogo del organigrama no se
       aplica: primero se agrega en Configuración → Cargos (con su área y a
       quién reporta).

### Fase 1b · Contacto y actualización automática

1. **Prender la integración** y mirar "Envíos del contacto" los primeros días.
   - **Por qué:**
     - es la primera vez que la app escribe en el ERP real;
     - si el ERP rechaza algo (un dato obligatorio que falta), ahí se ve el
       motivo y se reintenta después de arreglarlo.
2. **Decidir si se prende "Traer los cambios del ERP solo".**
   - **Por qué:**
     - con la casilla prendida, cada 15 minutos la app toma lo que RRHH
       cambie en el ERP: nombres, fechas, cargo, bajas;
     - una baja en el ERP desactiva la ficha: conviene que RRHH lo sepa
       antes.

### Fase 2 · Marcas

1. **Prender "Mandar las marcas al ERP"**, fuera del horario de trabajo y con
   la copia del ERP recién hecha.
   - **Por qué:**
     - el ERP de producción no tiene ninguna marca;
     - "desde siempre" es todo el historial de producción: en desarrollo
       fueron 26 062 en menos de 4 minutos, y en producción serán más;
     - si algo sale mal, se vuelve a la copia.
2. **Al terminar, comparar las cantidades.** En Integraciones, las marcas
   "en el ERP" tienen que ser todas las de las fichas vinculadas, con 0
   errores.
   - **Por qué:** es la prueba de que el ERP tiene lo mismo que la app. Desde
     ahí, cada marca nueva llega sola en menos de un minuto.

### Fase 3 · Días al ERP

1. **Antes de prenderla, revisar que no haya huecos de marcas:** un equipo
   que estuvo sin conexión.
   - **Por qué:**
     - un día laborable sin marcas es una falta para el motor, en la app y en
       el ERP;
     - en desarrollo, LLOJETA tiene solo 4 días con marcas en enero de 2026:
       esos días saldrían como faltas;
     - se arregla recuperando las marcas del equipo o cargando los permisos;
       si se arregla después, la app anula y reemplaza esos días sola.
2. **Confirmar que el receptor de producción está recibiendo marcas.**
   - **Por qué:** el cálculo llega hasta el día anterior a la última marca
     recibida. Con el receptor caído, los días esperan: no se pierden, pero
     no llegan.
3. **Confirmar las fechas de ingreso del ERP.**
   - **Por qué:**
     - los días anteriores al ingreso no van, porque el ERP los rechaza (en
       desarrollo, 1956 días);
     - si una fecha de ingreso está mal en el ERP, se corrige allá primero.
4. **Tocar "Calcular"** (Integraciones → Días calculados) y revisar
   cuántos días van, cuántos presentes y ausentes, y por qué no van los demás.
   - **Por qué:** es lo que va a quedar en el ERP, que no se toca hasta que se
     prende la casilla.
5. **Prender "Mandar el día calculado al ERP"** después de la fase 2, fuera de
   horario y con la copia del ERP recién hecha.
   - **Por qué:**
     - son miles de asistencias confirmadas (en desarrollo, 9427);
     - con la copia, volver atrás es restaurarla.
6. **Tener en cuenta que los días con permiso quedan vacíos en el ERP hasta
   la fase 4.**
   - **Por qué:** esos días los tiene que marcar la licencia. El ERP no deja
     cargar una licencia sobre un día que ya tiene asistencia.

### Fase 4 · Permisos al ERP

1. **Revisar los feriados de la app antes de prender la casilla.**
   - **Por qué:**
     - con los feriados de la app se arma la lista de cada año en el ERP, y el
       ERP cuenta con ella los días de cada licencia;
     - en desarrollo solo había feriados de 2026 y 2027: la lista de 2025
       salió solo con los domingos.
2. **Prender "Mandar los permisos aprobados al ERP"** después de la fase 3.
   - **Por qué:**
     - la fase 4 anula las asistencias de la fase 3 en los días con permiso,
       porque el ERP no acepta una licencia sobre un día con asistencia;
     - al revés, esos días quedarían vacíos.
3. **Mirar "no van" y los errores.**
   - **Por qué:**
     - un permiso que cae entero en días libres o feriados no va (en
       desarrollo, una vacación en domingo);
     - un error con motivo se arregla en el origen y se reintenta.
4. **Saber que, sin la fase 4b, el saldo de vacaciones del ERP no es el de la
   app.**
   - **Por qué:** el saldo lo lleva la app (ley boliviana). En el ERP, los
     tipos con goce permiten saldo negativo y solo registran.

### Fase 4b · Saldos de vacaciones al ERP

1. **Revisar que el ERP no tenga asignaciones de "Vacación" cargadas a
   mano.**
   - **Por qué:** la app crea una asignación por persona desde su fecha de
     ingreso. Si allá ya hay una que se pisa, el ERP rechaza la nueva y esa
     persona queda con error.
2. **Prender "Mandar los saldos de vacaciones al ERP" después de la fase 4a.**
   - **Por qué:** las licencias que manda la 4a son las que consumen la
     asignación. Sin ellas, el saldo del ERP sería solo lo ganado.
3. **"Comparar saldos" y mirar las diferencias.**
   - **Por qué:** es la prueba de que el ERP muestra lo mismo que la app. Una
     diferencia suele ser una licencia que no llegó o días que el ERP cuenta
     distinto (feriados, días libres).
4. **Mirar "para revisar".**
   - **Por qué:** sin fecha de ingreso, con fichas de fechas distintas, o con
     ajustes que restan más de lo ganado, la app no la manda. En producción no
     hay ajustes de vacaciones, así que solo deberían aparecer los dos
     primeros casos.

### Fase 1e · Lo sensible queda en el ERP

1. **Hacer una copia de la base de la app antes.**
   - **Por qué:** el paso 3 borra datos de la app (carnet, salario, banco y
     otros). No quedan en ningún lado de la app, ni en la auditoría. Si
     algo sale mal, la copia es la única forma de volver.
2. **Revisar que el ERP de producción tenga esos datos** de cada persona
   vinculada: carnet, contrato, salario, banco y cuenta.
   - **Por qué:** desde este paso el ERP es el único lugar donde están. Si
     el ERP no tiene el carnet de alguien y la app sí, RRHH tiene que
     cargarlo allá primero.
3. **"Ver qué cambia" y "Aplicar" con la integración prendida.**
   - **Por qué:**
     - la app de producción tiene esos datos cargados desde la ficha o la
       plantilla de vacaciones;
     - "Aplicar" los borra de las fichas vinculadas, **solo los que el ERP
       ya tiene**. Lo que el ERP no tiene se queda en la app (sin mostrarse)
       hasta que RRHH lo cargue allá. La vista previa dice cuántos son, sin
       mostrar los valores;
     - mientras no se aplique, la ficha ya no los muestra, pero siguen en la
       base.
4. **Avisarle a RRHH lo que cambia:**
   - el sueldo lo ven solo la persona y el admin;
   - RRHH tampoco puede verlo, ni aunque se le dé el permiso;
   - los documentos se marcan en el kardex del ERP, y la app solo muestra
     "tiene / no tiene";
   - la brecha salarial ya no está.
   - **Por qué:** es una decisión de seguridad (ADR-055). RRHH va a notar que
     el salario desapareció de la ficha.

### Fase 6 · Control

1. **No hay nada que configurar.** Con la integración prendida, corre solo
   cada noche desde las 3.
   - **Por qué:** mira lo que hay de verdad en el ERP. Si algo se perdió (un
     corte, algo anulado allá), avisa a la mañana siguiente en la campana de
     los admin.
2. **Después de desplegar, "Revisar ahora"** en Integraciones → Control de cada noche.
   - **Por qué:** es la foto de cómo está hoy. Lo que diga ahí (pendientes,
     diferencias de algún día) es lo que hay que mirar primero.

### Fase 7a · Finiquito estimado

1. **No hay nada que configurar en el ERP.** Lee el sueldo y los aportes de
   la persona, igual que "Sueldo y aportes" del kardex.
2. **Antes de prender "Que cada persona vea el suyo",** que contabilidad
   valide el cálculo con dos o tres casos reales (doc 19, fase 7).
   - **Por qué:** cada persona va a ver un monto. Si está mal, se pierde la
     confianza en el número, y es la base del tope de los adelantos.
3. **Para que los montos salgan,** cada persona tiene que tener en el ERP el
   salario básico (`custom_gx_basic_salary`) y la fecha de ingreso. Sin
   sueldo, la tarjeta lo dice y los montos quedan en cero.

### Fase 7b · Adelantos de sueldo

0. **RRHH carga en el ERP el sueldo de cada persona:** salario básico, bono
   de antigüedad y los aportes que le corresponden (en la ficha laboral del
   empleado).
   - **Por qué primero:** revisado el 2026-10-05, las 48 personas activas
     tienen todo en 0. Sin sueldo, nadie puede pedir un adelanto y el
     finiquito sale en cero. La app ya los lee; solo falta cargarlos.

1. **Contabilidad elige la cuenta de los adelantos** y la pone en la compañía
   del ERP: "Cuenta de anticipo de empleados por defecto", en la pestaña de
   RRHH y planilla.
   - **Por qué:** la app no elige la cuenta. El ERP exige que sea "por
     cobrar".
   - **Lo que hay hoy:** "1010211002 - ANTICIPO DE SUELDOS Y SALARIOS" no
     tiene tipo; contabilidad tiene que ponerle "por cobrar". La de la
     compañía es "1610 - Avances de Empleado", de tipo "por pagar", y viene
     de fábrica del ERP.
2. **Darle el rol "Expense Approver" al usuario de integración**
   (`asistencia@gemmatex.com.bo`). En `gemmatex-dev` ya está, y con él se
   probó el camino completo (doc 22, fase 7b).
   - **Por qué:** sin ese rol, el ERP no deja crear ni leer adelantos. La
     cola muestra "Al usuario de integración le falta permiso en el ERP".
3. **Prender "Mandar los anticipos y préstamos aprobados al ERP"** (Integraciones → Anticipos y préstamos).
   Se manda en el momento de aprobar: lo aprobado antes de prenderla queda solo en la app.
4. **"Pedir adelantos de sueldo" ya viene prendido para todos** (desde el
   2026-10-05). Si contabilidad todavía no validó el cálculo del tope, se
   puede apagar por rol en Configuración → Permisos.
   - **Por qué:** el tope sale del finiquito estimado (doc 19, fase 7).
5. **Finanzas paga desde el ERP:** el adelanto aparece como "Adelanto de
   empleado", confirmado y sin pagar. Desde ahí hace el pago.
   - **Por qué:** así queda el movimiento de caja o banco, y la app ve que
     ya se pagó.

### Fase 5 · Descuentos del mes

0. **Antes, lo de la fase 7b, paso 0:** el sueldo de cada persona en el ERP.
   Sin sueldo, el descuento de esa persona no se manda ("No tiene sueldo
   cargado en el ERP").
1. **La planilla en el ERP de producción.** En `gemmatex-dev` es la "Planilla
   del mes" de la app `gemmatex_inventory`, con la que se probó (doc 22, fase
   5).
   - **Por qué:** el ERP solo acepta un descuento de quien tiene asignación
     salarial, y esa asignación la crea la planilla al armar los borradores.
2. **Contabilidad crea tres conceptos** (Componente Salarial, tipo
   "Deducción"), con estos nombres exactos y su cuenta:
   - "Descuento por atrasos" y "Descuento por inasistencias": la cuenta de
     sueldos;
   - "Adelanto de sueldo": la cuenta de anticipos de la fase 7b, paso 1.
   - **Por qué:** la app los manda por nombre. En `gemmatex-dev` se usaron
     "5020101001 - SUELDOS Y SALARIOS" y "1610 - Avances de Empleado".
3. **Darle "Cancelar" a HR Manager en "Salario Adicional"** (administrador
   de permisos de rol).
   - **Por qué:** de fábrica solo System Manager puede anular un Salario
     Adicional. Sin ese permiso, una corrección de RRHH después de mandar no
     se aplica: la app lo avisa y deja el anterior. No hace falta darle
     System Manager al usuario de integración.
4. **Decidir dos cosas con RRHH y contabilidad** (ADR-061):
   - la base del día: el básico más el bono de la ficha, como hoy, o el
     total ganado de la planilla;
   - los días sin goce: hoy la planilla paga 30 y RRHH los resta a mano.
5. **Cada mes:**
   1. borradores de la planilla en el ERP;
   2. Descuentos del mes → "Mandar a la planilla del ERP";
   3. confirmar la planilla.

### Fase 7c · Préstamos en cuotas

1. **Contabilidad crea el concepto "Cuota de préstamo"** (Componente Salarial,
   tipo "Deducción"), con la misma cuenta de anticipos que "Adelanto de
   sueldo".
   - **Por qué:** la app manda cada cuota con ese nombre, ligada al adelanto
     del ERP, así la planilla cancela el anticipo.
2. **Lo demás es lo de la fase 7b** (rol "Expense Approver", la cuenta de la
   compañía y "Anticipos y préstamos" prendido en Integraciones) y lo de la fase 5 (la Planilla del mes).
3. **"Pedir préstamos en cuotas" viene prendido para todos.** Si contabilidad
   todavía no dijo cuánto se puede descontar por mes, se puede apagar por rol
   en Configuración → Permisos.

### Fase 8 · Horas extra (ADR-070)

1. **El ERP de producción con la versión de `gemmatex_inventory` que tiene
   el contrato E6** (`main` de ERP-CAMBIOS del 2026-10-13 o posterior):
   el método `rrhh.payroll.api.integration_overtime` y el doctype
   "Gemmatex Overtime". Después de actualizar, `bench --site <sitio>
   migrate`; si el doctype no aparece, correr `overtime.install()` desde
   la consola del bench.
   - **Por qué:** sin esa parte, "Mandar a la planilla" manda los
     descuentos y avisa "Este ERP todavía no recibe horas extra". No se
     pierde nada: se vuelve a mandar cuando esté.
2. **El usuario de integración con el rol "HR Manager"** (ya lo tiene desde
   la fase 5).
   - **Por qué:** el método lo exige.
3. **La migración de la app** (`20261013170000_horas_extra`, la tabla
   `hora_extra`) la aplica `deploy.sh` como siempre.
4. **Revisar las reglas en Configuración → Horas extra** con RRHH: valor
   hora (básico ÷ 30 ÷ 8), recargos, tope de 2 h, mínimo de 30 min,
   redondeo de 15 y plazo de 30 días vienen de fábrica.
5. **Cada mes, antes de que contabilidad confirme la planilla:** resolver
   los pedidos que esperan y mandar. Lo que llegue después de confirmar la
   boleta queda "fuera" y se carga a mano en Nómina del mes siguiente (doc
   31).

### Fase 9 · Permisos sin goce por horas (ADR-096)

1. **El ERP de producción con la versión de `gemmatex_inventory` que tiene
   el contrato E7** (la de la sesión ERP del 2026-10-29 o posterior): el
   método `rrhh.payroll.api.integration_unpaid_hours`, el registro "Gemmatex
   Unpaid Hours" y el campo de la boleta `custom_gx_unpaid_hours` ("Horas sin
   goce"). Después de actualizar, `bench --site <sitio> migrate`.
   - **Por qué:** sin esa parte, "Mandar a la planilla" manda lo demás y
     avisa "Este ERP todavía no recibe horas sin goce". No se pierde nada:
     se vuelve a mandar cuando esté.
2. **El usuario de integración con "HR Manager"** (ya lo tiene): el método
   lo exige, como E6.
3. **La migración de la app** (`20261029150000_permiso_por_horas`: la mitad
   del medio día, las horas y los minutos del permiso, y `huella` en
   `descuento_mes`) la aplica `deploy.sh` como siempre.
4. **Probado en `gemmatex-dev` (2026-10-29):** el método responde a nuestro
   usuario y rechaza, con el nombre del trabajador, un total que no es la
   suma, una fecha de otro mes, una hora mal escrita y más de 8 h en un día.

### Fase 10 · Descuentos para acordar y canjes de vacaciones (ADR-112)

1. **Primero el ERP, con la versión de `gemmatex_inventory` que acuerda los descuentos**
   (su contrato E8 del 11/11/2026): `rrhh.payroll.api.integration_penalties`, el registro
   "Gemmatex Attendance Penalty", el acuerdo "Gemmatex Penalty Agreement" y
   `rrhh.payroll.api.integration_vacation_exchanges`. Después, `bench --site <sitio> migrate`.
   - **Por qué el orden:** la app pregunta al empezar "Mandar" (con un envío vacío) si el ERP
     acuerda. Si no tiene el método, sigue con el Salario Adicional de antes; así no se rompe
     nada si la app llega primero. Pero con el ERP nuevo, la primera vez que se manda cada
     persona la app anula sus DEATR/DEINA viejos del mes (boleta sin confirmar) y manda la
     propuesta.
2. **El usuario de integración con "HR Manager"** (ya lo tiene), como E6 y E7.
3. **La migración de la app** (`20261111180000_canje_vacaciones`: el tipo de ajuste
   `canje_descuento`, `referencia` y el autor opcional en `vacacion_ajuste`) la aplica
   `deploy.sh` como siempre.
4. **Los canjes** llegan solos cada 10 minutos (con la integración prendida): un ajuste que
   resta por acuerdo "Vigente", y se quita si cambia de estado. Con la opción "vacaciones"
   prendida bajan también la asignación que se manda al ERP (el finiquito la usa).

### Fase 11 · El ERP lee la app con una llave (ADR-118)

Es el otro sentido: lo que el ERP consulta de la app. El paso a paso completo está en
[`34_GUIA_LLAVE_DE_INTEGRACION.md`](34_GUIA_LLAVE_DE_INTEGRACION.md), sección 9.

1. **Primero la app.** La migración `20261116160000_llave_integracion` la aplica
   `deploy.sh`. Sin llaves creadas no cambia nada.
   - **Por qué el orden:** el ERP con los campos nuevos vacíos sigue entrando con su
     usuario de consulta, así que cualquiera de los dos puede llegar primero; pero la
     llave solo se puede crear con la app nueva.
2. **El ERP con la versión que tiene clave y secreto** en RRHH › Configuración › Conexión
   con la app de asistencia.
3. **Crear la llave en la web de producción** (Configuración → Integraciones → Crear
   llave) y escribir la clave y el secreto en el ERP en ese momento. El secreto se ve una
   sola vez y no pasa por chat ni por archivos.
4. **Probar** con «Probar conexión» del ERP y mirar el último uso en la lista de llaves.
5. **Después de unos días,** desactivar en la app la cuenta de consulta del ERP.

### Fase 12 · Los permisos de cada rol desde el ERP (ADR-119)

Sin migración y apagado mientras el ERP no mande su bloque `app_permissions`. Necesita
la Fase 11 (la pantalla del ERP lee el catálogo con la llave) y la casilla de ajustes de
la integración prendida. Lo que la app tenía configurado no se borra: vuelve a regir si
el ERP apaga su interruptor.

- **Antes de encender el interruptor en el ERP,** traer ahí los permisos que la app
  tiene hoy (su botón lee `permisos/actual` con la llave). Si se enciende con el bloque
  vacío, todo vuelve a fábrica: se pierden los cambios por rol hechos en la app y nadie
  queda habilitado para marcar afuera.
- **Las cuentas sin vínculo** que la app tenga habilitadas para marcar afuera hay que
  vincularlas antes: salen en `sinVinculo` y el ERP no puede guardarlas.
- **El usuario de integración con "HR Manager"** (ya lo tiene): es lo que pide
  `rrhh.app_permissions.integration_set_app_permission`, el método con el que RR.HH.
  sigue habilitando gente desde la pantalla Afuera. No hace falta ningún rol nuevo.

### Fase 13 · Realinear lo guardado con el ERP (ADR-121)

**Por qué hace falta.** De cada marca, día, licencia y saldo que manda, la app guarda el
nombre del documento del ERP. El ERP de producción empezó de cero su numeración el
13/10/2026 (su primera marca es `EMP-CKIN-10-2026-000001`, de ese día a las 10:51) y la
app conservó lo anotado del 1 al 8 de octubre contra el ERP anterior. Por eso:

- **27.067 marcas** figuran en la app como enviadas y no están en el ERP, que solo tiene
  marcas desde el 9 de octubre. De esas, 2.528 apuntan al registro de otra persona.
- **407 días** de Joel Choque Dorado (HR-EMP-00056), del 02/06/2025 al 01/10/2026,
  apuntan a documentos anulados de otra persona y no están en el ERP.
- Las licencias (153) y los saldos de vacaciones (32) sí coinciden.

**Mientras no se despliegue, no borrar marcas ni cambiar vínculos de personas en la
app:** con el código anterior, en esos 2.528 casos se borraría la marca de otra persona.

#### Ensayado el 2026-11-17

Con una copia de la app (10:39) y otra del ERP (10:36) del mismo día, cargadas en el
ambiente de pruebas:

| Paso | Resultado |
|---|---|
| Migraciones al arrancar la app | 64 aplicadas, la última `llave_integracion`. Sin errores |
| Lista en seco | Saldos 32 de 32 y licencias 153 de 153 emparejados, 0 cambios. Días: 10.488 emparejados, 407 por mandar, ninguno distinto. Marcas: 4.370 ya están, 27.067 por mandar |
| Aplicar | 11:19:54. Las marcas entraron de a 100: 27.067 en 5 min 30 s, 0 con error. Los 407 días entraron en la primera vuelta, a los 2 minutos, 0 con error |
| Lista en seco después | Nada por mandar, cambiar ni anular |
| Control | Días: 10.895 en los dos. Saldos: 32 personas con el mismo saldo. Los últimos 14 días, iguales día por día |

#### Paso a paso en producción

1. **Copia de las dos bases** (app y ERP), del mismo momento.
2. **Desplegar el ERP y después la app** (`deploy.sh`). La app trae la protección que
   impide escribir sobre el documento de otra persona; desde ese momento ya no hay riesgo
   aunque todavía no se realinee.
3. **Comprobar la conexión:** Configuración → Integraciones → ERPNext → «Probar conexión»
   tiene que decir «Conectado como …».
4. **Lista en seco** (solo lee los dos lados). Desde una PC con el repositorio, con la
   cuenta de quien administra la app; la cuenta va por variables y no se guarda:

   ```bash
    PW_EMAIL=<correo> PW_CLAVE=<clave> node tools/realinear-erp/realinear.cjs https://asistencia.gemmatex.store ~/realinear --produccion
   ```

   (El espacio al inicio evita que la línea quede en el historial de la terminal.)
5. **Mirar la lista antes de aplicar.** Tiene que parecerse a la del ensayo:
   - saldos y licencias: 0 cambios;
   - días: unos 407 por mandar, todos de HR-EMP-00056, y **0 distintos**;
   - marcas: unas 27.000 por mandar, todas anteriores al 09/10/2026;
   - **0 días que chocan con una licencia del ERP.**

   Si aparece algo más (días distintos, licencias por mandar, otra persona), no aplicar:
   primero entender por qué.
6. **Aplicar**, fuera del horario de marcación, con la misma línea más `--aplicar`.
7. **Seguir el avance** en Integraciones → Marcas («por mandar» baja hasta 0 en unos
   minutos) y Días calculados.
8. **Volver a sacar la lista en seco:** tiene que dar todo en 0.
9. **Control de cada noche → «Revisar ahora».**

#### Lo que se vio en los ensayos y cómo evitarlo

| Lo que pasó | Dónde | Por qué | Qué hacer en producción |
|---|---|---|---|
| La app cambió los días de vacación de otra persona e intentó anular dos asignaciones ajenas | Pruebas, 16/11, antes de este trabajo | El ERP se había reemplazado por una copia y la app usó los nombres anotados del anterior | Ya no puede pasar: antes de cambiar o anular, la app comprueba de quién es el documento. Desplegar antes de tocar nada |
| El ERP rechazó a la app (401) | Pruebas, cada vez que se cargó una copia del ERP | La copia trae el secreto de API cifrado con la clave del otro servidor | No aplica a producción. En pruebas: generar el secreto de nuevo y ponerlo en el `.env` |
| En 93 días la app habría mandado una falta encima de unas vacaciones | Primer ensayo, con la app de pruebas más vieja que el ERP | El ERP tenía licencias que esa app no conocía | Ya no puede pasar: un día con licencia en el ERP no se pisa. En la lista en seco tiene que salir **0** |
| 27 días distintos entre la app y el ERP | Primer ensayo | La app de pruebas tenía un horario viejo de Cochabamba | Los días distintos no se reescriben salvo que se pida. En la lista en seco tiene que salir **0** |
| La app iba a reintentar el permiso Nº 56 y, antes, anular la asistencia de ese día | Ensayo con las copias de hoy | La realineación trataba un rechazo conocido del ERP como «por mandar» | Corregido: los rechazos ya conocidos se conservan. En la lista aparece como «se conserva sin documento» |
| El ERP devolvió un bloqueo pasajero (`QueryDeadlockError`) | Primer ensayo, una vez | Una licencia se creó mientras entraban las marcas | La app espera un minuto y reintenta sola. En el ensayo final no pasó. Aplicar fuera del horario de trabajo |
| El paso que pone la clave de desarrollo falló | Al cargar la copia en pruebas | El programa se copió a una carpeta desde donde no encontraba sus librerías | Solo de pruebas, ya corregido. En producción las claves no se tocan |
| Una copia de producción en pruebas puede avisar a celulares reales | Al cargar la copia en pruebas | El ambiente de pruebas tiene Firebase configurado | Solo de pruebas: el procedimiento borra los avisos antes de arrancar |

#### Lo que el control va a seguir mostrando después

No lo causa la realineación; ya está así en producción. Con esto el control queda en
«hay diferencias» hasta resolverlo:

| Qué dice | Qué es | Cómo se resuelve |
|---|---|---|
| «El ERP tiene 1 marca que la app no tiene anotada» | `EMP-CKIN-10-2026-000351`: una marca del celular de HR-EMP-00016 del 12/10/2026 a las 15:39, que en la app ya no existe | Borrarla en el ERP, si corresponde |
| «1 permiso con error» | El permiso Nº 56 (HR-EMP-00005, 28/10, sin goce de medio día): la planilla de octubre ya estaba procesada | Descontarlo a mano en la planilla siguiente; no se puede mandar |
| «3 contactos que el ERP no aceptó» | El ERP los rechazó porque a la ficha le faltaba el Género (HR-EMP-00047, HR-EMP-00025 y HR-EMP-00009) | El 17/11 se cargó el Género en todas las fichas activas del ERP, en pruebas y en producción. En el ensayo, con «Reintentar todos» en Integraciones → Contacto pasaron los tres. **En producción falta tocar ese botón** |

#### Volver atrás

Realinear solo cambia lo que la app tiene anotado; lo que escribe en el ERP son marcas y
días que el ERP no tenía. Para deshacerlo: restaurar la copia del ERP del paso 1, y en la
app las cuatro tablas `erp_vacacion`, `erp_permiso`, `erp_asistencia` y `erp_marca` desde
la copia de la app.

## 4. Qué no se lleva a producción

| Qué | Por qué no |
|---|---|
| `.env.erp` y la clave de `gemmatex-dev` | Son de desarrollo; producción tiene su usuario y su clave |
| La base 8083 (vínculos, datos traídos, marcas mandadas) | Es una copia de desarrollo con datos de prueba |
| `docker/compose.erp.yml` | Es solo para el segundo entorno de desarrollo |
| `docker/erp-proxy-prueba.mjs` | Es un intermediario de prueba: no escribe en el ERP |
| `scripts/dev/*.sql` | Cargan datos de prueba (nunca en producción) |
| El usuario `integracion.asistencia@gemmatex.test` | Existe solo en `gemmatex-dev` |
| La llave «ERP de pruebas (dev)» y su archivo `llave-erp-dev.txt` | Es de la base 8083; producción crea la suya en su pantalla |
| `tools/llave-integracion/*.cjs` y `limpiar.sql` | Solo corren contra `127.0.0.1`: crean y borran llaves de prueba |

## 5. Cómo volver atrás en producción

- **Apagar la integración:** la app sigue sola, como hoy. Lo que estaba en
  camino queda esperando.
- **Sacar del ERP las marcas que mandó la app:** todas tienen como dueño al
  usuario de integración, así que se filtran por él y se borran. También se
  puede restaurar la copia del ERP.
- **Sacar las licencias que mandó la app:** se anulan (el ERP anula sus días
  "On Leave") y se vacía `erp_permiso`.
- **Sacar las asistencias que mandó la app:**
  - son las de ese mismo dueño: se anulan y después se borran;
  - después hay que vaciar `erp_asistencia`, para que la app no crea que
    siguen allá;
  - o se restaura la copia del ERP.
- **Deshacer los datos traídos a las fichas:** el valor anterior de cada
  campo está en la auditoría (`erp.traer_datos`). También se puede restaurar
  la copia de la app.
- **Recuperar lo que se borró por ser solo del ERP** (fase 1e): solo con la
  copia de la app, o volviéndolo a cargar desde el ERP. A propósito, la
  auditoría no lo guarda.

### Fase 14 · Asuetos y feriados desde el ERP (ADR-123, 2026-11-18)

**Asuetos.** La app lee `integration_asuetos` con la integración prendida, sin depender de los
ajustes (ver ADR-123). Se ensayó en 8083 con cuatro casos «PRUEBA» del ERP de pruebas
(CAL-00001 a CAL-00004). Resultados:
- El asueto sobre un feriado deja mandar al feriado.
- El de día completo deja el día sin falta.
- El de media jornada en CBBA espera solo la mañana.
- El de «Mujeres» del sábado 14/11 anuló las vacaciones de ese día de Sibylle y Emma. HRMS les
  devolvió el saldo y a Jhammil y Víctor sí se les descuenta.

Herramienta: `~/Documents/APP-ASISTENCIA/integracion/ensayo-produccion/asuetos.cjs`.

**Feriados (camino b, decisión del usuario del 18/11).** Los feriados viven solo en el ERP y la
app los toma con «Tomar los ajustes de asistencia del ERP». El DS 5521 no se carga: el usuario
decidió no corregir el 23/01, 05/06, 22/06 ni el 16/07. Ensayo en 8083:
1. ERP-INTERFAZ comparó lo que publica el ERP con lo que aplica 8083. Coinciden la tolerancia,
   las ventanas y la escala de atrasos. Los 13 feriados de la app están también en el ERP, y el
   ERP suma 4 más: 16/02, 17/02, 03/04 y 04/06. Las reglas rigen desde el 18/11. Los tramos de
   horario son del 17/11, iguales a los de la app. No hay personal de confianza.
2. Antes de prender se revisaron dos cosas. Los días distintos que encontró ERP-INTERFAZ
   (12/11 y 14/11) eran los asuetos PRUEBA. Y 8083 no tenía asignaciones de horario desde
   noviembre que se fueran a perder.
3. Foto de antes y después de todos los días de 2026, con
   `ensayo-produccion/foto-dias.cjs` (`--comparar`; fotos en `ensayo-produccion/fotos/`).
   Cambiaron 268 días-persona:
   - los 4 días nuevos pasan a feriado (46 personas por día);
   - el 17 y el 18/11 cambia solo el nombre del turno («Oficina» → «Horario general»), con las
     mismas horas.

   Ningún otro día cambió.
4. La app anuló en el ERP las 87 asistencias «Ausente» de esos cuatro días y no tocó ninguna
   otra. Desde el 18/11, la vacación pide 3 días de anticipación (regla del ERP).

**En producción** se hace igual con el despliegue:
1. Comparar con ERP-INTERFAZ.
2. Sacar la foto de antes.
3. Prender los ajustes.
4. Sacar la foto de después y comparar.
5. Si algo cambia fuera de lo esperado, apagar.
