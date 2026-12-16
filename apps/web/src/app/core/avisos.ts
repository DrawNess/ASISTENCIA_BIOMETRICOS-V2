/**
 * Los avisos de la campana (notificaciones del outbox), en un solo lugar para
 * la campana del menu, los emergentes y el Inicio: por plantilla, el titulo,
 * el detalle armado con el payload y la ruta a la que lleva. Si el payload no
 * trae datos (notificaciones viejas), queda el texto generico.
 */

export interface NotifPayload {
  titulo?: string;
  de?: string;
  /** Donde marco: "en el reloj ILLAMPU", "desde el celular" (ADR-132). */
  donde?: string;
  /** El texto de un aviso general (aviso_general). */
  cuerpo?: string;
  tipo?: string;
  /** El cargo que da el visto bueno de la sede (ADR-097). */
  via?: string;
  /** El permiso del aviso y sus fechas (ADR-099). */
  permisoId?: number;
  /** El primer día de un permiso; en el pago de un anticipo (ADR-101), la caja o el banco. */
  desde?: string;
  hasta?: string;
  inicia?: string;
  /** En un permiso por horas (ADR-114), los minutos del horario que cubre. */
  minutos?: number;
  /** Cuándo falta quien pide un permiso (ADR-114): días hábiles, medio día o unas horas. */
  dias?: number;
  medioDia?: boolean;
  mitad?: string;
  horaDesde?: string;
  horaHasta?: string;
  todoElDia?: boolean;
  anuncioId?: number;
  eventoId?: number;
  tareaId?: number;
  /** Control de la integracion con el ERP (fase 6). */
  diferencias?: number;
  areas?: string[];
  /** Anticipos y prestamos (ADR-059). */
  adelantoId?: number;
  /** Control de cobros (ADR-064). */
  mes?: string;
  mesTexto?: string;
  cantidad?: number;
  total?: string;
  nombres?: string[];
  monto?: string;
  prestamo?: boolean;
  boleta?: string | null;
  documento?: string | null;
  /** Lo que decidio RR.HH. de las marcas del celular fuera del horario (ADR-107). */
  cuentan?: Array<{ fecha: string; horas: number }>;
  noCuentan?: string[];
  /** Marcas fuera de la oficina y celulares (ADR-066). */
  marcaId?: number;
  celularId?: number;
  fecha?: string;
  hora?: string;
  /** Horas extra (ADR-070): las horas pedidas o aprobadas del aviso. */
  horas?: number;
  alertas?: string[];
  motivo?: string | null;
  estado?: string;
  nombre?: string | null;
  /** Quien hizo algo; en permiso_anulado, 'cancelado' (el solicitante) o 'rrhh' (no lo registró). */
  por?: string;
  /** Lo que escribió Tesorería al observar o rechazar un anticipo (ADR-068, ADR-101). */
  nota?: string | null;
  /** Avisos de plata (ADR-068): lo que queda por devolver y lo que no cuadra. */
  debe?: string;
  /** El pago de Tesorería (ADR-101): el Nº de la transferencia (la caja o el banco va en `desde`). */
  referencia?: string | null;
  saldado?: boolean;
  esperado?: string;
  pagado?: string;
  /** Un asueto del Calendario del ERP (ADR-123): el motivo y si es de día completo. */
  detalle?: string | null;
  diaCompleto?: boolean;
}

/** "Tienes asueto el martes 10/11: Aniversario." — igual que el push (textos-aviso.ts). */
function asuetoTexto(p: NotifPayload): string {
  const dias =
    p.desde && p.hasta && p.hasta !== p.desde
      ? `del ${diaConNombre(p.desde)} al ${diaConNombre(p.hasta)}`
      : p.desde
        ? `el ${diaConNombre(p.desde)}`
        : 'un día';
  const horas = p.diaCompleto === false && p.horaDesde && p.horaHasta ? ` de ${p.horaDesde} a ${p.horaHasta}` : '';
  const motivo = p.detalle ?? p.nombre;
  return `Tienes asueto ${dias}${horas}${motivo ? `: ${motivo}` : ''}.`;
}

/** "2026-10-09" → "09/10" */
const diaMes = (f?: string): string => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : '');

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "2026-11-14" → "viernes 14/11" (el día entero, nunca abreviado). */
const diaConNombre = (f: string): string =>
  `${DIAS_SEMANA[new Date(`${f.slice(0, 10)}T12:00:00Z`).getUTCDay()] ?? ''} ${diaMes(f)}`.trim();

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
 * Cuándo falta quien pide un permiso (ADR-114), igual que el push de la API
 * (`cuandoPermiso` en textos-aviso.ts): "el jueves 13/11 de 08:30 a 10:30, 2
 * horas", "el jueves 13/11 en la mañana, medio día", "el jueves 13/11, todo
 * el día" o "3 días hábiles, del lunes 17/11 al miércoles 19/11".
 */
function cuandoPermiso(p: NotifPayload): string {
  const desde = p.desde;
  const hasta = p.hasta ?? desde;
  if (!desde || !hasta) return '';
  if (p.horaDesde && p.horaHasta) {
    const min = p.minutos ?? 0;
    // Si el horario no cubre todo ese rango (entra a las 08:40), se dice que es de su horario.
    const deSuHorario = min !== aMinutos(p.horaHasta) - aMinutos(p.horaDesde) ? ' de su horario' : '';
    return `el ${diaConNombre(desde)} de ${p.horaDesde} a ${p.horaHasta}${min > 0 ? `, ${minutosTexto(min)}${deSuHorario}` : ''}`;
  }
  if (p.medioDia) {
    const mitad = p.mitad === 'manana' ? ' en la mañana' : p.mitad === 'tarde' ? ' en la tarde' : '';
    return `el ${diaConNombre(desde)}${mitad}, medio día`;
  }
  if (desde === hasta) return `el ${diaConNombre(desde)}${p.dias != null ? ', todo el día' : ''}`;
  const rango = `del ${diaConNombre(desde)} al ${diaConNombre(hasta)}`;
  if (!p.dias) return rango;
  const n = String(Math.round(p.dias * 10) / 10).replace('.', ',');
  return `${n} ${p.dias === 1 ? 'día hábil' : 'días hábiles'}, ${rango}`;
}

/** "Ana Pérez pide Permiso: el jueves 13/11, todo el día." */
const pide = (p: NotifPayload): string => {
  const cuando = cuandoPermiso(p);
  return `${p.de ?? 'Alguien'} pide ${tipoPermiso(p.tipo)}${cuando ? `: ${cuando}` : ''}.`;
};

/** Un anticipo o prestamo abre su pagina en Solicitudes (ADR-063). */
const rutaAdelanto = (p: NotifPayload): string =>
  p.adelantoId ? `/permisos/adelantos/${p.adelantoId}` : '/permisos';

/** Los avisos de un mes de la planilla abren Descuentos del mes. */
const rutaDescuentos = (p: NotifPayload): string =>
  p.mes ? `/descuentos?mes=${p.mes}` : '/descuentos';

/** "la boleta de Ana" / "las boletas de 4 personas (Ana, Luis, Eva...)". */
function boletasDe(p: NotifPayload): string {
  const nombres = p.nombres ?? [];
  if (p.cantidad === 1 && nombres[0]) return `la boleta de ${nombres[0]}`;
  const lista = nombres.length
    ? ` (${nombres.join(', ')}${(p.cantidad ?? 0) > nombres.length ? '...' : ''})`
    : '';
  return `las boletas de ${p.cantidad ?? 'varias'} personas${lista}`;
}

/** "el anticipo" / "el préstamo". */
const queAdelanto = (p: NotifPayload): string => (p.prestamo ? 'el préstamo' : 'el anticipo');

/** Los avisos del tablon abren ese anuncio en su detalle. */
function rutaAnuncio(p: NotifPayload): string {
  return p.anuncioId ? `/anuncios?id=${p.anuncioId}` : '/anuncios';
}

/** Los avisos de la agenda abren ese evento (para responder, ver el cambio...) o esa tarea. */
function rutaEvento(p: NotifPayload): string {
  return p.eventoId ? `/agenda?evento=${p.eventoId}` : '/agenda';
}
function rutaTarea(p: NotifPayload): string {
  return p.tareaId ? `/agenda?tarea=${p.tareaId}` : '/agenda';
}

/** "13/10" desde una fecha ISO del payload, o "día" si no vino. */
function diaDe(f: unknown): string {
  return typeof f === 'string' && f.length >= 10 ? `${f.slice(8, 10)}/${f.slice(5, 7)}` : 'día';
}
/** "1 h 30 min" desde las horas del payload. */
function horasDe(h: unknown): string {
  const n = typeof h === 'number' ? h : Number(h);
  if (!Number.isFinite(n) || n <= 0) return 'horas extra';
  const min = Math.round(n * 60);
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return hh === 0 ? `${mm} min` : mm ? `${hh} h ${mm} min` : `${hh} h`;
}

/**
 * Texto y destino de cada aviso, por plantilla del outbox. El detalle se arma
 * con el payload (titulo, quien, tipo) para que diga de que se trata; si el
 * payload no trae datos (notificaciones viejas), queda el texto generico.
 */
const AVISOS: Record<
  string,
  {
    titulo: string;
    detalle: (p: NotifPayload) => string;
    ruta: string | ((p: NotifPayload) => string);
  }
> = {
  asueto: {
    titulo: 'Tienes asueto',
    detalle: asuetoTexto,
    ruta: '/mi-asistencia',
  },
  tarea_asignada: {
    titulo: 'Nueva tarea',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te asignó: "${p.titulo}".`
        : 'Te asignaron una tarea. Toca para verla.',
    ruta: rutaTarea,
  },
  erp_control: {
    titulo: 'Control del ERP',
    detalle: (p) =>
      p.diferencias
        ? `Anoche, la app y el ERP no coincidieron en ${p.areas?.length ? p.areas.join(', ') : 'algo'}. Toca para ver.`
        : 'El control de anoche encontró algo para revisar. Toca para ver.',
    ruta: '/configuracion?tab=integraciones&ver=control',
  },
  adelanto_pendiente: {
    titulo: 'Adelanto por aprobar',
    detalle: (p) =>
      p.de
        ? `${p.de} pide un anticipo o un préstamo. Toca para revisar.`
        : 'Hay un anticipo esperando aprobación.',
    ruta: rutaAdelanto,
  },
  // La carta firmada del anticipo (ADR-102): ya se puede aprobar
  adelanto_carta: {
    titulo: 'Carta firmada recibida',
    detalle: (p) => `${p.de ?? 'Alguien'} subió la carta firmada de su anticipo o préstamo: ya lo puedes aprobar.`,
    ruta: rutaAdelanto,
  },
  // Lo que dijo el ERP antes de pagar (ADR-068). Lo aprobado por RR.HH. va directo a Tesorería
  // (ADR-101): "Aprobado" queda para los avisos de antes.
  adelanto_contabilidad: {
    titulo: 'Tesorería y tu anticipo',
    detalle: (p) =>
      p.estado === 'Aprobado'
        ? 'Ya está aprobado para pagar: falta el pago en Tesorería.'
        : p.estado === 'Observado'
          ? `Tesorería observó el anticipo o préstamo${p.nota ? `: "${p.nota.replace(/[.\s]+$/, '')}"` : ''}.`
          : `Tesorería rechazó el anticipo o préstamo${p.nota ? `: "${p.nota.replace(/[.\s]+$/, '')}"` : ''}. Quedó anulado.`,
    ruta: rutaAdelanto,
  },
  // Cada movimiento de plata que se ve en el ERP (ADR-068): a la persona y a RRHH
  adelanto_movimiento: {
    titulo: 'Tu anticipo o préstamo',
    detalle: (p) => {
      const queda = p.saldado
        ? ' Ya no debes nada.'
        : p.debe
          ? ` Te quedan ${p.debe} por devolver.`
          : '';
      if (p.tipo === 'pago')
        return `Tesorería te pagó ${queAdelanto(p)} de ${p.monto ?? ''}${p.desde ? ` desde ${p.desde}` : ''}${p.referencia ? ` (Nº ${p.referencia})` : ''}. Si no lo recibiste, avisa a RR.HH.`;
      if (p.tipo === 'devolucion')
        return `Se registró tu devolución de ${p.monto ?? ''} en caja o banco.${queda}`;
      return `Se descontaron ${p.monto ?? ''} de tu boleta de ${p.mesTexto ?? 'este mes'}.${queda}`;
    },
    ruta: rutaAdelanto,
  },
  adelanto_movimiento_rrhh: {
    titulo: 'Anticipos y préstamos',
    detalle: (p) => {
      if (p.tipo === 'pago')
        return `Tesorería pagó ${queAdelanto(p)} de ${p.de ?? 'alguien'}: ${p.monto ?? ''}.`;
      if (p.tipo === 'devolucion')
        return `${p.de ?? 'Alguien'} devolvió ${p.monto ?? ''} de ${queAdelanto(p)} en caja o banco.`;
      if (p.cantidad === 1)
        return `Se descontó la cuota de ${p.nombres?.[0] ?? 'alguien'} en la boleta de ${p.mesTexto ?? ''} (${p.total ?? ''}).`;
      return `Se descontaron ${p.cantidad ?? 'varias'} cuotas en las boletas de ${p.mesTexto ?? ''} (${p.total ?? ''}).`;
    },
    ruta: (p) => (p.adelantoId ? rutaAdelanto(p) : rutaDescuentos(p)),
  },
  adelanto_no_cuadra: {
    titulo: 'Un estado de cuenta no cuadra',
    detalle: (p) =>
      `${queAdelanto(p).replace(/^e/, 'E')} de ${p.de ?? 'alguien'} no cuadra: por sus movimientos debe ${p.debe ?? ''} y por lo que dice el ERP, ${p.esperado ?? ''}${p.pagado && p.monto && p.pagado !== p.monto ? ` (se pagaron ${p.pagado} de ${p.monto} aprobados)` : ''}. Revísalo antes de descontar o pagar.`,
    ruta: rutaAdelanto,
  },
  adelanto_erp_distinto: {
    titulo: 'Un anticipo no coincide con el ERP',
    detalle: (p) =>
      p.motivo === 'no_esta'
        ? `${queAdelanto(p).replace(/^e/, 'E')} de ${p.de ?? 'alguien'} (${p.documento ?? ''}) ya no está en el ERP. La app no lo tocó: revísalo con Tesorería.`
        : `${p.documento ?? 'El documento'} del ERP es de ${p.motivo === 'otra_persona' ? 'otra persona' : 'otra solicitud'}, no ${queAdelanto(p)} de ${p.de ?? 'alguien'}. La app no tomó nada de ahí: revísalo con sistemas.`,
    ruta: rutaAdelanto,
  },
  adelanto_aprobado: {
    titulo: 'Adelanto aprobado',
    detalle: () => 'RR.HH. aprobó tu pedido. Ahora lo paga Tesorería.',
    ruta: rutaAdelanto,
  },
  // Horas extra (ADR-070): las pide la persona por dia, las aprueba RRHH
  hora_extra_pendiente: {
    titulo: 'Horas extra por aprobar',
    detalle: (p) =>
      p.de
        ? `${p.de} pide el pago de ${horasDe(p.horas)} del ${diaDe(p.fecha)}. Toca para revisar.`
        : 'Hay horas extra esperando aprobación.',
    ruta: '/permisos?pestana=bandeja',
  },
  hora_extra_autorizada: {
    titulo: 'Horas extra autorizadas por tu jefe',
    detalle: (p) => `Tu jefe autorizó ${horasDe(p.horas)} del ${diaDe(p.fecha)}: ahora las aprueba RR.HH.`,
    ruta: '/permisos',
  },
  hora_extra_aprobada: {
    titulo: 'Horas extra aprobadas',
    detalle: (p) =>
      `RR.HH. aprobó ${horasDe(p.horas)} del ${diaDe(p.fecha)}: van a la planilla del mes.`,
    ruta: '/permisos',
  },
  // Lo que decidio RR.HH. de las marcas del celular fuera del horario, a fin de mes (ADR-107).
  horas_fuera_horario: {
    titulo: 'Tus marcas fuera del horario',
    detalle: (p) => {
      const cuentan = Array.isArray(p.cuentan) ? p.cuentan.length : 0;
      const noCuentan = Array.isArray(p.noCuentan) ? p.noCuentan.length : 0;
      const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;
      const mes = typeof p.mesTexto === 'string' ? p.mesTexto : 'el mes pasado';
      return cuentan
        ? `De ${mes}: cuentan como horas extra ${horasDe(p.horas)} (${dias(cuentan)})${noCuentan ? `; ${dias(noCuentan)} no ${noCuentan === 1 ? 'cuenta' : 'cuentan'}` : ''}. Van a tu boleta.`
        : `De ${mes}: RR.HH. revisó tus marcas fuera del horario y no cuentan como horas extra.`;
    },
    ruta: '/permisos',
  },
  hora_extra_rechazada: {
    titulo: 'Horas extra rechazadas',
    detalle: (p) =>
      `RR.HH. no aprobó las horas extra del ${diaDe(p.fecha)}${p.motivo ? `: "${p.motivo}"` : ''}.`,
    ruta: '/permisos',
  },
  cobros_sin_mandar: {
    titulo: 'Descuentos por mandar',
    detalle: (p) =>
      `${p.cantidad === 1 ? 'Un anticipo o préstamo pagado' : `${p.cantidad ?? 'Varios'} anticipos o préstamos pagados`} sin mandar a la planilla de ${p.mesTexto ?? 'este mes'} (${p.total ?? ''}). Mándalos antes de confirmarla.`,
    ruta: (p) => (p.mes ? `/descuentos?mes=${p.mes}` : '/descuentos'),
  },
  cobro_fuera: {
    titulo: 'Una boleta salió sin descontar',
    detalle: (p) =>
      `La boleta de ${p.mesTexto ?? ''} de ${p.de ?? 'alguien'} se confirmó sin ${p.prestamo ? 'la cuota del préstamo' : 'el anticipo'} (${p.monto ?? ''}).${p.documento ? ` Hay que anular ${p.documento} en el ERP.` : ' Va en la planilla siguiente.'}`,
    ruta: rutaDescuentos,
  },
  // El control de cada dia sobre las sanciones y las boletas (ADR-068)
  descuentos_con_error: {
    titulo: 'Descuentos que no llegaron al ERP',
    detalle: (p) =>
      `Hay descuentos de ${p.mesTexto ?? 'este mes'} que no llegaron al ERP o no se pudieron cambiar, en ${boletasDe(p)}. Vuelve a mandarlos antes de confirmar la planilla.`,
    ruta: rutaDescuentos,
  },
  sanciones_fuera: {
    titulo: 'Una boleta salió sin la sanción',
    detalle: (p) =>
      `${boletasDe(p).replace(/^l/, 'L')} de ${p.mesTexto ?? ''} se ${p.cantidad === 1 ? 'confirmó' : 'confirmaron'} sin el descuento por atrasos o faltas que decidió RR.HH.`,
    ruta: rutaDescuentos,
  },
  boleta_dias_distintos: {
    titulo: 'Días u horas sin goce distintos',
    detalle: (p) =>
      `${boletasDe(p).replace(/^l/, 'L')} de ${p.mesTexto ?? ''} no ${p.cantidad === 1 ? 'tiene' : 'tienen'} los mismos días u horas sin goce que la app. Revísalo antes de confirmar la planilla.`,
    ruta: rutaDescuentos,
  },
  marca_fuera_alerta: {
    titulo: 'Marca de afuera para mirar',
    detalle: (p) =>
      `${p.de ?? 'Alguien'} marcó desde el celular el ${diaMes(p.fecha)} a las ${p.hora ?? ''}${p.alertas?.length ? `: ${p.alertas.join('; ').toLowerCase()}` : ''}.`,
    ruta: '/marcas-fuera',
  },
  aviso_general: {
    titulo: 'Aviso',
    detalle: (p) => `${p.titulo ? p.titulo + ': ' : ''}${p.cuerpo ?? ''}`,
    // Con anuncioId lleva al anuncio (amigo invisible, ADR-142).
    ruta: (p) => (p.anuncioId ? rutaAnuncio(p) : '/'),
  },
  marca_fuera_horario: {
    titulo: 'Marca fuera del horario',
    detalle: (p) =>
      `${p.de ?? 'Alguien'} marcó ${p.donde ?? ''} el ${diaMes(p.fecha)} a las ${p.hora ?? ''}. Decide si cuenta como hora extra.`,
    ruta: '/marcas-fuera?tab=horario',
  },
  marca_fuera_rechazada: {
    titulo: 'Marca rechazada',
    detalle: (p) =>
      `${p.por ?? 'Tu jefe'} rechazó tu marca del ${diaMes(p.fecha)} a las ${p.hora ?? ''}${p.motivo ? `: "${p.motivo}"` : ''}. Ese día se recalcula sin ella.`,
    ruta: '/mi-asistencia',
  },
  celular_pedido: {
    titulo: 'Cambio de celular',
    detalle: (p) =>
      `${p.de ?? 'Alguien'} pide marcar desde ${p.nombre ?? 'otro celular'}${p.motivo ? `: "${p.motivo}"` : ''}.`,
    ruta: '/marcas-fuera?tab=celulares',
  },
  celular_resuelto: {
    titulo: 'Tu celular',
    detalle: (p) =>
      p.estado === 'activo'
        ? `Ya puedes marcar desde ${p.nombre ?? 'tu celular nuevo'}.`
        : p.estado === 'revocado'
          ? `${p.nombre ?? 'Tu celular'} ya no está habilitado para marcar.${p.motivo ? ` "${p.motivo}"` : ''}`
          : `RR.HH. no aprobó ${p.nombre ?? 'el celular'} para marcar.${p.motivo ? ` "${p.motivo}"` : ''}`,
    ruta: '/mi-perfil',
  },
  adelanto_rechazado: {
    titulo: 'Adelanto rechazado',
    detalle: () => 'RR.HH. rechazó tu pedido. Toca para ver el motivo.',
    ruta: rutaAdelanto,
  },
  permiso_pendiente: {
    titulo: 'Permiso por aprobar',
    detalle: (p) =>
      p.de ? `${pide(p)} Toca para revisar.` : 'Hay una solicitud esperando tu aprobación.',
    ruta: '/permisos',
  },
  permiso_visto_bueno: {
    titulo: 'Visto bueno pendiente',
    detalle: (p) =>
      p.de ? `${pide(p)} Falta tu visto bueno.` : 'Hay una solicitud esperando tu visto bueno.',
    ruta: '/permisos?pestana=bandeja',
  },
  permiso_sin_visto_bueno: {
    titulo: 'Solicitud sin visto bueno',
    detalle: (p) =>
      `${pide(p)} En su sede no hay ${p.via ?? 'quien dé el visto bueno'}: pasa directo a su jefe.`,
    ruta: '/permisos',
  },
  // RR.HH. confirma lo que aprobó el jefe; registra cuando llega la hoja firmada (ADR-100).
  permiso_pendiente_rrhh: {
    titulo: 'Permiso por confirmar',
    detalle: (p) =>
      p.de
        ? `El permiso de ${p.de} (${tipoPermiso(p.tipo)}) espera tu confirmación${cuandoPermiso(p) ? `: ${cuandoPermiso(p)}` : ''}.`
        : 'Un permiso espera tu confirmación.',
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos?pestana=bandeja'),
  },
  permiso_en_curso: {
    titulo: 'Nuevo permiso en curso',
    detalle: (p) =>
      `${pide(p)} Lo confirmas cuando lo apruebe su jefe.`,
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos?pestana=bandeja'),
  },
  permiso_hoja_firmada: {
    titulo: 'Hoja firmada recibida',
    detalle: (p) => `${p.de ?? 'Alguien'} envió la hoja firmada de su ${tipoPermiso(p.tipo)}: ya la puedes registrar.`,
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos?pestana=bandeja'),
  },
  permiso_confirmado: {
    titulo: 'Firma tu hoja',
    detalle: (p) =>
      `RR.HH. confirmó tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''}. Imprime la hoja, hazla firmar y envíala desde aquí o desde la app.`,
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos'),
  },
  permiso_registrado: {
    titulo: 'Permiso registrado',
    detalle: (p) => `RR.HH. registró tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''}.`,
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos'),
  },
  permiso_aviso: {
    titulo: 'Permiso aprobado',
    detalle: (p) => {
      const cuando = cuandoPermiso(p);
      return `${p.de ?? 'Alguien'} tiene ${tipoPermiso(p.tipo)}${cuando ? `: ${cuando}` : ''}.`;
    },
    ruta: '/inicio',
  },
  permiso_no_registrado: {
    titulo: 'Permiso no registrado',
    detalle: (p) => `RR.HH. rechazó el permiso de ${p.de ?? 'alguien'} que aprobaste: ya no vale en la asistencia.`,
    ruta: '/inicio',
  },
  // Ya valía y dejó de valer (2026-11-02): a los que sabían que estaba aprobado.
  permiso_anulado: {
    titulo: 'Permiso anulado',
    detalle: (p) => {
      const corta = (iso?: string) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
      const rango = p.desde && p.hasta ? (p.desde === p.hasta ? ` del ${corta(p.desde)}` : ` del ${corta(p.desde)} al ${corta(p.hasta)}`) : '';
      return p.por === 'rrhh'
        ? `RR.HH. no registró el ${tipoPermiso(p.tipo)} de ${p.de ?? 'alguien'}${rango}: ya no vale en la asistencia.`
        : `${p.de ?? 'Alguien'} canceló su ${tipoPermiso(p.tipo)}${rango}: ya no vale en la asistencia.`;
    },
    ruta: '/inicio',
  },
  // RR.HH. corrigió lo confirmado: la hoja firmada ya no coincide (2026-11-02).
  permiso_hoja_de_nuevo: {
    titulo: 'Firma la hoja de nuevo',
    detalle: (p) =>
      `RR.HH. corrigió tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''}: imprime la hoja otra vez, hazla firmar y envíala.`,
    ruta: (p) => (p.permisoId ? `/permisos/${p.permisoId}` : '/permisos'),
  },
  permiso_avanza: {
    titulo: 'Tu permiso avanza',
    detalle: (p) =>
      `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} pasó a la siguiente etapa.`,
    ruta: '/permisos',
  },
  permiso_aprobado: {
    titulo: 'Permiso aprobado',
    detalle: (p) =>
      `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} fue aprobada y ya vale. Cuando RR.HH. la confirme, firmas la hoja.`,
    ruta: '/permisos',
  },
  permiso_rechazado: {
    titulo: 'Permiso rechazado',
    detalle: (p) =>
      `Tu solicitud${p.tipo ? ` de ${tipoPermiso(p.tipo)}` : ''} fue rechazada. Toca para ver el motivo.`,
    ruta: '/permisos',
  },
  cita_reservada: {
    titulo: 'Cita reservada',
    detalle: (p) =>
      p.de && p.titulo
        ? `${p.de} reservó "${p.titulo}"${cuandoCita(p.inicia)}.`
        : 'Alguien reservó un horario contigo. Toca para verla.',
    ruta: rutaEvento,
  },
  evento_invitacion: {
    titulo: 'Invitación a evento',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te invitó a "${p.titulo}". Toca para responder.`
        : 'Te invitaron a un evento. Toca para responder.',
    ruta: rutaEvento,
  },
  evento_actualizado: {
    titulo: 'Evento actualizado',
    detalle: (p) =>
      p.titulo ? `Cambió el horario de "${p.titulo}".` : 'Cambió el horario de un evento tuyo.',
    ruta: rutaEvento,
  },
  evento_cancelado: {
    titulo: 'Evento cancelado',
    detalle: (p) =>
      p.titulo ? `Se canceló "${p.titulo}".` : 'Se canceló un evento al que estabas invitado.',
    ruta: '/agenda',
  },
  evento_recordatorio: {
    titulo: 'Recordatorio',
    detalle: (p) =>
      p.titulo
        ? `"${p.titulo}" ${cuandoRecordatorio(p)}.`
        : 'Tienes un evento pronto. Toca para verlo.',
    ruta: rutaEvento,
  },
  cumple_equipo: {
    titulo: 'Cumpleaños hoy',
    detalle: (p) => {
      const n = p.nombres ?? [];
      if (n.length === 0) return 'Hoy hay un cumpleaños en tu equipo.';
      if (n.length === 1) return `Hoy es el cumpleaños de ${n[0]}. ¡Salúdale!`;
      return `Hoy cumplen años ${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}.`;
    },
    ruta: '/agenda',
  },
  anuncio_nuevo: {
    titulo: 'Nuevo anuncio',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} publicó: "${p.titulo}".`
        : 'Hay un anuncio nuevo en el tablon.',
    ruta: rutaAnuncio,
  },
  anuncio_comentario: {
    titulo: 'Comentario nuevo',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} comentó tu anuncio "${p.titulo}".`
        : 'Comentaron un anuncio tuyo.',
    ruta: rutaAnuncio,
  },
  // El jefe o RR.HH. le recuerda marcar desde la app (Equipo, brief 7.13)
  recordar_marcar: {
    titulo: 'Recuerda marcar',
    detalle: (p) => (p.de ? `${p.de} te recuerda marcar tu asistencia de hoy.` : 'Todavía no marcaste hoy.'),
    ruta: '/mi-asistencia',
  },
  anuncio_recordatorio: {
    titulo: 'Anuncio sin leer',
    detalle: (p) =>
      p.titulo
        ? `${p.de ?? 'Alguien'} te recuerda leer "${p.titulo}".`
        : 'Tienes un anuncio sin leer en el tablon.',
    ruta: rutaAnuncio,
  },
};

/** 'licencia_medica' -> 'licencia medica' (como la ve la persona). */
function tipoPermiso(t?: string): string {
  return (t ?? 'permiso').replace(/_/g, ' ');
}

/** ISO -> ' para el 21/08 a las 09:00' en hora local (vacio si no hay fecha). */
/** "empieza en 15 minutos", "es manana", "empieza en 2 horas": segun los minutos del recordatorio. */
function cuandoRecordatorio(p: NotifPayload): string {
  const m = p.minutos ?? 0;
  if (m === 0) return 'empieza ahora';
  if (m < 60) return `empieza en ${m} minutos`;
  if (m < 1440) return `empieza en ${Math.round(m / 60)} ${m < 120 ? 'hora' : 'horas'}`;
  if (m === 1440) return p.todoElDia ? 'es mañana' : 'es mañana a esta hora';
  return `es en ${Math.round(m / 1440)} días`;
}

function cuandoCita(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  return ` para el ${dos(d.getDate())}/${dos(d.getMonth() + 1)} a las ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

export interface NotifDto {
  id: number;
  plantilla: string;
  payload: NotifPayload | null;
  leida: string | null;
  creado: string;
}

/** Plantilla + payload -> titulo, detalle y ruta listos para mostrar. */
export function resolverAviso(n: NotifDto): { titulo: string; detalle: string; ruta: string } {
  const aviso = AVISOS[n.plantilla];
  if (!aviso) return { titulo: 'Notificación', detalle: 'Tienes una novedad.', ruta: '/permisos' };
  const p = n.payload ?? {};
  return {
    titulo: aviso.titulo,
    detalle: aviso.detalle(p),
    ruta: typeof aviso.ruta === 'function' ? aviso.ruta(p) : aviso.ruta,
  };
}

/** La ruta de un aviso partida para routerLink: "/agenda?evento=3" -> { ruta: '/agenda', params: { evento: '3' } }. */
export function enlaceAviso(ruta: string): { ruta: string; params: Record<string, string> } {
  const [camino, consulta] = ruta.split('?');
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(consulta ?? '')) params[k] = v;
  return { ruta: camino ?? ruta, params };
}
