# Guía de Solicitudes

Un solo lugar para pedir y seguir permisos, vacaciones, anticipos,
préstamos y horas extra. Se entra por **Solicitudes** en el menú (antes
"Permisos y vacaciones" y "Adelantos"). Las decisiones están en el ADR-063
(y el ADR-070 para las horas extra).

## Qué se pide y quién lo aprueba

| Qué | Cómo se pide | Quién aprueba | Qué decide RR.HH. |
|---|---|---|---|
| **Permiso** | Días con dos toques; con un día, medio día (mañana o tarde) o unas horas; motivo y una pista: salud, trámite, familiar o personal | El jefe (por la cadena de mando) y RR.HH. | **El tipo**, al aprobar: con goce, sin goce, licencia médica, a cuenta de vacación (no si es por horas) u otro |
| **Vacaciones** | Días con dos toques, con **3 días hábiles de anticipación** | El jefe y RR.HH. | Nada más: es vacación |
| **Anticipo** | Monto y motivo, hasta el tope | Solo RR.HH. | — |
| **Préstamo** | Monto, de 2 a 12 cuotas mensuales y motivo, hasta el tope | Solo RR.HH. | — |
| **Horas extra** | Un día del mes en que marcó de más (la app propone las horas), cuántas pide y qué hizo | Solo RR.HH. | Las horas que aprueba (puede ser menos, con una nota) |

- **La persona no elige el tipo del permiso.** Pide "Permiso" y cuenta el
  motivo. La pista no decide nada: le dice a RR.HH. de qué se trata.
- **"A cuenta de vacación" lo decide RR.HH.** Lo elige al calificar el
  permiso, y la app revisa que el saldo alcance.
- **El jefe aprueba o rechaza el permiso, sin calificarlo.** RR.HH. no puede
  dar la aprobación final sin elegir el tipo.
- **El jefe nunca ve anticipos ni préstamos.** Los ven la persona, RR.HH. y
  el admin.
- **Las horas extra tampoco pasan por el jefe:** son un pedido de pago. Se
  piden después de trabajarlas, por día, con las reglas de Configuración →
  Horas extra (mínimo, redondeo, tope, plazo). Guía
  [`31_GUIA_HORAS_EXTRA.md`](31_GUIA_HORAS_EXTRA.md).

## Cómo se cuentan los días

- **Todas las solicitudes se cuentan en días hábiles** (ADR-085): los días en
  que tenías que trabajar según tu horario, sin feriados. En Gemmatex se
  trabaja de lunes a sábado, así que el sábado cuenta y el domingo no: un
  permiso de martes a martes son 7 días hábiles, o 6 si hay un feriado en el
  medio.
- En el calendario, los días que no se trabajan (domingo, feriados y los
  libres de tu horario) se ven en gris; se pueden dejar dentro del rango, pero
  no cuentan. El total del resumen y las listas dicen "días hábiles".
- Medio día vale 0,5 y solo se puede elegir con un día. Se elige la mañana
  o la tarde: la otra mitad se trabaja y cuenta como siempre (ADR-096).
- **Unas horas** (solo permisos, un día, hasta 8 h): cuentan las horas de tu
  horario que caen dentro, sin el almuerzo. No suman días; las listas dicen
  "de 16:00 a 18:30 · 2 h 30 min". Si RR.HH. lo califica sin goce, esas horas
  se descuentan del básico en la planilla (básico ÷ 240 por hora, contrato E7
  con el ERP).

## Vacaciones: con planificación

- **Se piden con 3 días hábiles de anticipación,** para que el jefe prevea el
  reemplazo. Si pides el viernes, lo más pronto es el miércoles.
  - Los días hábiles son los de tu horario: si trabajas los sábados, el
    sábado cuenta.
  - En el calendario, los días de antes quedan tachados y no se pueden
    elegir. La API tampoco los acepta.
- **Se pueden pedir de a poco:** cada pedido es un período de la gestión. Más
  de 3 períodos en una gestión avisa a RR.HH.
- **Lo pedido y todavía sin aprobar cuenta en el saldo.** Dos pedidos a la
  vez no pueden pasarlo.
- **RR.HH. que registra una vacación por otra persona** queda libre de la
  anticipación: son vacaciones que ya pasaron o que ya se autorizaron en
  papel.
- **La anticipación se cambia** en Vacaciones → Reglas ("Pedir las vacaciones
  con estos días hábiles de anticipación"). Con 0 no hay anticipación.

## La pantalla

- **Nueva solicitud:**
  1. ¿Para quién es? RR.HH. puede elegir a otra persona; en ese caso no hay
     anticipo ni préstamo, y el permiso se registra ya con su tipo.
  2. ¿Qué necesitas? Un desplegable como el de antes, con Permiso,
     Vacaciones, Anticipo, Préstamo y Horas extra. Cada opción tiene su ícono
     y dice lo que importa: el saldo de vacaciones, la anticipación o cuánto
     puedes pedir.
  3. ¿Qué días? (permiso y vacaciones), ¿Cuánto? (anticipo y préstamo) o
     ¿Qué día? (horas extra: el mes con flechas y solo los días en que
     marcaste de más, con las horas que puedes pedir).
  4. Motivo.

  Al costado, el resumen y a quién le llega.
- **Mis solicitudes:** todo junto, agrupado en "En trámite", "Aprobadas",
  "Rechazadas" y "Canceladas". Cada fila muestra su camino:
  - permiso y vacaciones: Enviado → Jefe → RR.HH.;
  - anticipo y préstamo: Pedido → RR.HH. → Pago → Descuento;
  - horas extra: Enviado → RR.HH. → A la planilla.
- **Por aprobar:** al jefe, sus permisos y vacaciones; a RR.HH., además los
  anticipos y préstamos, con "Dentro del límite" o "Pasa el límite".
  - Al aprobar un permiso, RR.HH. elige la calificación en el mismo diálogo.
  - Las horas extra que esperan también están aquí: aprobar (con las horas,
    por si aprueba menos) o rechazar con motivo. Lo mismo se puede hacer
    desde Descuentos y horas extra.
- **Historial:** el de siempre. Debajo, para RR.HH. y el admin, "Anticipos y
  préstamos".
- **El detalle de un anticipo o préstamo** tiene el diseño del de los
  permisos:
  - el recorrido y el motivo;
  - lo descontado y lo que se mandó a cada planilla;
  - para RR.HH., lo que debe y el límite. Sin ERP, también "Marcar pagado" y
    "Marcar descontado";
  - **el estado de cuenta** (ADR-064): cada movimiento de plata con su fecha
    y lo que se debe después.

## Lo que no cambió

- **Lo ya pedido conserva su tipo.**
- **Al ERP va el tipo final:** un permiso se manda recién aprobado, y para
  entonces RR.HH. ya lo calificó.
- **El sin goce sigue llegando solo a Descuentos del mes.**
- **Las reglas de anticipos y préstamos** (tope, 90 días, cuotas) son las de
  [`26_GUIA_ADELANTOS.md`](26_GUIA_ADELANTOS.md).
