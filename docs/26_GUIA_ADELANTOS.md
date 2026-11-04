# Guía de los adelantos de sueldo y los préstamos

Una persona pide una parte de su sueldo antes de fin de mes. RRHH lo aprueba,
Finanzas lo paga y se descuenta del sueldo. Lo que una persona debe nunca
pasa de lo que la empresa le pagaría si se va hoy: así la empresa no pierde.
Las decisiones están en el ADR-058 (el finiquito), el ADR-059 (los
adelantos) y el ADR-062 (los préstamos en cuotas).

> **Desde el 2026-10-06 (ADR-063)** se piden y se siguen en **Solicitudes**:
> en la Nueva solicitud, eligiendo "Anticipo" o "Préstamo" en "¿Qué necesitas?". Cada uno
> tiene su página de detalle, y RR.HH. los aprueba desde "Por aprobar". La
> página "Adelantos" ya no está: su dirección lleva a Solicitudes. Ver
> [`28_GUIA_SOLICITUDES.md`](28_GUIA_SOLICITUDES.md).

> **Desde el 2026-11-03 (ADR-102)** todo anticipo y préstamo lleva **carta
> firmada**: después de pedirlo, la persona descarga su carta (el anticipo va
> dirigido al Jefe de RRHH y el préstamo a la empresa, con su C.I., el monto y,
> si es préstamo, la tabla de cuotas), la firma y la sube en PDF o foto. Sin la carta RR.HH. no lo aprueba; si se la dio
> en papel, RR.HH. la sube por él. La cuenta de RR.HH. se une a su persona del
> ERP en Configuración → Usuarios.

## Quién hace qué

| Quién | Qué hace | Permiso |
|---|---|---|
| La persona | Pide, ve cuánto puede pedir y en qué está cada pedido. Cancela un pedido que todavía no se aprobó | "Pedir adelantos de sueldo". De fábrica lo tienen todos |
| RRHH | Ve las solicitudes de todos, aprueba o rechaza, y responde lo que observa Tesorería | "Adelantos de sueldo de todos" y "Aprobar adelantos de sueldo" |
| El admin | Ve las solicitudes, el tope y cuánto puede pedir cada uno. No aprueba | "Adelantos de sueldo de todos" |
| Tesorería | En el ERP, Tesorería y Cajas → Pagos → RRHH → Anticipos y préstamos: lo paga con el recibo firmado (lo aprobado por RR.HH. llega directo, ADR-101), lo puede observar o rechazar, y registra las devoluciones en efectivo | En el ERP |

- **Un jefe no ve** los adelantos de su gente.
- **Nadie aprueba el suyo** ni responde por el suyo.
- **Nadie lo hace todo solo:** RRHH decide si le corresponde y Tesorería
  entrega la plata. Desde el 2026-11-03 (ADR-101) no pasa por contabilidad:
  RR.HH. ya lo aprobó.
- **Todos pueden pedir.** Para apagarlo a un rol o a una persona:
  Configuración → Permisos → "Pedir adelantos de sueldo".

## Cuánto puede pedir

- **Puede pedir** = el tope − lo que debe − lo que pidió y todavía no se
  aprobó.
- **El tope** es el menor entre:
  - **3 sueldos**: el promedio del total ganado de las últimas 3 boletas del
    ERP. Mientras el ERP no tenga 3 boletas, el sueldo actual (básico +
    bono);
  - **el finiquito estimado**: lo que le pagaría la empresa si renuncia hoy
    (indemnización, aguinaldo, vacaciones y el sueldo del mes; ver
    [`24_GUIA_KARDEX.md`](24_GUIA_KARDEX.md)).
- **No puede pedir:**
  - antes de los 90 días de trabajo. La pantalla dice desde qué día;
  - sin fecha de ingreso o sin sueldo cargado;
  - si ya llegó al tope.
- **Lo que ve cada uno:**
  - la persona ve su número;
  - RRHH ve solo "Dentro del límite" o "Pasa el límite", y lo que debe la
    persona;
  - el admin ve también el tope.
- **"Pasa el límite" no se puede aprobar.** Pasa si, desde que se pidió,
  bajó el sueldo o se aprobó otro adelanto.

## Estado de cuenta y avisos (ADR-064)

- **Cada anticipo o préstamo tiene su estado de cuenta** en su página:
  - lo pagado, lo descontado en boletas, lo devuelto en caja, lo que está en
    una planilla sin confirmar y lo que se debe;
  - abajo, cada movimiento con su fecha, su documento y el saldo después.

  Lo ven la persona, RR.HH. y el admin.
- **Si no cuadra con el adelanto,** el detalle lo dice en rojo: hay que
  revisarlo con el ERP.
- **Avisos a RR.HH. en la campana,** del control de cobros de cada día:
  - "Descuentos por mandar": algo pagado sin mandar a la planilla del mes;
  - "Una boleta salió sin descontar": la boleta se confirmó sin la cuota.
  Los mismos avisos están arriba en Descuentos del mes.
- **Cuando Tesorería observa** (p. ej. "falta la firma"), la solicitud lo
  dice arriba en naranja. RRHH responde con "Responder a Tesorería": la
  respuesta llega al ERP y vuelve a "Espera a Tesorería". Si hay que
  cambiar el monto o las cuotas, Tesorería lo rechaza y se pide de nuevo.
  Si lo vuelve a observar, se responde otra vez.
- **El pago con su asiento (ADR-101):** el estado de cuenta anota el pago
  con su comprobante (el CE del ERP), la caja o el banco y el Nº de la
  transferencia; cada cuota descontada, con el asiento de la planilla (el
  CT). Con un ERP que todavía no los da, queda el documento de pago
  (ACC-PAY-…), y se completa solo cuando llegan. El detalle muestra también
  la próxima cuota, como la da el ERP.
- **En el celular,** "Ver el pago y las cuotas" en Solicitudes (y cualquier
  aviso del anticipo) abre su pantalla: fecha, importe, caja o banco, Nº de
  transacción, comprobante, cuotas descontadas, lo que falta y la próxima
  cuota.
- **El recibo:** desde que está en el ERP, la solicitud muestra
  "Imprimir recibo" (a la persona y a RRHH). La hoja trae el monto en
  números y en letras, las cuotas y la autorización de descuento, y espacio
  para el carnet y las firmas (el carnet vive en el ERP: va en blanco). Se
  firma al recibir la plata y Tesorería la adjunta al pago: sin adjunto, el
  ERP no deja pagar un anticipo.
- **Avisos de cada movimiento de plata (ADR-068):**
  - la persona recibe uno cuando Tesorería le paga, cuando se le
    descuenta una cuota y cuando devuelve en caja, con lo que le queda por
    devolver. Si le avisan un pago que no recibió, tiene que decírselo a
    RR.HH.;
  - RR.HH. recibe los mismos (las cuotas de un mes en un solo aviso);
  - si un estado de cuenta no cuadra, RR.HH. y el admin reciben un aviso,
    y su cuota no se manda a la planilla hasta revisarlo.
- **Si el documento del ERP no es el que mandó la app** (es de otra persona,
  de otra solicitud o ya no está), la app no toca el anticipo y avisa a
  RR.HH. y al admin. Pasa si el ERP se restaura de una copia vieja.

## Préstamos en cuotas

- **Un préstamo es un adelanto que se descuenta en cuotas mensuales.** Al
  pedirlo, la persona elige "Cómo se descuenta": una vez (adelanto) o de 2 a
  12 cuotas. La pantalla muestra la cuota antes de pedir.
- **Las cuotas son iguales al centavo;** la última se lleva lo que sobre del
  redondeo. Bs 1.000 en 3 cuotas: 333,33, 333,33 y 333,34.
- **El tope es el mismo:** el préstamo cuenta entero desde que se pide, no
  cuota por cuota.
- **Lo demás es igual que un adelanto:** lo aprueba RRHH y lo paga Finanzas,
  y en el ERP es el mismo "Adelanto de empleado". En la descripción dice el
  plan ("Préstamo en 6 cuotas mensuales de Bs 500,00…").
- **Cada mes va una cuota** desde Descuentos del mes (ver
  [`27_GUIA_DESCUENTOS.md`](27_GUIA_DESCUENTOS.md)). Empieza en la planilla
  del mes en que se paga. Si la persona devuelve una parte por su cuenta,
  las cuotas que faltan se achican.
- **Queda "Descontado"** cuando las cuotas en boletas confirmadas suman todo.
  Mientras tanto dice "Descontado Bs X de Bs Y".
- **Permiso aparte:** "Pedir préstamos en cuotas". De fábrica lo tienen
  todos. Para que nadie pida dinero, hay que apagar los dos permisos.

## El camino de un adelanto

| Estado | Qué pasó | Quién lo cambia |
|---|---|---|
| Pedido, espera a RRHH | La persona lo pidió | La persona (o lo cancela) |
| Aprobado, falta pagar | RRHH lo aprobó | RRHH |
| Espera a Tesorería / Observado por Tesorería | Ya está en el ERP para pagar, o Tesorería lo observó (ADR-068, ADR-101); la nota se ve en el detalle | Tesorería, en el ERP |
| Observado → Espera a Tesorería | RRHH respondió la observación desde la solicitud; la respuesta llega al ERP | RRHH, en la app |
| Rechazado por Tesorería | Tesorería lo rechazó con un motivo: queda anulado | Tesorería, en el ERP |
| Pagado, falta descontar | Tesorería lo pagó | El ERP, o RRHH a mano sin ERP |
| Descontado | Ya se devolvió todo | El ERP, o RRHH a mano sin ERP |
| Rechazado | RRHH lo rechazó, con el motivo | RRHH |
| Cancelado | La persona lo canceló antes de que se apruebe | La persona |
| Anulado en el ERP | Alguien lo anuló en el ERP | El ERP |

- **Con el ERP** (Integraciones → 5 · Solicitudes al ERP → "Anticipos y préstamos" prendido, y la persona
  emparejada):
  - al aprobarlo, la app lo crea confirmado en el ERP como "Adelanto de
    empleado", marcado "descontar del sueldo", con el motivo y quién lo
    aprobó;
  - Tesorería lo paga desde ahí, sin pasar por contabilidad (ADR-101);
  - la app lee si ya se pagó y si ya se descontó. Eso no se marca a mano.
- **Sin el ERP:** RRHH marca "pagado" y "descontado" en la lista.
- **Avisos en la campana:**
  - a RRHH, cuando llega un pedido;
  - a la persona, cuando se aprueba o se rechaza.

## En el ERP y en la contabilidad

> **Desde el 2026-11-03 (ADR-101)** lo aprobado por RR.HH. va directo a
> Tesorería: **Tesorería y Cajas → Pagos → RRHH → Anticipos y préstamos**. Ya
> no pasa por Gastos y Presupuestos → Solicitudes de pago.
>
> **Desde el 2026-10-10 (ADR-068)** contabilidad acepta y paga desde la app
> del ERP: **Gastos y Presupuestos → Solicitudes de pago**. El adelanto va a
> **1010211002 ANTICIPO DE SUELDOS Y SALARIOS** y el préstamo a **1010205001
> CUENTAS POR COBRAR AL PERSONAL**, con el trabajador como tercero; el pago es
> Debe esa cuenta · Haber la caja o el banco elegido. Nada se paga sin que
> contabilidad lo acepte. Lo de abajo es como funcionaba antes, desde el Desk.

Verificado contra el ERP de prueba (`gemmatex-dev`) el 2026-10-05.

| Momento | Dónde | Asiento |
|---|---|---|
| 1. RRHH lo aprueba | La app crea en el ERP un **Adelanto de empleado** (Recursos Humanos), confirmado, "sin pagar" y marcado "descontar del sueldo", con el motivo y quién lo aprobó | **Ninguno**: solo registra la deuda autorizada |
| 2. Finanzas lo paga | En el adelanto, botón **"Pago"**: un Pago (Payment Entry) a nombre del empleado | **Debe** cuenta de anticipos (a nombre del empleado) · **Haber** caja o banco |
| 3a. Se descuenta en la planilla | En el adelanto, **"Deducción del salario"**: un descuento en la boleta | En el asiento de la planilla, **Haber** cuenta de anticipos (a nombre del empleado) por lo descontado |
| 3b. Lo devuelve en efectivo | En el adelanto, **"Devolución"**: un asiento contable | **Debe** caja o banco · **Haber** cuenta de anticipos (a nombre del empleado) |

- **La app lee el estado del ERP:**
  - pagado → "Pagado, falta descontar";
  - devuelto en parte → sigue "Pagado", con lo devuelto y lo que falta;
  - devuelto todo → "Descontado", y la persona vuelve a poder pedir.
- **La cuenta de anticipos** es la que la compañía tiene por defecto en el
  ERP. En `gemmatex-dev` es "1610 - Avances de Empleado", y el pago y la
  devolución funcionan con ella. Si contabilidad prefiere "1010211002 -
  ANTICIPO DE SUELDOS Y SALARIOS", primero tiene que darle tipo "Por cobrar"
  y ponerla como cuenta por defecto de la compañía.
- **Para descontar en la planilla,** contabilidad tiene que crear el concepto
  de descuento "Adelanto de sueldo" con esa misma cuenta, y armar la
  planilla. Mientras no esté, Finanzas registra la devolución (3b).
- **El usuario de integración** necesita el rol "Expense Approver". En
  `gemmatex-dev` ya lo tiene; en producción todavía no.

## Límites

- **El descuento en la boleta** va con la Planilla del mes del ERP
  (ADR-061). Si la planilla todavía no está, Finanzas registra la devolución
  en el ERP.
- **Cuánto se puede descontar por mes** según la ley boliviana lo tiene que
  confirmar contabilidad: hoy la app no pone un límite a la cuota, solo al
  total.
- **Todo queda en la auditoría:** pedir, aprobar, rechazar, cancelar y
  marcar.
