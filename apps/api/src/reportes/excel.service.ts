import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { DiaReporte, EmpleadoReporte } from './reportes.service';

const INK = 'FF075985'; // texto de cabeceras y bordes de la planilla
const HEAD = 'FFEEF6FF'; // banda de cabecera
const DANGER = 'FFD10000';
const DANGER_BG = 'FFFFF1F1';
const SUCCESS = 'FF0F8A3C';
const SABADO = 'FFFFF2D2';
const DOMINGO = 'FFF1EFFF';
const FERIADO = 'FFE0F2FE';
const GRIS = 'FFF6F8FA';
/** Hora marcada desde el celular (ADR-066): azul si falta revisarla, celeste si ya se acepto. */
const AZUL_GEMMATEX = 'FF0B4DB5';
const CELESTE = 'FFD6E6FF';

const DIAS_ABR = ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'];
const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/** 11 columnas, como la planilla imprimible. */
const NCOLS = 11;

/**
 * Excel del reporte con el formato de V1: una hoja indice y una hoja por
 * empleado con su planilla mensual (mismos datos y colores que la impresion).
 */
@Injectable()
export class ExcelService {
  async construir(empleados: EmpleadoReporte[], desde: string, hasta: string): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Asistencia Gemmatex';
    this.hojaResumen(wb, empleados, desde, hasta);
    const usados = new Set<string>();
    for (const e of empleados) {
      this.hojaEmpleado(wb.addWorksheet(this.nombreHoja(e, usados)), e, desde, hasta);
    }
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  // ---------- Hoja indice ----------

  private hojaResumen(
    wb: ExcelJS.Workbook,
    empleados: EmpleadoReporte[],
    desde: string,
    hasta: string,
  ): void {
    const ws = wb.addWorksheet('Resumen general');
    ws.mergeCells(1, 1, 1, 10);
    const titulo = ws.getCell(1, 1);
    titulo.value = `Reporte de asistencia   ${desde} a ${hasta}`;
    titulo.font = { bold: true, size: 13, color: { argb: INK } };
    titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    titulo.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 24;

    const header = ws.addRow([
      'ID',
      'Nombre',
      'Area',
      'Sucursal',
      'Dias',
      'Faltas',
      'Retrasos',
      'Retraso (min)',
      'Sale antes (min)',
      'Horas trab.',
    ]);
    header.eachCell((c) => this.estiloCabecera(c));

    for (const e of empleados) {
      const r = e.resumen;
      const fila = ws.addRow([
        e.pin,
        e.nombre,
        e.area ?? 'Sin area',
        e.sucursal,
        `${r.diasConMarca}/${r.diasLaborables}`,
        r.faltas,
        r.retrasoCantidad,
        r.retrasoMinutos,
        r.salidaTempranoMinutos,
        Number(r.horasTrabajadas.toFixed(2)),
      ]);
      fila.eachCell((c) => {
        c.border = this.borde();
        c.alignment = { vertical: 'middle', horizontal: 'center' };
      });
      fila.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
      if (r.faltas > 0) this.mal(fila.getCell(6));
      if (r.retrasoMinutos > 0) this.mal(fila.getCell(8));
      if (r.salidaTempranoMinutos > 0) this.mal(fila.getCell(9));
    }

    // Totales del periodo, para cerrar la planilla
    const suma = (f: (e: EmpleadoReporte) => number): number =>
      empleados.reduce((t, e) => t + f(e), 0);
    const total = ws.addRow([
      '',
      `Total (${empleados.length} empleados)`,
      '',
      '',
      '',
      suma((e) => e.resumen.faltas),
      suma((e) => e.resumen.retrasoCantidad),
      suma((e) => e.resumen.retrasoMinutos),
      suma((e) => e.resumen.salidaTempranoMinutos),
      Number(suma((e) => e.resumen.horasTrabajadas).toFixed(2)),
    ]);
    total.eachCell((c) => {
      c.border = this.borde();
      c.font = { bold: true, color: { argb: INK } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
    });
    total.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };

    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 28 : i === 2 || i === 3 ? 18 : 14;
    });
    ws.views = [{ state: 'frozen', ySplit: 2 }];
  }

  // ---------- Hoja por empleado ----------

  private hojaEmpleado(
    ws: ExcelJS.Worksheet,
    e: EmpleadoReporte,
    desde: string,
    hasta: string,
  ): void {
    let fila = 1;

    ws.mergeCells(fila, 1, fila, NCOLS);
    const titulo = ws.getCell(fila, 1);
    titulo.value = `${e.nombre}   ·   ID ${e.pin}   ·   ${e.area ?? 'Sin area'}   ·   Sucursal ${e.sucursal}`;
    titulo.font = { bold: true, size: 12, color: { argb: INK } };
    titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    titulo.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(fila).height = 22;
    fila++;

    const r = e.resumen;
    ws.mergeCells(fila, 1, fila, NCOLS);
    const sub = ws.getCell(fila, 1);
    sub.value =
      `Periodo ${desde} a ${hasta}   ·   Retardo ${r.retrasoMinutos} min (${r.retrasoCantidad})` +
      `   ·   Salida temprana ${r.salidaTempranoMinutos} min   ·   Faltas ${r.faltas}` +
      `   ·   Dias marcados ${r.diasConMarca}/${r.diasLaborables}   ·   Horas ${r.horasTrabajadas.toFixed(2)}`;
    sub.font = { size: 10, color: { argb: INK } };
    sub.alignment = { vertical: 'middle', horizontal: 'center' };
    fila++;

    if (e.observaciones) {
      ws.mergeCells(fila, 1, fila, NCOLS);
      const obs = ws.getCell(fila, 1);
      obs.value = `Observaciones: ${e.observaciones}`;
      obs.font = { size: 10, italic: true, color: { argb: INK } };
      obs.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      fila++;
    }
    fila++;

    for (const [clave, dias] of this.porMes(e.dias)) {
      fila = this.bloqueMes(ws, clave, dias, fila);
      fila++;
    }

    const anchos = [11, 7, 12, 12, 12, 12, 9, 10, 11, 11, 11];
    ws.columns.forEach((c, i) => {
      c.width = anchos[i] ?? 11;
    });
    ws.views = [{ state: 'frozen', ySplit: 3 }];
  }

  /** Cabecera de dos filas y los dias del mes. Devuelve la ultima fila usada. */
  private bloqueMes(
    ws: ExcelJS.Worksheet,
    clave: string,
    dias: DiaReporte[],
    desde: number,
  ): number {
    let fila = desde;
    const [anio = '', mes = ''] = clave.split('-');

    ws.mergeCells(fila, 1, fila, NCOLS);
    const tit = ws.getCell(fila, 1);
    tit.value = `${MESES[Number(mes) - 1] ?? clave} ${anio}`;
    tit.font = { bold: true, size: 11, color: { argb: INK } };
    tit.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    tit.alignment = { vertical: 'middle', horizontal: 'center' };
    tit.border = this.borde();
    fila++;

    // Fila 1 de cabecera: grupos; fila 2: entrada/salida de cada horario
    const h1 = fila;
    const h2 = fila + 1;
    ws.mergeCells(h1, 1, h2, 1);
    ws.mergeCells(h1, 2, h2, 2);
    ws.getCell(h1, 1).value = 'Fecha';
    ws.getCell(h1, 2).value = 'Dia';
    ws.mergeCells(h1, 3, h1, 4);
    ws.getCell(h1, 3).value = 'Primer Horario';
    ws.mergeCells(h1, 5, h1, 6);
    ws.getCell(h1, 5).value = 'Segundo Horario';
    for (const [col, texto] of [
      [7, 'Horas'],
      [8, 'Retraso'],
      [9, 'Antes alm'],
      [10, 'Tarde alm'],
      [11, 'Sale antes'],
    ] as const) {
      ws.mergeCells(h1, col, h2, col);
      ws.getCell(h1, col).value = texto;
    }
    ws.getCell(h2, 3).value = 'Entrada';
    ws.getCell(h2, 4).value = 'Salida';
    ws.getCell(h2, 5).value = 'Entrada';
    ws.getCell(h2, 6).value = 'Salida';
    for (const f of [h1, h2]) {
      for (let c = 1; c <= NCOLS; c++) this.estiloCabecera(ws.getCell(f, c));
    }
    fila = h2 + 1;

    for (const d of dias) {
      this.filaDia(ws, d, fila);
      fila++;
    }
    return fila - 1;
  }

  private filaDia(ws: ExcelJS.Worksheet, d: DiaReporte, fila: number): void {
    const dow = this.diaSemana(d.fecha);
    const fondo = d.feriadoNombre
      ? FERIADO
      : dow === 6
        ? SABADO
        : dow === 0
          ? DOMINGO
          : d.laborable && d.nMarcas === 0 && !d.permiso
            ? DANGER_BG
            : null;

    ws.getCell(fila, 1).value = d.fecha.slice(8, 10) + '/' + d.fecha.slice(5, 7);
    ws.getCell(fila, 2).value = DIAS_ABR[dow] ?? '';

    const sinMarcas = d.nMarcas === 0;
    if (sinMarcas || d.asignaciones.length === 0) {
      ws.mergeCells(fila, 3, fila, NCOLS);
      const c = ws.getCell(fila, 3);
      c.value = d.feriadoNombre
        ? `Feriado - ${d.feriadoNombre}`
        : d.permiso
          ? 'Con permiso'
          : !d.laborable
            ? ''
            : sinMarcas
              ? 'Ausente'
              : `Sin horario ese dia: ${d.huerfanas.map((h) => h.slice(0, 8)).join('  ')}`;
      c.font = { italic: true, color: { argb: sinMarcas && d.laborable ? DANGER : INK } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    } else {
      const marca = (rol: string): string =>
        d.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 8) ?? '';
      ws.getCell(fila, 3).value = marca('entrada_jornada');
      ws.getCell(fila, 4).value = marca('salida_descanso');
      ws.getCell(fila, 5).value = marca('entrada_descanso');
      ws.getCell(fila, 6).value = marca('salida_jornada');
      ws.getCell(fila, 7).value = d.horasTrabajadas > 0 ? Number(d.horasTrabajadas.toFixed(2)) : '';

      // Mismo criterio que la planilla: minutos en rojo, 0 verde si hubo marca.
      this.celdaMinutos(ws.getCell(fila, 8), d.retrasoMin, marca('entrada_jornada'), d.laborable);
      this.celdaMinutos(
        ws.getCell(fila, 9),
        d.saleTempranoAlmuerzoMin,
        marca('salida_descanso'),
        d.laborable,
      );
      this.celdaMinutos(
        ws.getCell(fila, 10),
        d.regresoTardeAlmuerzoMin,
        marca('entrada_descanso'),
        d.laborable,
      );
      this.celdaMinutos(
        ws.getCell(fila, 11),
        d.saleTempranoMin,
        marca('salida_jornada'),
        d.laborable,
      );
      if (d.retrasoMin > 0) ws.getCell(fila, 3).font = { color: { argb: DANGER }, bold: true };
      if (d.regresoTardeAlmuerzoMin > 0) {
        ws.getCell(fila, 5).font = { color: { argb: DANGER }, bold: true };
      }
      // Las horas marcadas desde el celular: azul si falta revisarlas, celeste si ya se aceptaron
      const roles = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada'];
      roles.forEach((rol, i) => {
        const cel = d.delCelular.find((x) => x.hora === marca(rol));
        if (!cel) return;
        const c = ws.getCell(fila, 3 + i);
        const revisar = cel.estado === 'por_revisar';
        const fondoCel = revisar ? AZUL_GEMMATEX : CELESTE;
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fondoCel } };
        c.font = { bold: true, color: { argb: revisar ? 'FFFFFFFF' : AZUL_GEMMATEX } };
        c.note = revisar ? 'Desde el celular · falta revisarla' : 'Desde el celular · aceptada';
      });
    }

    for (let c = 1; c <= NCOLS; c++) {
      const cel = ws.getCell(fila, c);
      cel.border = this.borde();
      if (!cel.alignment) cel.alignment = { horizontal: 'center', vertical: 'middle' };
      // El fondo del dia no pisa el rojo de una celda con minutos.
      const yaPintada = cel.fill?.type === 'pattern';
      if (fondo && !yaPintada) {
        cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fondo } };
      }
      if (c <= 2) {
        cel.font = { bold: true, color: { argb: INK }, size: 10 };
        if (!fondo) cel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRIS } };
      }
    }
  }

  /** Minutos: rojo si hay, 0 verde si el dia es laborable y existe esa marca. */
  private celdaMinutos(cel: ExcelJS.Cell, minutos: number, marca: string, laborable: boolean): void {
    if (minutos > 0) {
      cel.value = minutos;
      this.mal(cel);
      return;
    }
    if (laborable && marca) {
      cel.value = 0;
      cel.font = { color: { argb: SUCCESS }, bold: true };
      return;
    }
    cel.value = '';
  }

  // ---------- helpers ----------

  private porMes(dias: DiaReporte[]): Array<[string, DiaReporte[]]> {
    const mapa = new Map<string, DiaReporte[]>();
    for (const d of dias) {
      const clave = d.fecha.slice(0, 7);
      const lista = mapa.get(clave);
      if (lista) lista.push(d);
      else mapa.set(clave, [d]);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  private diaSemana(fecha: string): number {
    return new Date(`${fecha}T12:00:00Z`).getUTCDay();
  }

  /** Excel no admite []:*?/\ ni mas de 31 caracteres, y no repite nombres. */
  private nombreHoja(e: EmpleadoReporte, usados: Set<string>): string {
    const limpio = `${e.pin} ${e.nombre}`.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim();
    let nombre = limpio || `Empleado ${e.empleadoId}`;
    let n = 2;
    while (usados.has(nombre)) nombre = `${limpio.slice(0, 27)} (${n++})`;
    usados.add(nombre);
    return nombre;
  }

  private estiloCabecera(c: ExcelJS.Cell): void {
    c.font = { bold: true, size: 10, color: { argb: INK } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = this.borde();
  }

  private borde(): Partial<ExcelJS.Borders> {
    const s = { style: 'thin' as const, color: { argb: 'FFB6C4D6' } };
    return { top: s, left: s, bottom: s, right: s };
  }

  private mal(cell: ExcelJS.Cell): void {
    cell.font = { color: { argb: DANGER }, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DANGER_BG } };
  }
}
