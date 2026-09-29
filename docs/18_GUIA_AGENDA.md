# Guía de la Agenda (qué puede hacer y hasta dónde)

Estado al 2026-09-29, `master` 74177b2 (Agenda v2: ADR-036 y ADR-038). Sirve
para revisar en dev con las cuentas de prueba (clave de dev para todas).

## 1. Qué hay en la pantalla

- **Barra propia:**
  - ☰ (muestra u oculta el panel izquierdo) y "+ Crear", que aparece cuando el
    panel está oculto.
  - Hoy, ‹ ›, el título del mes y una lupa que filtra por título.
  - **"Ver agenda de…":** superpone la agenda de un compañero, con búsqueda y
    una × para salir.
  - El selector de vista: Año, Mes, Semana, Día y Lista.
- **Panel izquierdo plegable:**
  - Crear y un mini calendario que lleva a la fecha.
  - "Buscar personas" (lo mismo que "Ver agenda de…").
  - **Capas** en lugar de la leyenda:
    - Mis calendarios: Eventos, Citas, Tareas y Permisos.
    - Otros calendarios: Ausencias de mi equipo (naranja), Cumpleaños (solo el
      nombre, sin la edad) y Feriados en Bolivia.

  Las capas y el panel se recuerdan en el navegador. Por debajo de 1280 px el
  panel arranca oculto. Al pie están **Mis citas** (si las citas están
  prendidas) y **En mi celular**.
- **Panel derecho:**
  - "Mis tareas": tarea rápida con Enter, Pendientes, Hechas y Equipo (jefes,
    RR.HH. y admin).
  - "Próximas ausencias" de los próximos 30 días: las del equipo para quien lo
    tiene; si no, tus permisos aprobados.
- **Vista Año,** al estilo Google: doce meses chicos.
  - Cada día con algo va en negrita, con hasta tres puntos de color.
  - Tocar un día abre un recuadro con lo que hay, más "Ver el día" y
    "Agendar".
  - El nombre del mes lleva a ese mes.
- **Vista Lista,** en tabla y centrada en las tareas:
  - **"Tareas de la semana":** marcar como hecha, tarea y nota, prioridad,
    asignada a, asignada por, fecha límite y estado.
  - **"También esta semana":** ausencias, permisos, eventos, feriados y
    cumpleaños, una fila por cada uno.
- **Qué se ve de otro** con "Ver agenda de…":
  - **Con detalle:**
    - con "Agenda de todos" (admin y RR.HH.), todo;
    - con "Agenda de mi equipo" (jefes), su gente y su área;
    - el resto, los de su misma área.
  - **Fuera de eso,** los eventos y permisos salen como "Ocupado" y las tareas
    no se ven.

### 1.1 Enlaces directos (ADR-038)

- `/agenda?evento=ID` va a la fecha del evento y lo abre.
- `/agenda?tarea=ID` abre la tarea.
- `/agenda?celular=1` abre el enlace para el teléfono.

Los usan la campanita y los avisos del Inicio. Si el evento o la tarea ya no
existen, un aviso lo dice.

### 1.2 Eventos que vienen de un anuncio

"Agregar a mi agenda" en un anuncio crea el evento en tu agenda.
- No se arrastra ni se edita, porque su fecha la pone el anuncio.
- Dice de dónde viene y tiene "Ver anuncio".
- Cancelarlo se llama "Quitar de mi agenda", y se puede volver a sumar desde
  el anuncio.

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
