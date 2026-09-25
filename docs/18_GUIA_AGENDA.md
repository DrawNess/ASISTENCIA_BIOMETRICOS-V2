# Guía de la Agenda (qué puede hacer y hasta dónde)

Estado al 2026-09-25, rama `feat/reportes-tablero`. Sirve para revisar en
dev con las cuentas de prueba (clave de dev para todas).

## 1. Qué hay en la pantalla

- **Calendario** (día, semana, mes, lista) con capas: eventos (azul),
  citas (verde agua), tareas (color por prioridad), feriados, tus permisos
  aprobados y, si tenés gente a cargo, **Ausencias de mi equipo** (naranja,
  con interruptor). "Ver agenda de…" muestra la de un compañero: con
  detalle si es de tu equipo o tu área, como "Ocupado" si no.
- **Panel de tareas** a la derecha: tarea rápida con Enter, pendientes,
  y "del equipo" para jefes, RRHH y admin.
- Capa **Cumpleaños** (fucsia, con interruptor): la gente de tu área y, si
  sos jefe, tu equipo; RRHH y admin, toda la empresa. Sale de la fecha de
  nacimiento de la ficha; solo el nombre, sin la edad.
- Botones: **En mi celular**, **Mis citas** (si las citas están prendidas) y
  un solo **Nuevo**: el clic crea un evento; el menú ofrece tarea y cita.

## 2. Eventos

- Se crean arrastrando en el calendario o con "Agendar". Título, notas,
  lugar (sirve un enlace de videollamada), fecha y hora o todo el día.
- **Invitar por grupo del organigrama:** mi equipo, un área donde tengo
  gente, un cargo que está debajo mío, o toda la empresa (RRHH y admin).
  El selector dice cuántos tienen cuenta y avisa quiénes no la tienen
  (a esos no les llega). Se combinan con invitados sueltos.
- **Aviso de ausentes:** medio segundo después de tocar fecha, hora o
  invitados, el formulario dice quién estará de permiso ese día.
- **Avisar a los invitados:** recordatorios por evento (por defecto un día
  y quince minutos antes). Llegan a la campana de cada invitado que no
  rechazó. Los de todo el día cuentan desde las 08:00 de la empresa.
- **Repetir:** todos los días, cada semana, cada dos semanas, cada mes el
  mismo día, cada mes el mismo día de la semana, cada año; "hasta"
  opcional. Al abrir una ocurrencia: *Editar solo este día* (la separa),
  *Cancelar solo este día*, *Cancelar toda la serie*. Guardar sin separar
  cambia toda la serie.
- Los invitados responden acepta o rechaza desde el modal. Edita o cancela
  el organizador (y RRHH/admin). Avisos en la campana: invitación, cambio
  de horario, cancelación, recordatorio.

## 3. Tareas y citas

- Tareas: prioridad, fecha límite, asignar (jefes a su equipo; RRHH y admin
  a cualquiera), completar, reabrir, cancelar, pomodoro. En el calendario
  se arrastran a otro día.
- Citas: publicás una agenda con ventanas semanales y duración; otro
  reserva un hueco libre y nace un evento para los dos. Se apagan por
  empresa en Configuración → Empresa → Agenda; apagadas desaparecen de la
  pantalla y la API las rechaza.

## 4. En mi celular

Enlace privado en formato de calendario con eventos, tareas con fecha,
feriados y permisos aprobados. Copiar y pegar en Google Calendar
(computadora: Otros calendarios → Desde URL), iPhone (suscripción de
calendario) u Outlook. "Generar enlace nuevo" mata el anterior.

## 5. Para probar en dev

| Cuenta | Para qué sirve |
| --- | --- |
| gerente@gemmatex.test | tiene equipo de 12: grupos, ausencias, series |
| guadalupe@gemmatex.com | jefa por cargo, 4 operadores: equipo chico |
| rrhh@gemmatex.com.bo | recibe invitaciones; ausencias de toda la empresa |
| admin@gemmatex.com.bo | toda la empresa; alta directa de permisos |
| dan.gadiel@gemmatex.test | trabajador sin gente: no ve grupos ni ausencias |

Recorrido sugerido: (1) como gerente, arrastrar en la semana → Evento →
Invitar a "Mi equipo" → mirar el conteo → Repetir "cada semana" →
Agendar. (2) como RRHH, campana → invitación → Aceptar. (3) como admin,
Permisos → alta directa a alguien del equipo del gerente para la fecha del
evento; volver como gerente: capa de ausencias y, al editar el evento, el
aviso. (4) crear un evento para dentro de 3 minutos con aviso "al empezar"
y esperar la campana. (5) tocar una ocurrencia de la serie → Cancelar solo
este día. (6) En mi celular → Copiar → abrir el enlace en el navegador
(descarga el .ics).

## 6. Hasta dónde llega (límites hoy)

- Los avisos son solo dentro de la app: no hay correo ni WhatsApp (entrarían
  por la misma cola). No hay push al teléfono.
- Google Calendar no puede leer el enlace en dev (localhost); en producción
  sí, y relee cada varias horas. Solo lectura, sin sincronización inversa.
- Series: no existe "cambiar desde aquí en adelante"; las ocurrencias no se
  arrastran; el día de la semana se toma en horario universal, así que un
  evento de las 20:00 o más tarde cae en el día siguiente.
- Ausencias: solo permisos con fecha; las vacaciones registradas como "días
  tomados" en el saldo no tienen fecha y no aparecen.
- Los invitados por grupo se calculan al guardar; cambios posteriores del
  organigrama no tocan eventos ya creados (al editar se recalculan).
- Quien no tiene gente a cargo no ve grupos ni ausencias; un jefe solo
  invita a lo que está debajo suyo.
- Las horas se muestran en la zona del navegador.
- No hay salas ni recursos, adjuntos, ni cupos en las citas.
- Los cumpleaños salen solo de fichas con fecha de nacimiento cargada.
