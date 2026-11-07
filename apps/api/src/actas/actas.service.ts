import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { UsuarioSesion } from '@asistencia/shared';
import { ESTADOS_HORA_EXTRA, factorPago, valorHora, type EstadoHoraExtra, type ReglasHorasExtra } from '@asistencia/domain';
import { PrismaService } from '../prisma/prisma.service';
import { ReportesService, type DiaReporte } from '../reportes/reportes.service';
import { HorasExtraService } from '../horas-extra/horas-extra.service';
import { VacacionesService } from '../vacaciones/vacaciones.service';
import { armarDocx, seccion, texto, titulo, type Bloque } from './docx';

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const DIAS = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];

export interface FilaActaHoras {
  fecha: string;
  diaTexto: string;
  horarioRegular: string;
  horarioTrabajado: string;
  horas: number;
  horasTexto: string;
  tipo: string;
  factor: number;
  motivo: string;
  documento: string;
}

/** Una solicitud de horas extra del periodo, para elegir cuales entran al acta (2026-10-20). */
export interface SolicitudActa {
  id: number;
  fecha: string;
  diaTexto: string;
  estado: EstadoHoraExtra;
  estadoTexto: string;
  horas: number;
  horasTexto: string;
  motivo: string;
  /** Solo las aprobadas pueden ir al acta. */
  aprobada: boolean;
  incluida: boolean;
}

export interface ActaHorasExtraDto {
  titulo: string;
  /** Todo lo pedido en el periodo (menos lo cancelado), con lo que esta en el acta marcado. */
  solicitudes: SolicitudActa[];
  lugarFecha: string;
  mesRegularizado: string;
  periodo: string;
  trabajador: { nombre: string; ci: string; cargo: string; areaDepto: string; haberBasico: number | null };
  filas: FilaActaHoras[];
  totales: { laborables: { horas: number; texto: string }; festivos: { horas: number; texto: string } };
  calculo: {
    sueldo: number | null;
    diasMes: number;
    horasDia: number;
    valorHora: number;
    factorLaborable: number;
    valorExtra: number;
    montoLaborables: number;
    factorFestivo: number;
    valorFestivo: number;
    montoFestivos: number;
    total: number;
  };
  cuenta: { banco: string; numero: string; titular: string; tipo: string };
  firmas: { trabajador: string; gerente: string; gerenteCargo: string };
}

export interface ActaVacacionesDto {
  titulo: string;
  codigo: string;
  gestion: string;
  fechaElaboracion: string;
  colaborador: { nombre: string; ci: string; cargo: string; area: string; sucursal: string; ingreso: string; antiguedad: string; contrato: string; estado: string };
  antecedentes: { desde: string; hasta: string };
  resumen: Array<{ n: number; periodo: string; antiguedad: string; generados: string; saldoAnterior: string; total: string; gozados: string; saldo: string }>;
  totales: { generados: string; gozados: string; pendientes: string; corte: string };
  detalle: Array<{ n: number; gestion: string; inicio: string; fin: string; reincorporacion: string; dias: string; documento: string }>;
  saldo: string;
  desglose: { total: string; prestados: string | null; duodecimas: string };
  documentos: string[];
  firmas: { trabajador: string; gerente: string; gerenteCargo: string };
}

/** "9 horas y 55 minutos", "1 hora", "45 minutos": sin redondear (2026-10-20). */
export function horasEnPalabras(horas: number): string {
  const min = Math.round(horas * 60);
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hh = h ? `${h} ${h === 1 ? 'hora' : 'horas'}` : '';
  const mm = m ? `${m} ${m === 1 ? 'minuto' : 'minutos'}` : '';
  return hh && mm ? `${hh} y ${mm}` : hh || mm || '0 minutos';
}

const bs = (n: number) => `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number, d = 2) => n.toLocaleString('es-BO', { minimumFractionDigits: 0, maximumFractionDigits: d });
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fechaLarga = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
const hhmm = (h: string | null | undefined) => (h ? h.slice(0, 5) : '');

/**
 * Las dos actas de RR.HH. (2026-10-20): el informe para el pago de horas extras de un periodo y
 * el kardex historico de vacaciones, con los datos de la app y en el formato de los documentos
 * que usa la empresa. Salen como JSON (la web los imprime) o como Word (.docx).
 */
@Injectable()
export class ActasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportes: ReportesService,
    private readonly horas: HorasExtraService,
    private readonly vacaciones: VacacionesService,
  ) {}

  // ---------- comun ----------

  private async persona(empresaId: number, empleadoId: number) {
    const e = await this.prisma.client.empleado.findFirst({
      where: { id: empleadoId, empresaId },
      include: { sucursal: { select: { nombre: true, codigo: true } }, area: { select: { nombre: true } }, ficha: true },
    });
    if (!e) throw new NotFoundException('Empleado no encontrado');
    const f = e.ficha;
    const nombre = [f?.nombres, f?.apellidoPaterno, f?.apellidoMaterno].filter(Boolean).join(' ').trim() || e.nombre.replace(/[._]+/g, ' ');
    return { e, f, nombre: nombre.toUpperCase() };
  }

  /** Quien firma por la empresa: la persona cuyo cargo dice "Gerente General" en el organigrama. */
  private async gerente(empresaId: number): Promise<{ nombre: string; cargo: string }> {
    const g = await this.prisma.client.empleadoFicha.findFirst({
      where: { empleado: { empresaId, activo: true }, cargo: { contains: 'gerente general', mode: 'insensitive' } },
      select: { nombres: true, apellidoPaterno: true, apellidoMaterno: true, cargo: true, empleado: { select: { nombre: true } } },
    });
    if (!g) return { nombre: '', cargo: 'GERENTE GENERAL' };
    const nombre = [g.nombres, g.apellidoPaterno, g.apellidoMaterno].filter(Boolean).join(' ').trim() || g.empleado.nombre.replace(/[._]+/g, ' ');
    return { nombre: nombre.toUpperCase(), cargo: (g.cargo ?? 'GERENTE GENERAL').toUpperCase() };
  }

  private async hoy(empresaId: number): Promise<string> {
    const e = await this.prisma.client.empresa.findUnique({ where: { id: empresaId }, select: { timezone: true } });
    return new Intl.DateTimeFormat('en-CA', { timeZone: e?.timezone || 'America/La_Paz' }).format(new Date());
  }

  /** La ciudad de la sucursal para el acta: las de La Paz y El Alto se nombran por su ciudad; el resto, por su nombre. */
  private ciudad(sucursal: { nombre: string; codigo: string }): string {
    const n = sucursal.nombre.replace(/[._-]+/g, ' ').trim();
    const clave = n.toLowerCase();
    if (/central|llojeta|illampu|la paz|lpz/.test(clave) || /^lpz/i.test(sucursal.codigo)) return 'La Paz';
    if (/alto|ceibo|satelite|satélite/.test(clave)) return 'El Alto';
    const limpio = n.replace(/^(oficina|sucursal)\s+/i, '');
    return limpio.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }

  // ---------- horas extra ----------

  /** El informe de un periodo de meses (desde y hasta como YYYY-MM): solo las horas aprobadas. */
  async actaHorasExtra(u: UsuarioSesion, empleadoId: number, desde: string, hasta: string, ids?: number[]): Promise<ActaHorasExtraDto> {
    if (hasta < desde) throw new BadRequestException('El mes "hasta" es anterior al "desde"');
    const { e, f, nombre } = await this.persona(u.empresaId, empleadoId);
    const reglas = await this.horas.reglas(u.empresaId);
    const primerDia = `${desde}-01`;
    const ultimoDia = ultimoDeMes(hasta);
    const [todas, reporte, sueldo, gerente, hoy] = await Promise.all([
      this.prisma.client.horaExtra.findMany({
        where: { empresaId: u.empresaId, empleadoId, estado: { not: 'cancelada' }, fecha: { gte: new Date(`${primerDia}T00:00:00Z`), lte: new Date(`${ultimoDia}T00:00:00Z`) } },
        orderBy: { fecha: 'asc' },
      }),
      this.reportes.construir(u.empresaId, primerDia, ultimoDia, { empleadoId }),
      this.horas.sueldoDe(u.empresaId, empleadoId),
      this.gerente(u.empresaId),
      this.hoy(u.empresaId),
    ]);
    const dias = new Map((reporte[0]?.dias ?? []).map((d) => [d.fecha, d]));
    // Entran las aprobadas; si se eligieron puntuales (ids), solo esas
    const aprobadas = todas.filter((h) => h.estado === 'aprobada' && (!ids || ids.includes(h.id)));
    const solicitudes: SolicitudActa[] = todas.map((h) => {
      const fecha = h.fecha.toISOString().slice(0, 10);
      const horas = Number(h.horasAprobadas ?? h.horasPedidas);
      return {
        id: h.id,
        fecha,
        diaTexto: `${DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()]} ${fechaCorta(fecha)}`,
        estado: h.estado as EstadoHoraExtra,
        estadoTexto: ESTADOS_HORA_EXTRA[h.estado as EstadoHoraExtra] ?? h.estado,
        horas,
        horasTexto: horasEnPalabras(horas),
        motivo: h.motivo,
        aprobada: h.estado === 'aprobada',
        incluida: aprobadas.some((a) => a.id === h.id),
      };
    });
    const filas: FilaActaHoras[] = aprobadas.map((h) => {
      const fecha = h.fecha.toISOString().slice(0, 10);
      const d = dias.get(fecha);
      const horas = Number(h.horasAprobadas ?? h.horasPedidas);
      return {
        fecha,
        diaTexto: `${DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()]} ${fechaCorta(fecha)}`,
        horarioRegular: d ? horarioRegular(d) : '-------',
        horarioTrabajado: d ? horarioTrabajado(d, horas) : '',
        horas,
        horasTexto: horasEnPalabras(horas).toUpperCase(),
        tipo: h.tipo,
        factor: Number(h.factor),
        motivo: h.motivo,
        documento: 'Formulario de Solicitud de Horas Extras (app)',
      };
    });
    const laborables = filas.filter((x) => x.tipo === 'laborable').reduce((s, x) => s + x.horas, 0);
    const festivos = filas.filter((x) => x.tipo !== 'laborable').reduce((s, x) => s + x.horas, 0);
    const vh = sueldo ? valorHora(sueldo, reglas) : 0;
    const factorLaborable = factorPago('laborable', reglas);
    const factorFestivo = factorPago('descanso', reglas);
    const valorExtra = vh * factorLaborable;
    const valorFestivo = vh * factorFestivo;
    const montoLaborables = Math.round(valorExtra * laborables * 100) / 100;
    const montoFestivos = Math.round(valorFestivo * festivos * 100) / 100;
    const meses = mesesEntre(desde, hasta);
    const mesesTexto = meses.map((m) => MESES[Number(m.slice(5, 7)) - 1]).join(', ').replace(/, ([^,]*)$/, ' Y $1');
    const anio = hasta.slice(0, 4);
    return {
      titulo: `ACTA - INFORME PARA EL PAGO DE HORAS EXTRAS ${mesesTexto} ${anio}`,
      solicitudes,
      lugarFecha: `${this.ciudad(e.sucursal)}, ${fechaLarga(hoy)}`,
      mesRegularizado: `${mesesTexto} – ${anio}`,
      periodo: desde === hasta ? `Del 1 al ${Number(ultimoDia.slice(8, 10))} de ${MESES[Number(desde.slice(5, 7)) - 1]} de ${anio}` : `Del 1 de ${MESES[Number(desde.slice(5, 7)) - 1]} al ${Number(ultimoDia.slice(8, 10))} de ${MESES[Number(hasta.slice(5, 7)) - 1]} de ${anio}`,
      trabajador: {
        nombre,
        ci: f?.ci ?? '',
        cargo: f?.cargo ?? '',
        areaDepto: [e.area?.nombre?.toUpperCase(), this.ciudad(e.sucursal)].filter(Boolean).join(' / '),
        haberBasico: sueldo,
      },
      filas,
      totales: { laborables: { horas: laborables, texto: horasEnPalabras(laborables) }, festivos: { horas: festivos, texto: horasEnPalabras(festivos) } },
      calculo: {
        sueldo,
        diasMes: reglas.diasMes,
        horasDia: reglas.horasDia,
        valorHora: Math.round(vh * 100) / 100,
        factorLaborable,
        valorExtra: Math.round(valorExtra * 100) / 100,
        montoLaborables,
        factorFestivo,
        valorFestivo: Math.round(valorFestivo * 100) / 100,
        montoFestivos,
        total: Math.round((montoLaborables + montoFestivos) * 100) / 100,
      },
      cuenta: { banco: f?.banco ?? '', numero: f?.numeroCuenta ?? '', titular: (f?.titularCuenta || nombre).toUpperCase(), tipo: 'CAJA DE AHORROS' },
      firmas: { trabajador: nombre, gerente: gerente.nombre, gerenteCargo: gerente.cargo },
    };
  }

  async docxHorasExtra(a: ActaHorasExtraDto): Promise<Buffer> {
    const c = a.calculo;
    const bloques: Bloque[] = [
      titulo(a.titulo),
      texto(`Lugar y fecha: ${a.lugarFecha}`),
      texto(`Mes Regularizado: ${a.mesRegularizado}`),
      seccion('1. DATOS DEL TRABAJADOR'),
      texto(`Nombre completo: **${a.trabajador.nombre}**`),
      texto(`Documento de identidad: ${a.trabajador.ci || '____________'}`),
      texto(`Cargo: ${a.trabajador.cargo || '____________'}`),
      texto(`Área/Departamento: ${a.trabajador.areaDepto}`),
      texto(`Haber Básico: ${a.trabajador.haberBasico != null ? bs(a.trabajador.haberBasico) : '____________'}`),
      texto(`Período reportado: ${a.periodo}`),
      seccion('2. ANTECEDENTES'),
      texto(`Por medio del presente documento, Recursos Humanos informa y deja constancia de la revisión realizada al control de asistencia del colaborador correspondiente al período de ${a.mesRegularizado}.`),
      texto('Como resultado de dicha revisión, se identificaron horas extraordinarias trabajadas, solicitadas por el colaborador, autorizadas por su jefe de área y aprobadas por Recursos Humanos, que generan remuneración.'),
      seccion('3. DETALLE DE HORAS EXTRAS REPORTADAS MEDIANTE FORMULARIO'),
      {
        tabla: {
          anchos: [1428, 1576, 1576, 1433, 1576, 1192],
          filas: [
            ['FECHA', 'HORARIO REGULAR', 'HORARIO TRABAJADO', 'HORAS EXTRAS', 'MOTIVO', 'DOCUMENTO DE RESPALDO'],
            ...a.filas.map((x) => [x.diaTexto, x.horarioRegular, x.horarioTrabajado, x.horasTexto, x.motivo, x.documento]),
          ],
        },
      },
      texto(`Total horas extraordinarias en días laborables: **${a.totales.laborables.texto}** (${num(a.totales.laborables.horas, 2)} h, sin redondear).`),
      texto(`Total horas extraordinarias en domingos, días libres y feriados: **${a.totales.festivos.texto}** (${num(a.totales.festivos.horas, 2)} h, sin redondear).`),
      seccion('4. CÁLCULO DEL VALOR POR HORA'),
      texto('Fórmula para calcular el valor hora en Bolivia:'),
      texto(`Salario mensual ÷ ${c.diasMes} días ÷ ${c.horasDia} horas`),
      texto(`El Haber Básico del trabajador es ${c.sueldo != null ? bs(c.sueldo) : '____________'} (gestión ${a.mesRegularizado.slice(-4)}).`, { vineta: true }),
      texto(`${c.sueldo != null ? num(c.sueldo) : '____'} ÷ ${c.diasMes} ÷ ${c.horasDia} = **${bs(c.valorHora)}** por hora ordinaria`),
      seccion('5. CÁLCULO DE HORAS EXTRAS'),
      texto(`Valor hora ordinaria: ${bs(c.valorHora)}`, { vineta: true }),
      texto(`Hora extra (${Math.round((c.factorLaborable - 1) * 100)} % de recargo): ${bs(c.valorExtra)} × ${num(a.totales.laborables.horas, 2)} h = **${bs(c.montoLaborables)}**`, { vineta: true }),
      texto(`TOTAL A PAGAR POR HORAS EXTRAS: **${bs(c.montoLaborables)}**`),
      seccion('6. CÁLCULO DE HORAS EXTRAS EN DOMINGO, DÍA LIBRE O FERIADO'),
      texto(`Valor hora ordinaria × ${num(c.factorFestivo, 2)} = ${bs(c.valorFestivo)} la hora`, { vineta: true }),
      texto(`${bs(c.valorFestivo)} × ${num(a.totales.festivos.horas, 2)} h = **${bs(c.montoFestivos)}**`, { vineta: true }),
      texto(`TOTAL A PAGAR POR HORAS EXTRAS EN DOMINGO: **${bs(c.montoFestivos)}**`),
      texto(`SUMATORIA TOTAL A PAGAR = **${bs(c.total)}**`),
      seccion('7. AUTORIZACIÓN DE PAGO EN CUENTA BANCARIA'),
      texto('El Trabajador AUTORIZA Y CONFIRMA DE FORMA EXPRESA Y ESCRITA a través del presente documento la siguiente cuenta bancaria como la habilitada para el pago en dinero que la Empresa realiza por concepto de Horas Extras, Bono de Antigüedad conjuntamente con su sueldo, con lo cual la obligación post depósito del monto debido la deuda quedará extinguida (Art. 351-1 del código civil) fruto de la presente Autorización:'),
      texto(`BANCO: ${a.cuenta.banco || '____________________'}`, { jc: 'left', despues: 40 }),
      texto(`NÚMERO DE CUENTA: ${a.cuenta.numero || '____________________'}`, { jc: 'left', despues: 40 }),
      texto(`NOMBRE DEL TITULAR: ${a.cuenta.titular}`, { jc: 'left', despues: 40 }),
      texto(`TIPO: ${a.cuenta.tipo}`, { jc: 'left' }),
      seccion('8. DECLARACIÓN DEL TRABAJADOR'),
      texto(`Yo, **${a.trabajador.nombre}**, declaro que las horas extraordinarias consignadas en el presente informe fueron efectivamente trabajadas en el período señalado y que el cálculo de las mismas es correcto.`),
      texto('Fecha: ____ / ____ / ______', { despues: 600 }),
      ...firmas(a.firmas),
    ];
    return armarDocx(bloques);
  }

  // ---------- vacaciones ----------

  async actaVacaciones(u: UsuarioSesion, empleadoId: number): Promise<ActaVacacionesDto> {
    const { e, f, nombre } = await this.persona(u.empresaId, empleadoId);
    const [d, gerente, hoy] = await Promise.all([this.vacaciones.detalleDe(u.empresaId, empleadoId), this.gerente(u.empresaId), this.hoy(u.empresaId)]);
    const r = d.resumen;
    const corte = d.libro.corte;
    const ant = r.antiguedad ? `${r.antiguedad.anios} ${r.antiguedad.anios === 1 ? 'año' : 'años'} y ${r.antiguedad.meses} ${r.antiguedad.meses === 1 ? 'mes' : 'meses'}` : '—';
    const dias = (n: number) => `${num(n, 2)} ${Math.abs(n) === 1 ? 'día' : 'días'}`;
    const resumen = d.libro.filas.map((x) => ({
      n: x.numero,
      periodo: `${fechaCorta(x.desde)} al ${fechaCorta(x.enCurso ? corte : x.hasta)}${x.enCurso ? ' (en curso)' : ''}`,
      antiguedad: antiguedadDeFila(x.desde, x.enCurso ? corte : x.hasta),
      generados: dias(x.generados),
      saldoAnterior: x.saldoAnterior ? dias(x.saldoAnterior) : 'NO',
      total: dias(x.totalDisponible + (x.ajustes < 0 ? -x.ajustes : 0)),
      gozados: dias(x.gozados + (x.ajustes < 0 ? -x.ajustes : 0)),
      saldo: dias(x.saldo),
    }));
    type Fila = { gestion: string; inicio: string; fin: string; reincorporacion: string; dias: string; documento: string; orden: string };
    const gestionDe = (n: number | null) => {
      const g = d.libro.filas.find((x) => x.numero === n);
      return g ? `${fechaCorta(g.desde)} al ${fechaCorta(g.enCurso ? corte : g.hasta)}` : '—';
    };
    const detalle: Fila[] = [
      ...d.consumos.map((c) => ({ gestion: gestionDe(c.gestion), inicio: fechaCorta(c.desde), fin: fechaCorta(c.hasta), reincorporacion: c.reincorporacion ? fechaCorta(c.reincorporacion) : '—', dias: dias(c.dias), documento: c.documento + (c.documentoDetalle ? ` · ${c.documentoDetalle}` : ''), orden: `${c.gestion ?? 0}-${c.desde}` })),
      ...d.ajustes.filter((a) => a.dias < 0).map((a) => ({ gestion: gestionDe(a.gestionLibro), inicio: '-----', fin: '-----', reincorporacion: '-----', dias: dias(-a.dias), documento: `${a.documento ?? 'Registro sin fechas'} · ${a.motivo}`, orden: `${a.gestionLibro ?? 0}-0000` })),
    ].sort((a, b) => a.orden.localeCompare(b.orden));
    const generados = d.libro.filas.reduce((s, x) => s + x.generados, 0);
    const gozados = r.tomados + r.tomadosPrevios;
    return {
      titulo: 'ACTA DE REGULARIZACIÓN Y ACTUALIZACIÓN DE KARDEX HISTÓRICO INDIVIDUAL DE VACACIONES',
      codigo: `RRHH-KV-${String(e.id).padStart(3, '0')}`,
      gestion: hoy.slice(0, 4),
      fechaElaboracion: fechaLarga(hoy),
      colaborador: {
        nombre,
        ci: f?.ci ?? '',
        cargo: (f?.cargo ?? '').toUpperCase(),
        area: e.area?.nombre ?? '',
        sucursal: this.ciudad(e.sucursal).toUpperCase(),
        ingreso: r.fechaIngreso ? fechaLarga(r.fechaIngreso) : '—',
        antiguedad: ant,
        contrato: f?.tipoContrato ?? '',
        estado: e.activo ? 'Activo' : 'Inactivo',
      },
      antecedentes: { desde: r.fechaIngreso ? fechaLarga(r.fechaIngreso) : '—', hasta: fechaLarga(corte) },
      resumen,
      totales: { generados: habiles(generados), gozados: habiles(gozados), pendientes: habiles(r.saldoConDuodecimas), corte: fechaCorta(corte) },
      detalle: detalle.map((x, i) => ({ n: i + 1, gestion: x.gestion, inicio: x.inicio, fin: x.fin, reincorporacion: x.reincorporacion, dias: x.dias, documento: x.documento })),
      saldo: habiles(r.saldoConDuodecimas),
      // Para el acta van por separado: Total dias, lo prestado y las duodecimas (ADR-106).
      desglose: {
        total: habiles(r.totalDias),
        prestados: r.adelanto > 0 ? habiles(r.adelanto) : null,
        duodecimas: habiles(r.proporcionalEnCurso),
      },
      documentos: ['Contrato de Trabajo', 'Formularios de Solicitud de Vacaciones', 'Planillas de asistencia', 'Comunicados de Vacaciones Colectivas', 'Registro de asistencia del sistema'],
      firmas: { trabajador: nombre, gerente: gerente.nombre, gerenteCargo: gerente.cargo },
    };
  }

  async docxVacaciones(a: ActaVacacionesDto): Promise<Buffer> {
    const c = a.colaborador;
    const bloques: Bloque[] = [
      titulo(a.titulo),
      texto(`Código del documento: ${a.codigo}`),
      texto(`Gestión de actualización: ${a.gestion}`),
      texto(`Fecha de Elaboración: ${a.fechaElaboracion}`),
      seccion('1. DATOS DEL COLABORADOR'),
      texto(`Nombre Completo: **${c.nombre}**`),
      texto(`Cédula de Identidad: ${c.ci || '____________'}`),
      texto(`Cargo: ${c.cargo || '____________'}`),
      texto(`Área: ${c.area}`),
      texto(`Sucursal: ${c.sucursal}`),
      texto(`Fecha de ingreso a la empresa: ${c.ingreso}`),
      texto(`Antigüedad actual: ${c.antiguedad}`),
      texto(`Tipo de contrato: ${c.contrato || '____________'}`),
      texto(`Estado laboral: ${c.estado}`),
      seccion('2. ANTECEDENTES'),
      texto(`Por medio del presente documento, Recursos Humanos deja constancia de la regularización de vacaciones gozadas por el trabajador, correspondientes al período comprendido del ${a.antecedentes.desde} al ${a.antecedentes.hasta}.`),
      texto('La presente acta tiene por finalidad respaldar documentalmente el uso de vacaciones y actualizar el kardex correspondiente.'),
      seccion('3. RESUMEN HISTÓRICO POR GESTIÓN DE VACACIONES'),
      {
        tabla: {
          anchos: [520, 2060, 1180, 1000, 1000, 1080, 1000, 941],
          filas: [
            ['N°', 'Período laboral que genera el derecho', 'Antigüedad correspondiente', 'Días generados', 'Saldo anterior', 'Total disponible', 'Días gozados', 'Saldo actual'],
            ...a.resumen.map((x) => [`${x.n}.`, x.periodo, x.antiguedad, x.generados, x.saldoAnterior, x.total, x.gozados, x.saldo]),
          ],
        },
      },
      texto(`Total de días generados: ${a.totales.generados}`),
      texto(`Total de días gozados a la fecha de corte: ${a.totales.gozados}`),
      texto(`Total de días de vacación pendientes: **${a.totales.pendientes}**`),
      texto(`Fecha de corte del cálculo: ${a.totales.corte}`),
      seccion('4. DETALLE Y ACTUALIZACIÓN DE KARDEX DE VACACIONES GOZADAS'),
      {
        tabla: {
          anchos: [520, 2060, 1100, 1100, 1180, 1000, 1821],
          filas: [
            ['N°', 'Gestión o período afectado', 'Fecha de inicio', 'Fecha de finalización', 'Fecha de reincorporación', 'Días hábiles utilizados', 'Documento de autorización'],
            ...(a.detalle.length ? a.detalle.map((x) => [`${x.n}`, x.gestion, x.inicio, x.fin, x.reincorporacion, x.dias, x.documento]) : [['', 'Sin vacaciones registradas', '', '', '', '', '']]),
          ],
        },
      },
      seccion('5. REGISTRO DE REGULARIZACIÓN DE VACACIONES YA GOZADAS Y SALDO ACUMULADO'),
      texto(`Luego de la revisión del presente Kardex Histórico de Vacaciones, se establece que el colaborador cuenta con un saldo pendiente de **${a.saldo}** de vacación acumulada al ${a.totales.corte}: Total días de gestiones cumplidas, **${a.desglose.total}**${a.desglose.prestados ? `; menos prestados o anticipo, **${a.desglose.prestados}**, que se descuentan al activarse la siguiente gestión` : ''}; y duodécimas de la gestión en curso, que todavía no están activas, **${a.desglose.duodecimas}**.`),
      texto('El colaborador reconoce el saldo especificado como el correcto.'),
      seccion('6. DOCUMENTOS DE RESPALDO ARCHIVADOS'),
      ...a.documentos.map((d) => texto(d, { vineta: true, despues: 40 })),
      seccion('7. CONFORMIDAD Y CONSTANCIA'),
      texto('La presente ACTA DE REGULARIZACIÓN Y ACTUALIZACIÓN DE KARDEX HISTÓRICO INDIVIDUAL DE VACACIONES se elabora con base en la información registrada por Recursos Humanos, solicitudes de vacaciones, controles de asistencia y demás documentación interna disponible.'),
      texto('El trabajador declara conocer y aceptar que los días señalados serán descontados de su saldo de vacaciones, quedando el presente documento como respaldo para Recursos Humanos y para la actualización del kardex correspondiente.'),
      texto('Asimismo, Recursos Humanos deja constancia de que esta regularización será archivada en el file personal del trabajador.'),
      texto('El colaborador toma conocimiento del saldo informado y de la necesidad de regularizar el goce efectivo de sus vacaciones pendientes.', { despues: 600 }),
      ...firmas(a.firmas),
    ];
    return armarDocx(bloques);
  }
}

function firmas(f: { trabajador: string; gerente: string; gerenteCargo: string }): Bloque[] {
  return [
    texto('------------------------------           ------------------------------', { jc: 'both', despues: 0 }),
    texto(`TRABAJADOR${' '.repeat(22)}${f.gerente || '______________________'}`, { jc: 'both', despues: 0 }),
    texto(`NOMBRE: ${f.trabajador}`, { jc: 'left', despues: 0 }),
    texto(`CI: ____________________${' '.repeat(8)}${f.gerenteCargo}`, { jc: 'left' }),
  ];
}

const habiles = (n: number) => `${num(n, 2)} ${n === 1 ? 'día hábil' : 'días hábiles'}`;

function ultimoDeMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
}

function mesesEntre(desde: string, hasta: string): string[] {
  const salida: string[] = [];
  let [y, m] = desde.split('-').map(Number) as [number, number];
  while (`${y}-${String(m).padStart(2, '0')}` <= hasta && salida.length < 24) {
    salida.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return salida;
}

/** "1 AÑO", "11 MESES 1 DÍA": lo que lleva de antiguedad al cierre de esa gestion. */
function antiguedadDeFila(desde: string, hasta: string): string {
  const a = new Date(`${desde}T12:00:00Z`);
  const b = new Date(`${hasta}T12:00:00Z`);
  let meses = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  let dias = b.getUTCDate() - a.getUTCDate() + 1;
  if (dias <= 0) {
    meses--;
    dias += 30;
  }
  if (dias >= 30) {
    meses++;
    dias -= 30;
  }
  if (meses >= 12 && meses % 12 === 0 && dias === 0) return `${meses / 12} ${meses / 12 === 1 ? 'AÑO' : 'AÑOS'}`;
  const partes = [];
  if (meses >= 12) partes.push(`${Math.floor(meses / 12)} ${Math.floor(meses / 12) === 1 ? 'AÑO' : 'AÑOS'}`);
  if (meses % 12) partes.push(`${meses % 12} ${meses % 12 === 1 ? 'MES' : 'MESES'}`);
  if (dias) partes.push(`${dias} ${dias === 1 ? 'DÍA' : 'DÍAS'}`);
  return partes.join(' ') || '0 DÍAS';
}

/** "08:40-13:00 14:00-18:30" desde los eventos esperados del dia; sin horario, "-------". */
function horarioRegular(d: DiaReporte): string {
  const esperado = (rol: string) => d.asignaciones.filter((a) => a.rol === rol).map((a) => hhmm(a.esperado));
  const entradas = [...esperado('entrada_jornada'), ...esperado('entrada_descanso')];
  const salidas = [...esperado('salida_descanso'), ...esperado('salida_jornada')];
  if (!entradas.length || !salidas.length) return '-------';
  const bloques: string[] = [];
  for (let i = 0; i < Math.min(entradas.length, salidas.length); i++) bloques.push(`${entradas[i]}-${salidas[i]}`);
  return bloques.join(' ');
}

/** Laborable: de la salida del horario a la marca de salida real; sin horario: de la primera a la ultima marca. */
function horarioTrabajado(d: DiaReporte, horas: number): string {
  const salida = d.asignaciones.find((a) => a.rol === 'salida_jornada');
  if (d.laborable && salida) {
    const desde = hhmm(salida.esperado);
    // La marca real de salida; si lo aprobado pasa de ahi (pedidos viejos con otra regla), hasta donde alcanzan las horas
    const porHoras = sumar(desde, horas);
    const hasta = salida.marca && hhmm(salida.marca) > porHoras ? hhmm(salida.marca) : porHoras;
    return `${desde} A ${hasta}`;
  }
  const marcas = [...d.asignaciones.map((a) => a.marca).filter((m): m is string => !!m), ...d.huerfanas, ...d.delCelular.map((c) => c.hora)].map(hhmm).sort();
  if (marcas.length >= 2) return `${marcas[0]} A ${marcas[marcas.length - 1]}`;
  if (marcas.length === 1) return `${marcas[0]} A ${sumar(marcas[0]!, horas)}`;
  return '';
}

function sumar(hhmmTexto: string, horas: number): string {
  const [h, m] = hhmmTexto.split(':').map(Number);
  const total = (h ?? 0) * 60 + (m ?? 0) + Math.round(horas * 60);
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
