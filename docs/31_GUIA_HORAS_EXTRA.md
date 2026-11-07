# Guía de horas extra

Las horas extra se piden después de trabajarlas, por día, desde las marcas
del reloj o del celular. Las aprueba RR.HH., y las aprobadas del mes van a
la boleta del ERP con "Mandar a la planilla" de Descuentos y horas extra.
Sin pedido no hay pago. Las decisiones están en el ADR-070.

## Quién hace qué

| Quién | Qué hace | Permiso |
|---|---|---|
| La persona | Pide el pago de un día en que marcó de más (web o app del celular), y puede cancelar mientras espera | "Pedir horas extra" (Personal; viene prendido) |
| RR.HH. | Aprueba, aprueba menos horas con una nota, o rechaza con motivo. Manda el mes a la planilla | "Permisos y vacaciones: gestionar" y "Descuentos del mes" |
| RR.HH. y el admin | Cambian las reglas y la fórmula | "Reglas de horas extra" (Configuración → Horas extra) |
| Contabilidad | Arma y confirma la planilla en el ERP, donde las horas se pagan | En el ERP |

- **Nadie se aprueba sus propias horas:** las de alguien de RR.HH. las
  aprueba otra persona de RR.HH.
- **No hay etapa del jefe.** Es un pedido de pago, no un permiso.

## Qué se puede pedir

La app mira cada día del mes y calcula las **horas de más**: lo trabajado
según las marcas, menos las horas del horario. En un día de descanso o
feriado con marcas, todo lo trabajado es de más.

De esas horas se puede pedir lo que dicen las reglas de la empresa (las de
fábrica entre paréntesis):

- **Mínimo que cuenta** (30 min): menos de eso, el día no se puede pedir.
- **Redondeo** (15 min), hacia abajo: 1 h 22 min son 1 h 15 min.
- **Tope por día** (2 h, el artículo 50 de la LGT). Por defecto no aplica en
  descanso ni feriado; se puede marcar que sí.
- **Plazo para pedir** (30 días): pasado el plazo, el día ya no se puede
  pedir.
- Un día ya pedido o aprobado no se pide dos veces. Un pedido cancelado o
  rechazado deja el día libre para pedirlo de nuevo.

Se puede pedir **menos** de lo que la app propone, nunca más.

## Marcas del celular fuera del horario (ADR-107)

Quien marca desde el celular **no pide** las horas de un día en que marcó
fuera del horario: las revisa RR.HH.

- **Qué cuenta como fuera del horario:** una marca del celular antes de la
  entrada o después de la salida por más del mínimo de las reglas (30 min de
  fábrica), o cualquier marca del celular en un día sin turno, feriado o con
  permiso. El almuerzo no.
- **Dónde:** Marcas de afuera → "Fuera del horario", por mes. Cada día
  muestra las marcas (las de fuera del horario en naranja), el comentario y
  las horas que salen con las reglas.
- **Qué decide RR.HH.:** "Cuentan" (con las horas, que pueden ser otras que
  las propuestas, hasta el tope) o "No cuentan". Las que cuentan quedan como
  horas extra aprobadas y van a la planilla del mes con las demás.
- **La persona no ve nada mientras tanto.** Cuando termina el mes le llega un
  solo aviso: cuántas horas cuentan y cuántos días no. Hasta ese aviso, RR.HH.
  puede cambiar lo decidido.

## Cuánto se paga

- **Valor hora** = haber básico ÷ días del mes (30) ÷ horas de la jornada
  (8).
- **Recargo:** en día laborable, 100 % (cada hora vale el doble, artículo
  55 de la LGT); en día de descanso, 100 %; en feriado, el recargo propio
  del feriado (el que está en Configuración → Feriados; 2,0 de fábrica).
- **Monto** = valor hora × recargo × horas. Es el que la persona ve como
  "pago aproximado" al pedir y RR.HH. al aprobar. Sale del haber básico de
  la ficha (o del ERP si la ficha no lo tiene).
- **El que paga es el ERP, con su fórmula** (básico ÷ 240 × 2 × horas). Para
  que coincida, la app le manda las horas **ponderadas**: las de día
  laborable tal cual, las de descanso y feriado multiplicadas por su
  recargo ÷ 2. Así un feriado con recargo 2,0 va igual, y uno con 3,0 va por
  1,5. Las horas reales van aparte, para la planilla del Ministerio.

Todo esto se cambia en **Configuración → Horas extra** (admin y RR.HH.).
Un cambio vale para los pedidos nuevos; los ya pedidos guardan el factor y
el sueldo del momento.

## Paso a paso

1. **La persona pide.** Solicitudes → Nueva → Horas extra (en la web), o en
   la app: Nueva solicitud → Horas extra, o "Pedir el pago" desde un día de
   Asistencia con horas de más. También desde la ficha diaria de Mi
   asistencia en la web.
   - Elige el mes y ve los días con horas de más: cuánto marcó, cuánto puede
     pedir, el recargo y el pago aproximado. Los que no se pueden pedir
     dicen por qué.
   - Elige el día, ajusta las horas si quiere pedir menos y cuenta qué hizo
     en esas horas (obligatorio).
   - Le llega a RR.HH. como "Horas extra por aprobar".
2. **RR.HH. revisa**, en Solicitudes → Por aprobar, o en Descuentos y horas
   extra ("N por aprobar" en la fila de la persona, que abre el mismo
   diálogo):
   - **Aprobar** las horas pedidas, o **menos** (en el paso del redondeo)
     escribiendo por qué;
   - **Rechazar** con el motivo.

   La persona recibe el aviso y lo ve en Mis solicitudes: Enviada → RR.HH. →
   Listo, con las horas aprobadas y la nota si hubo recorte.
3. **A fin de mes, RR.HH. manda el mes** desde Descuentos y horas extra:
   "Mandar a la planilla del ERP" lleva los descuentos y, aparte, las horas
   extra aprobadas de cada persona. Lo que todavía espera no viaja: la
   pantalla avisa cuántos pedidos faltan resolver.
4. **En el ERP**, RR.HH. → Nómina muestra las horas como "Horas extra · de
   asistencia", con el detalle por día. Al guardar los borradores pasan a la
   boleta; una boleta ya en borrador se recalcula sola y avisa a RR.HH. y
   contabilidad el cambio del líquido. Si RR.HH. escribe otras horas a mano
   en el ERP, Nómina marca que difiere de lo enviado.

## Después de mandar

En la columna "En la planilla del ERP" de cada persona:

- **"Horas extra: en la boleta (2h 15m)"**: llegaron. Mandar otra vez dice
  "ya estaban". Si RR.HH. aprueba más horas después, mandar de nuevo
  **reemplaza** el mes de esa persona en el ERP.
- **"en el ERP, le falta el sueldo"**: el ERP las guardó, pero a la persona
  le falta el haber básico o la fecha de ingreso en el ERP, y la boleta no
  puede calcular el monto. Cárgalos en el ERP: la boleta las toma sola.
- **"quedó fuera de la boleta"**: la boleta del mes ya estaba confirmada y
  el ERP no la toca. Esas horas **no pasan solas al mes siguiente**: hay
  que cargarlas a mano en RR.HH. → Nómina del mes siguiente del ERP. Para
  evitarlo, resolver los pedidos antes de que contabilidad confirme la
  planilla.
- **"error al mandar"**: el ERP rechazó el envío (el mensaje dice por qué).
  Vuelve a mandar después de corregirlo.
- **"Este ERP todavía no recibe horas extra"**: al ERP le falta la parte de
  `gemmatex_inventory` con el contrato E6 (doc 23). Los descuentos sí se
  mandan.

## En la app del celular

- **Nueva solicitud → Horas extra:** el mes con flechas y los días con horas
  de más; solo se eligen los pedibles. Al elegir uno propone las horas, se
  pueden bajar, y pide el motivo. El resumen muestra el pago aproximado.
- **Registro → Asistencia:** al abrir un día con media hora o más de lo
  esperado, "Marcaste 1h 15m de más · Pedir el pago".
- **Mis solicitudes:** cada pedido con sus pasos, las horas aprobadas ("1h
  aprobadas de 1h 30m"), la nota de RR.HH. y el motivo del rechazo.
- **Avisos:** horas extra aprobadas o rechazadas. La aprobación se hace en
  la web.

## Lo que no hace

- No hay recargo nocturno ni autorización previa del jefe.
- RR.HH. no carga horas extra en nombre de otra persona: cada uno pide las
  suyas.
- No se piden horas de un día futuro ni de un día sin marcas.
