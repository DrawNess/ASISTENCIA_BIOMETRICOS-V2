# Guía del kardex y los documentos

El **kardex** junta en una página todo lo de una persona, para tomar
decisiones y para imprimir. Los **documentos del expediente** dicen, de cada
papel que pide RRHH, si la persona lo tiene o no. Los dos funcionan con o sin
la integración con el ERP. Las decisiones están en el ADR-054 y en el
ADR-055.

## Dónde está

- **Kardex:** en **Empleados**, botón "Kardex" de cada fila, o en la ficha
  del trabajador, "Ver kardex".
  - Lo ve quien tiene el permiso **"Kardex del personal"** (`kardex.ver`). De
    fábrica lo tienen RRHH y admin. Se puede dar a otros en Configuración →
    Permisos, y alcanza a toda la empresa.
- **Documentos del expediente:**
  - en el kardex;
  - en la ficha, para RRHH;
  - en Mi perfil: la persona ve los suyos, solo para mirar.

## Qué muestra el kardex

| Parte | Qué hay | De dónde sale |
|---|---|---|
| Cabecera | Nombre completo, cargo, área, sucursal, estado, ingreso y antigüedad, a quién reporta, quién aprueba sus permisos, usuario, ERP y nacimiento | La ficha y el organigrama |
| Indicadores | Asistencia %, puntualidad %, salidas tempranas, horas trabajadas y extras, saldo de vacaciones | El motor de Reportes, del período elegido |
| Mes a mes | Días con marca, faltas, retrasos y minutos, salidas temprano, horas, extras, días con permiso, asistencia y puntualidad de cada mes | El motor de Reportes, un mes por vez |
| Vacaciones | Saldo, ganados, tomados, las últimas gestiones y las alertas | El cálculo de vacaciones (ley boliviana) |
| Permisos | Los del período y los que esperan aprobación, con un enlace a cada uno | Permisos |
| Sueldo | **Solo para el admin.** Con la integración: "Sueldo y aportes", leído del ERP al abrir la página. Sin ella: el salario de la ficha | El ERP o la ficha |
| Finiquito estimado | **Solo para el admin.** Lo que le pagaría la empresa si renuncia hoy, y cuánto puede deber como máximo | El sueldo (ERP o ficha) y las vacaciones de la app |
| Documentos | Los 20 requisitos del expediente: tiene, no tiene o no aplica | El kardex del ERP o la app |
| Historial | Cambios de cargo y de rol, ficha editada, datos traídos del ERP, marcas a mano, permisos, documentos y quién miró el sueldo o el finiquito, con quién y cuándo | La auditoría |

- **Cómo se calculan los porcentajes:**
  - **asistencia:** días con marca / (días con marca + faltas). Un día con
    permiso no es falta;
  - **puntualidad:** días que llegó sin retraso / días con marca.
- **El período:** por defecto, los últimos 12 meses (del 1 del mes de hace 11
  meses a hoy). También "Este año", "Año pasado" u otras fechas.
- **Imprimir:** los botones y las listas para marcar no salen en el papel.
- **Lo que no muestra:** el carnet, el contrato, el banco ni otros datos
  personales. Con el ERP conectado están solo allá (ADR-055).

## El sueldo

- **Quién lo ve:** la persona (el suyo, en Mi perfil) y el admin. Nadie más:
  ni RRHH ni un jefe, aunque se les dé el permiso "Ver sueldos".
- **Con la integración:** se lee del ERP cada vez que se abre la página y no
  se guarda en la app. Si el ERP no responde, la tarjeta lo dice y el resto
  de la página sigue.
- **Auditoría:** cuando el admin mira el sueldo de otra persona queda
  registrado y aparece en el historial del kardex.
- **Historial de pagos:** debajo, las boletas de la planilla del ERP (total
  ganado, descuentos y líquido de cada mes), leídas al momento, con el
  promedio de las 3 últimas. Mientras contabilidad no haga la planilla en el
  ERP, dice que todavía no hay boletas.

## El finiquito estimado

- **Para qué sirve:** es el tope de lo que una persona puede deber en
  adelantos y préstamos. Si se va, la deuda se descuenta de su finiquito y la
  empresa no pierde (ADR-058).
- **Qué suma** (el peor caso para la empresa es la renuncia, así que el
  desahucio no entra):
  - **indemnización:** un sueldo por año, desde los 90 días de trabajo;
  - **aguinaldo proporcional:** si trabajó más de 3 meses en el año;
  - **vacaciones:** las pendientes más las de la gestión en curso, al haber
    diario (sueldo ÷ 30). Si tomó de más, resta;
  - **sueldo del mes:** los días trabajados, menos los aportes.
- **El tope:** el menor entre 3 sueldos y el finiquito. "Puede pedir" es el
  tope menos lo que ya debe en adelantos (ver
  [`26_GUIA_ADELANTOS.md`](26_GUIA_ADELANTOS.md)).
- **El sueldo:** con la integración, el promedio del total ganado de las 3
  últimas boletas del ERP. Mientras el ERP no tenga 3 boletas, el total
  ganado actual (básico + bono). Se lee al abrir la página. Sin la
  integración, el salario de la ficha.
- **Quién lo ve:**
  - el admin, en el kardex. Queda en el historial ("Consulta de su finiquito
    estimado");
  - cada persona el suyo en Mi perfil, solo si el admin marca "Que cada
    persona vea el suyo en Mi perfil". Viene apagada: se prende cuando
    contabilidad valide el cálculo;
  - RRHH no lo ve.
- **No es un documento oficial:** el finiquito de verdad lo calcula
  contabilidad.

## Los documentos del expediente

- **Cuáles son:** los 20 del kardex del ERP (FORM_RRHH_007): fotocopia del
  carnet, formulario digital, croquis de vivienda, certificado de
  nacimiento, currículum, antecedentes, certificado médico, contrato, los
  del garante y otros.
- **Qué se ve:** de cada uno, "Tiene", "No tiene" o "No aplica", y cuántos
  tiene de los que aplican. Los archivos no están en la app.
- **Con la integración:** el estado se lee del kardex del ERP y se cambia
  allá. De ese kardex la app no lee nada más: ni notas, ni garante, ni
  historiales.
- **Sin la integración:** RRHH (`fichas.gestionar`) marca cada uno en la
  ficha o en el kardex. Queda en la auditoría.

## Límites

- **El kardex no guarda nada:** lo calcula al abrirlo. Si cambian las marcas o
  los permisos, cambia.
- **Un jefe no ve el kardex de su gente** si no tiene el permiso, y el
  permiso alcanza a toda la empresa, no solo a su equipo.
