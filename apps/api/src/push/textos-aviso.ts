/**
 * El texto de cada aviso de la campanita, para mandarlo por push (ADR-077).
 * Es el mismo que arma la app en `notificaciones_sheet.dart` (`avisoDe`): si
 * se cambia uno, se cambia el otro. La ruta es la de la app, que es donde se
 * abre al tocar la notificacion.
 */
export interface TextoAviso {
  titulo: string;
  cuerpo: string;
  ruta: string | null;
}

type Payload = Record<string, unknown>;

const TIPOS_PERMISO: Record<string, string> = {
  permiso: 'Permiso',
  vacacion: 'Vacaciones',
  permiso_goce: 'Permiso con goce',
  permiso_sin_goce: 'Permiso sin goce',
  licencia_medica: 'Licencia médica',
  a_cuenta_vacacion: 'A cuenta de vacación',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  otro: 'Otro',
};
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "2026-10-19..." → "19 oct". */
function diaMes(f: string): string {
  const [, m, d] = f.slice(0, 10).split('-');
  return `${Number(d)} ${MESES[Number(m) - 1] ?? ''}`.trim();
}

function horasTexto(h: number): string {
  const n = Math.round(h * 100) / 100;
  return `${n % 1 ? n.toFixed(1) : n} ${n === 1 ? 'hora' : 'horas'}`;
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "2026-11-14" → "viernes 14/11" (el día entero, nunca abreviado). */
function diaConNombre(f: string): string {
  const d = new Date(`${f.slice(0, 10)}T12:00:00Z`);
  return `${DIAS_SEMANA[d.getUTCDay()] ?? ''} ${corta(f)}`.trim();
}

/** "08:30" → 510. */
function aMinutos(h: string): number {
  const [hh, mm] = h.split(':').map(Number);
  return (hh ?? 0) * 60 + (mm ?? 0);
}

/** 120 → "2 horas", 45 → "45 minutos", 90 → "1 h 30 min". */
function minutosTexto(min: number): string {
  if (min < 60) return `${min} minutos`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} ${h === 1 ? 'hora' : 'horas'}`;
}

/**
 * Cuándo falta quien pide un permiso (ADR-114): "el jueves 13/11 de 08:30 a
 * 10:30, 2 horas" (o "1 h 50 min de su horario" si entra a las 08:40), "el jueves 13/11 en la mañana, medio día", "el jueves
 * 13/11, todo el día" o "3 días hábiles, del lunes 17/11 al miércoles 19/11".
 * Los avisos de antes no traen `dias`: solo las fechas, sin decir si es el día entero.
 */
export function cuandoPermiso(p: Payload): string {
  const desde = typeof p['desde'] === 'string' ? p['desde'] : null;
  const hasta = typeof p['hasta'] === 'string' ? p['hasta'] : desde;
  if (!desde || !hasta) return '';
  const horaDesde = p['horaDesde'];
  const horaHasta = p['horaHasta'];
  if (typeof horaDesde === 'string' && typeof horaHasta === 'string') {
    const min = Number(p['minutos']) || 0;
    // Si el horario no cubre todo ese rango (entra a las 08:40), se dice que es de su horario.
    const deSuHorario = min !== aMinutos(horaHasta) - aMinutos(horaDesde) ? ' de su horario' : '';
    return `el ${diaConNombre(desde)} de ${horaDesde} a ${horaHasta}${min > 0 ? `, ${minutosTexto(min)}${deSuHorario}` : ''}`;
  }
  if (p['medioDia'] === true) {
    const mitad = p['mitad'] === 'manana' ? ' en la mañana' : p['mitad'] === 'tarde' ? ' en la tarde' : '';
    return `el ${diaConNombre(desde)}${mitad}, medio día`;
  }
  const dias = typeof p['dias'] === 'number' ? p['dias'] : null;
  if (desde === hasta) return `el ${diaConNombre(desde)}${dias != null ? ', todo el día' : ''}`;
  const rango = `del ${diaConNombre(desde)} al ${diaConNombre(hasta)}`;
  if (!dias) return rango;
  const n = String(Math.round(dias * 10) / 10).replace('.', ',');
  return `${n} ${dias === 1 ? 'día hábil' : 'días hábiles'}, ${rango}`;
}

/** "empieza en 15 minutos", "es mañana", "es en 2 días". */
function cuanto(p: Payload): string {
  const m = Number(p['minutos']) || 0;
  if (p['todoElDia'] === true) return 'es mañana';
  if (m <= 0) return 'empieza ahora';
  if (m < 60) return `empieza en ${m} minutos`;
  if (m < 1440) return `empieza en ${Math.round(m / 60)} horas`;
  return `es en ${Math.round(m / 1440)} días`;
}

/** "Hoy es el cumpleaños de Ana Pérez." o "Hoy cumplen años Ana Pérez, Luis Mamani y Rosa Quispe." (ADR-092). */
export function cumpleTexto(nombres: string[]): string {
  if (nombres.length === 0) return 'Hoy hay un cumpleaños en tu equipo.';
  if (nombres.length === 1) return `Hoy es el cumpleaños de ${nombres[0]}. ¡Salúdale!`;
  const lista = `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
  return `Hoy cumplen años ${lista}.`;
}

export function textoDeAviso(plantilla: string, payload: unknown): TextoAviso {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Payload;
  const s = (k: string): string | null => {
    const v = p[k];
    return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
  };
  const de = s('de') ?? 'Alguien';
  const tipoCrudo = s('tipo');
  const tipo = tipoCrudo ? (TIPOS_PERMISO[tipoCrudo] ?? tipoCrudo.replace(/_/g, ' ')) : null;
  const titulo = s('titulo') ?? '';
  const permisos = '/registro/permisos';
  const bandeja = '/registro/permisos?tab=equipo';
  // Un anticipo o préstamo abre su detalle en la app: el pago y las cuotas (ADR-101).
  const adelanto = s('adelantoId') ? `/registro/adelanto/${s('adelantoId')}` : permisos;
  const agenda = '/agenda';
  const anuncio = s('anuncioId') ? `/anuncios?id=${s('anuncioId')}` : '/anuncios';
  const fecha = s('fecha');
  const horas = horasTexto(Number(p['horas']) || 0);
  const t = (titulo: string, cuerpo: string, ruta: string | null): TextoAviso => ({ titulo, cuerpo, ruta });
  const nombres = Array.isArray(p['nombres']) ? (p['nombres'] as unknown[]).map(String) : [];
  // Cuándo falta quien pide (ADR-114), para seguir la frase con ": …".
  const cuando = cuandoPermiso(p);
  const pide = `${de} pide ${tipo ?? 'un permiso'}${cuando ? `: ${cuando}` : ''}.`;

  switch (plantilla) {
    case 'permiso_pendiente':
      return t('Permiso por aprobar', pide, bandeja);
    case 'recordar_marcar':
      return t('Recuerda marcar', `${de} te recuerda marcar tu asistencia de hoy.`, '/registro/asistencia');
    case 'permiso_visto_bueno':
      return t('Visto bueno pendiente', `${pide} Falta tu visto bueno.`, bandeja);
    case 'permiso_sin_visto_bueno':
      return t(
        'Solicitud sin visto bueno',
        `${pide} En su sede no hay ${s('via') ?? 'quien dé el visto bueno'}: pasa directo a su jefe.`,
        null,
      );
    case 'permiso_pendiente_rrhh':
      // RRHH confirma lo que aprobo el jefe (ADR-100); la confirmacion es en la web.
      return t('Permiso por confirmar', `El permiso de ${de} (${tipo ?? 'permiso'}) espera tu confirmación${cuando ? `: ${cuando}` : ''}.`, null);
    case 'permiso_en_curso':
      // A RRHH, para que sepa lo que viene; lo confirma cuando termine el flujo (ADR-099).
      return t('Nuevo permiso en curso', `${pide} Lo confirmas cuando lo apruebe su jefe.`, null);
    case 'permiso_hoja_firmada':
      return t('Hoja firmada recibida', `${de} envió la hoja firmada de su ${tipo ?? 'permiso'}: ya la puedes registrar.`, null);
    case 'permiso_avanza':
      return t('Tu permiso avanza', `Tu solicitud${tipo ? ` de ${tipo}` : ''} pasó a la siguiente etapa.`, permisos);
    case 'permiso_aprobado':
      return t('Permiso aprobado', `Tu solicitud${tipo ? ` de ${tipo}` : ''} fue aprobada y ya vale. Cuando RR.HH. la confirme, firmas la hoja.`, permisos);
    case 'permiso_confirmado':
      // Le toca al solicitante (ADR-100): imprimir, hacer firmar y enviar la hoja.
      return t('Firma tu hoja', `RR.HH. confirmó tu solicitud${tipo ? ` de ${tipo}` : ''}. Imprime la hoja, hazla firmar y envíala desde la app.`, permisos);
    case 'permiso_registrado':
      return t('Permiso registrado', `RR.HH. registró tu solicitud${tipo ? ` de ${tipo}` : ''}.`, permisos);
    case 'permiso_aviso':
      // Al area del cargo y a la lista fija (ADR-099): solo para que se enteren.
      return t('Permiso aprobado', `${de} tiene ${tipo ?? 'permiso'}${cuando ? `: ${cuando}` : ''}.`, null);
    case 'permiso_no_registrado':
      return t('Permiso no registrado', `RR.HH. rechazó el permiso de ${de} que aprobaste: ya no vale en la asistencia.`, null);
    case 'permiso_anulado': {
      // Ya valia y dejo de valer (2026-11-02): a los que sabian que estaba aprobado.
      const rango = s('desde') && s('hasta') ? (s('desde') === s('hasta') ? ` del ${corta(s('desde')!)}` : ` del ${corta(s('desde')!)} al ${corta(s('hasta')!)}`) : '';
      return s('por') === 'rrhh'
        ? t('Permiso anulado', `RR.HH. no registró el ${tipo ?? 'permiso'} de ${de}${rango}: ya no vale en la asistencia.`, null)
        : t('Permiso anulado', `${de} canceló su ${tipo ?? 'permiso'}${rango}: ya no vale en la asistencia.`, null);
    }
    case 'permiso_hoja_de_nuevo':
      // RRHH corrigio lo confirmado: la hoja firmada ya no coincide (2026-11-02).
      return t('Firma la hoja de nuevo', `RR.HH. corrigió tu solicitud${tipo ? ` de ${tipo}` : ''}: imprime la hoja otra vez, hazla firmar y envíala.`, permisos);
    case 'permiso_rechazado':
      return t('Permiso rechazado', `Tu solicitud${tipo ? ` de ${tipo}` : ''} fue rechazada. Mira el motivo.`, permisos);
    case 'adelanto_pendiente':
      return t('Anticipo por aprobar', `${de} pide un anticipo o un préstamo.`, bandeja);
    case 'adelanto_carta':
      // La carta firmada del anticipo (ADR-102): RR.HH. ya lo puede aprobar (en la web).
      return t('Carta firmada recibida', `${de} subió la carta firmada de su anticipo o préstamo: ya lo puedes aprobar.`, null);
    case 'adelanto_aprobado':
      return t('Anticipo aprobado', 'RR.HH. aprobó tu pedido. Ahora lo paga Tesorería.', adelanto);
    case 'adelanto_rechazado':
      return t('Anticipo rechazado', 'RR.HH. rechazó tu pedido. Mira el motivo.', adelanto);
    case 'adelanto_contabilidad': {
      // Sin el punto final de la nota: la frase sigue despues de las comillas.
      const nota = s('nota') ? `: "${s('nota')!.replace(/[.\s]+$/, '')}"` : '';
      const estado = s('estado');
      // Lo aprobado por RR.HH. va directo a Tesoreria (ADR-101); "Aprobado" queda para los avisos de antes.
      const cuerpo =
        estado === 'Aprobado'
          ? 'Ya está aprobado para pagar: falta el pago en Tesorería.'
          : estado === 'Observado'
            ? `Tesorería lo observó${nota}.`
            : `Tesorería lo rechazó${nota}.`;
      return t('Tesorería y tu anticipo', cuerpo, adelanto);
    }
    case 'adelanto_movimiento': {
      const monto = s('monto') ?? '';
      const cuerpo =
        tipoCrudo === 'pago'
          ? `Tesorería te pagó ${monto}${s('desde') ? ` desde ${s('desde')}` : ''}${s('referencia') ? ` (Nº ${s('referencia')})` : ''}. Si no lo recibiste, avisa a RR.HH.`
          : tipoCrudo === 'devolucion'
            ? `Se registró tu devolución de ${monto}.`
            : `Se descontaron ${monto} de tu boleta de ${s('mesTexto') ?? 'este mes'}.`;
      return t('Tu anticipo o préstamo', cuerpo, adelanto);
    }
    case 'hora_extra_pendiente':
      return t('Horas extra por aprobar', `${de} pide el pago de ${horas} del ${fecha ? diaMes(fecha) : 'un día'}. Se aprueban en la web.`, null);
    case 'hora_extra_autorizada':
      return t('Horas extra autorizadas por tu jefe', `Tu jefe autorizó ${horas} del ${fecha ? diaMes(fecha) : 'día que pediste'}. Ahora las aprueba RR.HH.`, permisos);
    case 'hora_extra_aprobada':
      return t('Horas extra aprobadas', `RR.HH. aprobó ${horas} del ${fecha ? diaMes(fecha) : 'día que pediste'}. Van a tu boleta del mes.`, permisos);
    case 'horas_fuera_horario': {
      // Lo que decidio RR.HH. de las marcas del celular fuera del horario, a fin de mes (ADR-107).
      const cuentan = Array.isArray(p['cuentan']) ? p['cuentan'].length : 0;
      const noCuentan = Array.isArray(p['noCuentan']) ? p['noCuentan'].length : 0;
      const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;
      const mes = s('mesTexto') ?? 'el mes pasado';
      return t(
        'Tus marcas fuera del horario',
        cuentan
          ? `De ${mes}: cuentan como horas extra ${horas} (${dias(cuentan)})${noCuentan ? `; ${dias(noCuentan)} no ${noCuentan === 1 ? 'cuenta' : 'cuentan'}` : ''}. Van a tu boleta.`
          : `De ${mes}: RR.HH. revisó tus marcas fuera del horario y no cuentan como horas extra.`,
        permisos,
      );
    }
    case 'hora_extra_rechazada':
      return t('Horas extra rechazadas', `RR.HH. no aprobó las horas del ${fecha ? diaMes(fecha) : 'día que pediste'}${s('motivo') ? `: "${s('motivo')}"` : '.'}`, permisos);
    case 'tarea_asignada':
      return t('Nueva tarea', `${de} te asignó: "${titulo}".`, agenda);
    case 'evento_invitacion':
      return t('Invitación a evento', `${de} te invitó a "${titulo}".`, agenda);
    case 'evento_actualizado':
      return t('Evento actualizado', `"${titulo}" cambió.`, agenda);
    case 'evento_cancelado':
      return t('Evento cancelado', `"${titulo}" se canceló.`, agenda);
    case 'evento_recordatorio':
      return t('Recordatorio', `"${titulo}" ${cuanto(p)}.`, agenda);
    case 'cita_reservada':
      return t('Cita reservada', `${de} reservó "${titulo}".`, agenda);
    case 'cumple_equipo':
      return t('Cumpleaños hoy', cumpleTexto(nombres), agenda);
    case 'anuncio_nuevo':
      return t('Nuevo anuncio', `${de} publicó "${titulo}".`, anuncio);
    case 'anuncio_comentario':
      return t('Comentario nuevo', `${de} comentó "${titulo}".`, anuncio);
    case 'anuncio_recordatorio':
      return t('Anuncio sin leer', `Todavía no viste "${titulo}".`, anuncio);
    case 'marca_fuera_alerta':
      return t('Marca del celular para mirar', `${de} marcó desde el celular${fecha ? ` el ${diaMes(fecha)}` : ''} a las ${s('hora') ?? ''}.`, null);
    case 'marca_fuera_horario':
      return t('Marca fuera del horario', `${de} marcó ${s('donde') ?? ''}${fecha ? ` el ${diaMes(fecha)}` : ''} a las ${s('hora') ?? ''}. ¿Cuenta como hora extra?`, '/registro/fuera-horario');
    case 'marca_fuera_rechazada':
      return t('Rechazaron tu marca', `${s('por') ?? 'Tu jefe'} rechazó tu marca de las ${s('hora') ?? ''}${s('motivo') ? `: "${s('motivo')}"` : ''}.`, '/registro/asistencia');
    case 'celular_pedido':
      return t('Pide cambiar de celular', `${de} pide marcar desde ${s('nombre') ?? 'otro celular'}.`, null);
    case 'celular_resuelto':
      return t(
        'Tu celular',
        s('estado') === 'activo' ? `Ya puedes marcar desde ${s('nombre') ?? 'tu celular nuevo'}.` : `${s('nombre') ?? 'El celular'} no quedó habilitado para marcar.`,
        '/config',
      );
    case 'asueto': {
      // Un asueto aprobado en el Calendario del ERP (2026-11-18): cuando y el motivo.
      const desde = s('desde');
      const hasta = s('hasta');
      const dias = desde && hasta && hasta !== desde ? `del ${diaConNombre(desde)} al ${diaConNombre(hasta)}` : desde ? `el ${diaConNombre(desde)}` : 'un día';
      const horasAsueto = p['diaCompleto'] === false && s('horaDesde') && s('horaHasta') ? ` de ${s('horaDesde')} a ${s('horaHasta')}` : '';
      const motivo = s('detalle') ?? s('nombre');
      return t('Tienes asueto', `Tienes asueto ${dias}${horasAsueto}${motivo ? `: ${motivo}` : ''}.`, '/registro/asistencia');
    }
    // Un aviso para todos con su propio texto (2026-11-28: la versión nueva de la app).
    // Con anuncioId lleva al anuncio (amigo invisible, ADR-142).
    case 'aviso_general':
      return t(titulo || 'Aviso', s('cuerpo') ?? '', s('anuncioId') ? anuncio : null);
    default:
      return t('Aviso', 'Tienes un aviso nuevo.', null);
  }
}

/** '2026-11-10' → '10/11'. */
function corta(iso: string): string {
  return iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : iso;
}
