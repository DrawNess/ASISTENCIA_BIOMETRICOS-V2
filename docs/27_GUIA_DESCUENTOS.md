# Guía de los descuentos del mes (y las horas extra)

Cada mes, la app calcula las sanciones del artículo 45 del reglamento
interno (atrasos e inasistencias), junta los adelantos pagados que faltan
descontar y las horas extra que RRHH aprobó (ADR-070). RRHH los revisa, los
ajusta si hace falta y los manda a la planilla del ERP, donde entran en la
boleta. La pantalla se llama "Descuentos y horas extra" y arriba explica
en tres pasos qué hace; "¿Qué es esta pantalla?" despliega las reglas. Las
decisiones están en el ADR-061.

## Quién hace qué

| Quién | Qué hace | Permiso |
|---|---|---|
| RRHH | Revisa el mes, ajusta los días con un motivo, aprueba las horas extra que esperan y manda a la planilla del ERP | "Descuentos del mes" (Configuración → Permisos) |
| El admin | Lo mismo, y además ve los montos en Bs | Ver sueldos |
| Contabilidad | Prepara la planilla en el ERP | En el ERP |

- **Los montos los ve solo el admin,** porque salen del sueldo. RRHH ve los
  días.

## Cómo se calcula

- **Atrasos:** cuentan los minutos de la primera entrada después de los 5 de
  tolerancia, sumados en el mes. El regreso del almuerzo no cuenta.

  | Minutos de atraso en el mes | Días de sanción |
  |---|---|
  | 1 a 30 | Sin sanción |
  | 31 a 45 | Medio día |
  | 46 a 60 | 1 |
  | 61 a 90 | 2 |
  | 91 a 120 | 3 |
  | 121 o más | 4 |

- **Más de 30 minutos tarde** es medio día de inasistencia: 1 día de
  sanción. Esos minutos no suman además como atraso.
- **No venir** es un día de inasistencia: 2 días de sanción. Ya incluye el
  día no trabajado.
- **No cuentan:** los descansos, los feriados, los días con un permiso
  aprobado y los días antes de la fecha de ingreso.
- **Para revisar:** no se sancionan solos, RRHH decide.
  - Un día sin la marca de entrada pero con otras marcas (puede ser un
    olvido).
  - Un día en que nadie de la sucursal marcó: puede ser el equipo (sin luz,
    sin red, sin sincronizar), no la gente.
- **Sin ninguna marca en el mes:** no se sanciona solo, porque puede ser
  alguien que no marca.
- **Cada día de sanción vale lo que el día en la boleta** (ADR-068): básico
  más el bono de antigüedad del mes, ÷ 30, al centavo. El ERP lo da al
  mandar. Un ERP que todavía no lo da: el sueldo de la ficha ÷ 30.
- **Si no se pudo leer del ERP** las boletas o las suspensiones, la pantalla
  lo dice en rojo y no deja mandar: sin las suspensiones, un día de
  suspensión contaría como falta.
- **El mes en curso** se cuenta hasta ayer.
- **Horas extra:** no se calculan aquí. Cada persona las pide por día y
  RRHH las aprueba (guía [`31_GUIA_HORAS_EXTRA.md`](31_GUIA_HORAS_EXTRA.md)).
  La columna "Horas extra" muestra las aprobadas del mes (y "al doble" las
  ponderadas, si hay domingos o feriados) y "N por aprobar" abre el diálogo
  para resolverlas ahí mismo.

## Paso a paso, cada mes

1. **En el ERP, guarda la planilla del mes en Nómina.** Eso le da a cada
   persona su asignación salarial. Sin ella, el ERP no acepta los
   descuentos, y la app lo avisa.
2. **En la app, abre Descuentos** (menú de RRHH) y elige el mes.
   - "Solo con algo para descontar o revisar" deja a la vista lo que importa.
   - Toca a una persona para ver el detalle día por día.
3. **Con el ERP, el ajuste se hace en el ERP** (ADR-122, 2026-11-17). La app
   manda lo calculado y RR.HH. lo acuerda o lo ajusta en RR.HH. › Nómina ›
   Descuentos del mes del ERP: cambio por horas extra o días de vacación,
   horas a recuperar, condonación o cuotas. En la app, a las personas que
   están en el ERP ya no se les muestra «Ajustar la sanción» y un ajuste
   guardado antes no se aplica.

   **Un mes con la boleta ya confirmada en el ERP queda cerrado:** sus atrasos e
   inasistencias no se cobran (decisión del 18/11/2026, el caso de octubre de
   Guisela Yapiticona). Al mandar, la app los deja anotados como «no se cobran»
   y no los vuelve a dejar pendientes.

   **Sin ERP**, se ajusta en la app con "Ajustar": los días de atrasos o de
   inasistencias, de a medio día, con el motivo. Por ejemplo, una ausencia
   en el puesto con su memorándum, o una justificación. "Volver a lo
   calculado" deshace el ajuste.
4. **Mira los días sin goce.** No van como descuento: la planilla del ERP
   los resta de los días pagados (ADR-068). La app dice cuántos tiene cada
   persona ("en la planilla van 29 días pagados"), contados como la planilla:
   - sobre un mes de 30: el día 31 no cuenta, y febrero que termina sin goce
     se completa hasta el 30;
   - los que se solapan cuentan una vez, y el medio día vale 0,5;
   - también las **suspensiones** del módulo de disciplina del ERP. Un día de
     suspensión no es falta: no se sanciona.

   Si la boleta del ERP restó otros días, la app lo avisa en amarillo. Con
   un ERP que todavía no los resta solo, los resta RRHH en la planilla.
5. **Mira las horas sin goce** (ADR-096): los permisos sin goce por horas
   ("de 16:00 a 18:30"). Estos sí van con "Mandar a la planilla", porque el
   ERP no tiene licencias por horas (contrato E7, el mes entero de cada
   persona; cada envío reemplaza el anterior). La boleta los guarda en
   "Horas sin goce" y descuenta del básico cada hora (básico ÷ 240): baja el
   total ganado, los aportes y el RC-IVA. Se cuentan con los mismos cruces
   que los días: el día 31 no, un día ya entero sin goce no, y un medio día
   sin goce deja como mucho 4 h. Si la boleta restó otras horas, se avisa
   igual que con los días. Con un ERP sin esa parte, "Mandar" avisa "Este ERP
   todavía no recibe horas sin goce" y manda lo demás.

   **Los permisos por horas con goce también viajan** (ADR-122), en el mismo
   envío y marcados como con goce: el ERP los registra y no los descuenta. En
   Nómina se ven como «5,5 h con goce», con el detalle del permiso. Así queda
   registrado en el ERP todo permiso por horas, con o sin goce.
5. **"Mandar a la planilla del ERP".** Va un descuento por persona y
   concepto, con fecha del último día del mes:
   - "Descuento por atrasos";
   - "Descuento por inasistencias";
   - "Adelanto de sueldo", uno por cada adelanto pagado;
   - "Cuota de préstamo": la cuota del mes de cada préstamo pagado ("cuota 2
     de 6").

   Mandar otra vez no duplica nada. Si cambiaste los días, se reemplaza.

   **Y las horas extra aprobadas** van aparte, no como descuento: el mes
   entero de cada persona (horas ponderadas, horas reales y el detalle por
   día) al registro de horas extra del ERP, que Nómina toma como las horas
   del mes. Lo que todavía espera a RRHH no viaja: el diálogo avisa cuántos
   pedidos faltan resolver.
6. **En el ERP, confirma la Planilla del mes.** Cada boleta se recalcula y
   suma lo que mandaste.

## Los avisos (ADR-064)

- **Arriba en la pantalla:**
  - "Hay N anticipos o préstamos pagados sin mandar a esta planilla":
    mándalos antes de confirmar la planilla en el ERP;
  - "Una boleta se confirmó sin lo que había que descontar": lo que no se
    mandó pasa solo a la planilla siguiente; lo mandado que quedó fuera hay
    que anularlo en el ERP (el aviso dice cuál).
- **En la campana, todos los días desde las 8:** los mismos avisos, del mes
  anterior y del actual. "Por mandar" sale cuando ya hay borradores de la
  planilla o se acerca el fin de mes.
- **También en la campana (ADR-068),** una vez por mes y grupo de
  personas:
  - "Descuentos que no llegaron al ERP": hubo un error al mandar, o un
    cambio no se pudo hacer, y la boleta sigue abierta. Vuelve a mandar;
  - "Una boleta salió sin la sanción": la boleta se confirmó sin el
    descuento por atrasos o faltas que decidió RR.HH.;
  - "Días u horas sin goce distintos": la boleta restó otros días u horas
    sin goce que la app. Revísalo antes de confirmar la planilla.
- **Un anticipo cuyo estado de cuenta no cuadra** no se manda: queda con
  error hasta revisarlo en su página.

## Después de mandar

- **La columna ERP** dice qué documento quedó en el ERP para cada concepto,
  y si la boleta está en borrador o confirmada.
- **El adelanto queda "Descontado"** cuando su descuento entra en una boleta
  confirmada.
- **A una boleta confirmada no entra nada.** Si después hay que cambiar algo,
  va en la del mes siguiente.
- **Si un cambio no se pudo hacer** ("no se pudo cambiar"), sigue valiendo
  lo que se mandó antes. Lo normal es que al usuario de integración le falte
  permiso para anular en el ERP (doc 23, fase 5).
- **Las horas extra** tienen su propia píldora: "en la boleta (2h 15m)",
  "en el ERP, le falta el sueldo" (el ERP las guardó pero a la persona le
  falta el haber básico o la fecha de ingreso allá), o "quedó fuera de la
  boleta" (la boleta ya estaba confirmada: esas horas se cargan a mano en
  la Nómina del mes siguiente del ERP, no pasan solas). Detalle en la guía
  31.
