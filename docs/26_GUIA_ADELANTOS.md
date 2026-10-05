# Guía de los adelantos de sueldo

Una persona pide una parte de su sueldo antes de fin de mes. RRHH lo aprueba,
Finanzas lo paga y se descuenta del sueldo. Lo que una persona debe nunca
pasa de lo que la empresa le pagaría si se va hoy: así la empresa no pierde.
Las decisiones están en el ADR-058 (el finiquito) y el ADR-059 (los
adelantos).

## Quién hace qué

| Quién | Qué hace | Permiso |
|---|---|---|
| La persona | Pide, ve cuánto puede pedir y en qué está cada pedido. Cancela un pedido que todavía no se aprobó | "Pedir adelantos de sueldo". De fábrica no lo tiene nadie |
| RRHH | Ve las solicitudes de todos y aprueba o rechaza | "Adelantos de sueldo de todos" y "Aprobar adelantos de sueldo" |
| El admin | Ve las solicitudes, el tope y cuánto puede pedir cada uno. No aprueba | "Adelantos de sueldo de todos" |
| Finanzas | Paga desde el ERP | En el ERP |

- **Un jefe no ve** los adelantos de su gente.
- **Nadie aprueba el suyo.**
- **Se prende en Configuración → Permisos:** "Pedir adelantos de sueldo",
  para un rol o para algunas personas. Conviene esperar a que contabilidad
  valide el cálculo del finiquito.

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

## El camino de un adelanto

| Estado | Qué pasó | Quién lo cambia |
|---|---|---|
| Pedido, espera a RRHH | La persona lo pidió | La persona (o lo cancela) |
| Aprobado, falta pagar | RRHH lo aprobó | RRHH |
| Pagado, falta descontar | Finanzas lo pagó | El ERP, o RRHH a mano sin ERP |
| Descontado | Ya se devolvió todo | El ERP, o RRHH a mano sin ERP |
| Rechazado | RRHH lo rechazó, con el motivo | RRHH |
| Cancelado | La persona lo canceló antes de que se apruebe | La persona |
| Anulado en el ERP | Alguien lo anuló en el ERP | El ERP |

- **Con el ERP** (Integraciones, sección 9, prendida y la persona
  emparejada):
  - al aprobarlo, la app lo crea confirmado en el ERP como "Adelanto de
    empleado", marcado "descontar del sueldo", con el motivo y quién lo
    aprobó;
  - Finanzas lo paga desde ahí;
  - la app lee si ya se pagó y si ya se descontó. Eso no se marca a mano.
- **Sin el ERP:** RRHH marca "pagado" y "descontado" en la lista.
- **Avisos en la campana:**
  - a RRHH, cuando llega un pedido;
  - a la persona, cuando se aprueba o se rechaza.

## En el ERP y en la contabilidad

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

- **El descuento en la boleta** espera a que contabilidad arme la planilla en
  el ERP. Hasta entonces, Finanzas registra la devolución en el ERP.
- **Los préstamos** (con cuotas) todavía no están.
- **Todo queda en la auditoría:** pedir, aprobar, rechazar, cancelar y
  marcar.
