import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { EmpleadoReporte } from './reportes.service';

const NAVY = 'FF00123C';
const ACTIVE = 'FFEEF6FF';
const HEAD = 'FFF0F4FA';
const DANGER = 'FFD10000';
const DANGER_BG = 'FFFFF1F1';

/** Genera el Excel del reporte con el look de la planilla V1 (openpyxl -> exceljs). */
@Injectable()
export class ExcelService {
  async construir(empleados: EmpleadoReporte[], desde: string, hasta: string): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Asistencia Gemmatex';
    this.hojaResumen(wb, empleados, desde, hasta);
    this.hojaDetalle(wb, empleados);
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  private hojaResumen(
    wb: ExcelJS.Workbook,
    empleados: EmpleadoReporte[],
    desde: string,
    hasta: string,
  ): void {
    const ws = wb.addWorksheet('Resumen');
    ws.mergeCells('A1:J1');
    const titulo = ws.getCell('A1');
    titulo.value = `Reporte de asistencia   ${desde} a ${hasta}`;
    titulo.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    titulo.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 24;

    const cols = [
      'PIN',
      'Nombre',
      'Sucursal',
      'Area',
      'Dias lab.',
      'Faltas',
      'Retrasos',
      'Min. retraso',
      'Horas trab.',
      'Revisar',
    ];
    const header = ws.addRow(cols);
    header.eachCell((c) => {
      c.font = { bold: true, size: 10, color: { argb: NAVY } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = this.borde();
    });

    for (const e of empleados) {
      const r = e.resumen;
      const fila = ws.addRow([
        e.pin,
        e.nombre,
        e.sucursal,
        e.area ?? '',
        r.diasLaborables,
        r.faltas,
        r.retrasoCantidad,
        r.retrasoMinutos,
        Number(r.horasTrabajadas),
        r.diasRevisar || '',
      ]);
      fila.eachCell((c) => {
        c.border = this.borde();
        c.alignment = { vertical: 'middle' };
      });
      if (r.faltas > 0) this.rojo(fila.getCell(6));
      if (r.retrasoMinutos > 0) this.rojo(fila.getCell(8));
    }

    ws.columns.forEach((c, i) => {
      c.width = i === 1 ? 26 : i === 3 ? 18 : 12;
    });
    ws.views = [{ state: 'frozen', ySplit: 2 }];
  }

  private hojaDetalle(wb: ExcelJS.Workbook, empleados: EmpleadoReporte[]): void {
    const ws = wb.addWorksheet('Detalle');
    const cols = [
      'Empleado',
      'Fecha',
      'Entrada',
      'Sal.alm',
      'Reg.alm',
      'Salida',
      'Retraso',
      'Horas',
      'Obs.',
    ];
    const header = ws.addRow(cols);
    header.eachCell((c) => {
      c.font = { bold: true, size: 10, color: { argb: NAVY } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ACTIVE } };
      c.alignment = { horizontal: 'center' };
      c.border = this.borde();
    });

    for (const e of empleados) {
      for (const d of e.dias) {
        if (!d.laborable && d.nMarcas === 0 && !d.feriadoNombre && !d.permiso) continue;
        const marca = (rol: string) =>
          d.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? '';
        const obs = d.feriadoNombre
          ? `Feriado: ${d.feriadoNombre}`
          : d.permiso
            ? 'Permiso'
            : d.revisar
              ? 'REVISAR'
              : d.laborable && d.nMarcas === 0
                ? 'Ausente'
                : '';
        const fila = ws.addRow([
          e.nombre,
          d.fecha,
          marca('entrada_jornada'),
          marca('salida_descanso'),
          marca('entrada_descanso'),
          marca('salida_jornada'),
          d.retrasoMin > 0 ? d.retrasoMin : '',
          d.horasTrabajadas > 0 ? Number(d.horasTrabajadas) : '',
          obs,
        ]);
        fila.eachCell((c) => {
          c.border = this.borde();
          c.alignment = { horizontal: 'center' };
        });
        fila.getCell(1).alignment = { horizontal: 'left' };
        if (d.retrasoMin > 0) this.rojo(fila.getCell(7));
      }
    }
    ws.columns.forEach((c, i) => {
      c.width = i === 0 ? 24 : i === 8 ? 16 : 11;
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }

  private borde(): Partial<ExcelJS.Borders> {
    const s = { style: 'thin' as const, color: { argb: 'FFB6C4D6' } };
    return { top: s, left: s, bottom: s, right: s };
  }

  private rojo(cell: ExcelJS.Cell): void {
    cell.font = { color: { argb: DANGER }, bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: DANGER_BG } };
  }
}
