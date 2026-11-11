import pdfmake from 'pdfmake';
import type { CuotaDeLaCarta, HojaPermiso } from '@asistencia/domain';
import { LOGO_PNG } from './logo';

/**
 * Los PDF que se descargan desde la app (ADR-109), con pdfmake: la hoja del
 * permiso (RR.HH.-F-01) y la carta del anticipo o prestamo (ADR-102). Dicen
 * lo mismo que las hojas que imprime la web. Van con las fuentes estandar del
 * PDF (Helvetica, con tildes y ñ): no hay archivos de fuentes, y pdfmake no
 * lee nada del disco ni de internet.
 */

const FUENTES_ESTANDAR = new Set(['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique']);
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((ruta) => FUENTES_ESTANDAR.has(ruta));
pdfmake.addFonts({
  Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' },
});

type Nodo = Record<string, unknown> | string;

const GRIS = '#eef0f4';
const LINEA = '#9aa0ab';
const TINTA = '#1d2230';

/** Las lineas finas de todas las tablas de la hoja. */
const BORDES = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => LINEA,
  vLineColor: () => LINEA,
  paddingLeft: () => 5,
  paddingRight: () => 5,
  paddingTop: () => 3,
  paddingBottom: () => 3,
};

function crear(definicion: Record<string, unknown>): Promise<Buffer> {
  return pdfmake
    .createPdf({
      pageSize: 'LETTER',
      pageMargins: [42, 40, 42, 40],
      defaultStyle: { font: 'Helvetica', fontSize: 9, color: TINTA, lineHeight: 1.15 },
      ...definicion,
    })
    .getBuffer();
}

/** El membrete: logo, razon social y titulo, y a la derecha los datos del documento. */
function membrete(titulo: string, datos: Array<[string, string]>): Nodo {
  return {
    table: {
      widths: ['27%', '*', '26%'],
      body: [
        [
          { image: LOGO_PNG, fit: [130, 40], alignment: 'center', rowSpan: 3, margin: [0, 6, 0, 0] },
          {
            rowSpan: 3,
            alignment: 'center',
            margin: [0, 4, 0, 0],
            stack: [
              { text: 'GEMMATEX TEXBOL S.R.L.', bold: true, fontSize: 11 },
              { text: 'DEPARTAMENTO DE RECURSOS HUMANOS', fontSize: 8, margin: [0, 2, 0, 3] },
              { text: titulo, bold: true, fontSize: 10.5 },
            ],
          },
          dato(datos[0]),
        ],
        ['', '', dato(datos[1])],
        ['', '', dato(datos[2])],
      ],
    },
    layout: BORDES,
  };
}

function dato(d: [string, string] | undefined): Nodo {
  return d ? { text: [{ text: `${d[0]}: `, bold: true }, d[1]], fontSize: 8.5 } : '';
}

/** Un titulo de seccion ("I. DATOS DEL TRABAJADOR") que ocupa toda la tabla. */
function seccion(texto: string, columnas: number): Nodo[] {
  return [{ text: texto, bold: true, fillColor: GRIS, colSpan: columnas, fontSize: 8.5 }, ...Array.from({ length: columnas - 1 }, () => '')];
}

function etiqueta(texto: string): Nodo {
  return { text: texto, bold: true, fillColor: GRIS };
}

function tabla(widths: Array<string | number>, body: Nodo[][], margen = 8): Nodo {
  return { table: { widths, body, dontBreakRows: true }, layout: BORDES, margin: [0, margen, 0, 0] };
}

/** Cuantas paginas tiene un PDF de pdfkit: un objeto "/Type /Page" por pagina. */
function paginasDe(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 1;
}

/**
 * La hoja RR.HH.-F-01, como la imprime la web (permiso-detalle.html). El
 * membrete dice "Página: 1 de N": si no entra en una, se arma de nuevo con el total.
 */
export async function pdfHojaPermiso(h: HojaPermiso): Promise<Buffer> {
  const una = await armarHoja(h, 1);
  const total = paginasDe(una);
  return total > 1 ? armarHoja(h, total) : una;
}

function armarHoja(h: HojaPermiso, paginas: number): Promise<Buffer> {
  const contenido: Nodo[] = [
    membrete('SOLICITUD DE PERMISO / LICENCIA', [
      ['Nº', h.folio],
      ['Código', 'RR.HH.-F-01'],
      ['Página', `1 de ${paginas}`],
    ]),
    {
      columns: [
        { text: [{ text: 'Fecha de solicitud: ', bold: true }, `${h.fechaSolicitud}   `, { text: 'Hora: ', bold: true }, h.horaSolicitud] },
        { text: `ESTADO: ${h.estado.toUpperCase()}`, bold: true, alignment: 'right' },
      ],
      margin: [0, 8, 0, 0],
    },
    tabla(['18%', '32%', '18%', '32%'], [
      seccion('I. DATOS DEL TRABAJADOR', 4),
      [etiqueta('Nombre completo'), h.trabajador.nombre, etiqueta('Nº de registro'), h.trabajador.registro],
      [etiqueta('Sucursal'), h.trabajador.sucursal, etiqueta('Área'), h.trabajador.area],
    ]),
    tabla(['18%', '32%', '18%', '32%'], [
      seccion('II. DETALLE DEL PERMISO', 4),
      [
        etiqueta('Tipo de permiso'),
        { colSpan: 3, text: [{ text: h.tipo, bold: true }, h.notaTipo ? { text: `  ${h.notaTipo}`, fontSize: 7.5, color: '#555b66' } : ''] },
        '',
        '',
      ],
      [etiqueta('Desde'), h.desde, etiqueta('Hasta'), h.hasta],
      [etiqueta('Duración'), h.duracion, etiqueta('Saldo vacaciones'), h.saldo],
    ]),
    tabla(['*'], [
      seccion('III. MOTIVO DECLARADO POR EL SOLICITANTE', 1),
      [{ text: h.motivo || ' ', margin: [0, 2, 0, 2] }],
      [{ text: h.presentado, fontSize: 8, italics: true }],
    ]),
  ];

  if (h.correcciones.length) {
    contenido.push(
      tabla(['18%', '20%', '*', '25%'], [
        seccion('RECTIFICACIONES DE RECURSOS HUMANOS', 4),
        [etiqueta('Fecha y hora'), etiqueta('Responsable'), etiqueta('Rectificación'), etiqueta('Fundamento')],
        ...h.correcciones.map((c) => [c.cuando, c.responsable, c.cambios.join('\n'), c.razon]),
      ]),
    );
  }

  contenido.push(
    tabla([18, '*', '26%', 72, 70], [
      seccion('IV. CUADRO DE TRÁMITE', 5),
      [etiqueta('Nº'), etiqueta('Etapa'), etiqueta('Responsable'), etiqueta('Fecha y hora'), etiqueta('Resultado')],
      ...h.cuadro.map((f) => [
        { text: String(f.n), alignment: 'center' },
        f.etapa,
        f.responsable,
        f.cuando,
        { text: f.resultado, bold: f.fuerte, alignment: 'center' },
      ]),
      ...(h.rechazo ? [[{ text: h.rechazo, colSpan: 5, italics: true }, '', '', '', '']] : []),
    ]),
    tabla(['*'], [
      seccion('V. FIRMAS', 1),
      [
        {
          columns: h.firmas.map((f) => ({
            width: '*',
            stack: [
              { canvas: [{ type: 'line', x1: 8, y1: 0, x2: 112, y2: 0, lineWidth: 0.6, lineColor: TINTA }], margin: [0, 46, 0, 3] },
              { text: f.rol, bold: true, fontSize: 8, alignment: 'center' },
              { text: f.nombre, fontSize: 8, alignment: 'center' },
              { text: f.fecha, fontSize: 7.5, alignment: 'center', color: '#555b66' },
            ],
          })),
          columnGap: 8,
          margin: [0, 0, 0, 4],
        },
      ],
    ]),
    {
      text: 'Nota: De acuerdo al reglamento interno, un día con permiso aprobado no se computa como falta. Este documento debe archivarse en el legajo personal del trabajador.',
      fontSize: 7.5,
      italics: true,
      margin: [0, 8, 0, 0],
    },
  );

  return crear({
    info: { title: `Solicitud de permiso Nº ${h.folio}`, author: 'GEMMATEX TEXBOL S.R.L.' },
    content: contenido,
    footer: (pagina: number, total: number) => ({
      columns: [
        { text: `Documento generado por el sistema de asistencia · Solicitud Nº ${h.folio}`, fontSize: 7 },
        { text: `${h.impreso} · Página ${pagina} de ${total}`, fontSize: 7, alignment: 'right' },
      ],
      margin: [42, 10, 42, 0],
      color: '#555b66',
    }),
  });
}

// ---------- La carta del anticipo o prestamo (ADR-102) ----------

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "Bs 1.000,00" */
export function bs(n: number): string {
  return `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** '2026-11-03' → "3 de noviembre de 2026" */
function fechaLarga(f: string): string {
  const [a, m, d] = f.split('-').map(Number) as [number, number, number];
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** '2026-10' → "octubre 2026" */
function mesTexto(m: string): string {
  const [a, n] = m.split('-').map(Number) as [number, number];
  return `${MESES[n - 1]} ${a}`;
}

export interface CartaParaPdf {
  nombre: string;
  monto: number;
  cuotas: number;
  carta: {
    ciudad: string;
    fecha: string;
    empresa: string;
    destinatario: { nombre: string | null; cargo: string } | null;
    ci: string | null;
    montoLetras: string;
    cuotas: CuotaDeLaCarta[];
  };
}

/** La carta para firmar, como el modelo de RR.HH. que imprime la web (adelanto-detalle.html). */
export function pdfCartaAdelanto({ nombre, monto, cuotas, carta: c }: CartaParaPdf): Promise<Buffer> {
  const prestamo = cuotas > 1;
  const ci = c.ci ?? '________________';
  const quien = nombre.toUpperCase();
  const parrafo = (texto: Nodo[] | string): Nodo => ({ text: texto, alignment: 'justify', margin: [0, 0, 0, 10] });
  const contenido: Nodo[] = [
    { text: `${c.ciudad}, ${fechaLarga(c.fecha)}`, alignment: 'right', margin: [0, 0, 0, 24] },
    c.destinatario
      ? { text: ['Señor(a):\n', `${c.destinatario.nombre ?? '______________________________'}\n`, { text: c.destinatario.cargo.toUpperCase(), bold: true }], margin: [0, 0, 0, 16] }
      : { text: ['Señores:\n', { text: c.empresa, bold: true }], margin: [0, 0, 0, 16] },
    // Sin el Nº de la solicitud: es correlativo y deja calcular cuantos se piden (pedido del usuario).
    { text: [{ text: 'Ref.: ', bold: true }, prestamo ? 'Solicitud de préstamo al personal' : 'Solicitud de anticipo de sueldo'], alignment: 'right', margin: [0, 0, 0, 16] },
    { text: 'De mi mayor consideración:', margin: [0, 0, 0, 10] },
  ];
  if (prestamo) {
    contenido.push(
      parrafo('El motivo de la presente es solicitar un préstamo personal a mi nombre. De ser aprobado, declaro:'),
      parrafo([
        'Yo, ',
        { text: quien, bold: true },
        `, con C.I. ${ci}, autorizo de forma voluntaria, expresa y escrita, a través de esta carta, a ${c.empresa} el descuento del préstamo que solicito por la suma de `,
        { text: bs(monto), bold: true },
        ` (${c.montoLetras}), en ${cuotas} cuotas mensuales de mi sueldo:`,
      ]),
      {
        table: {
          headerRows: 1,
          widths: [50, '*', 90],
          body: [
            [etiqueta('Cuota'), etiqueta('Planilla de'), { ...(etiqueta('Monto') as Record<string, unknown>), alignment: 'right' }],
            ...c.cuotas.map((q) => [String(q.numero), mesTexto(q.mes), { text: bs(q.monto), alignment: 'right' }]),
          ],
        },
        layout: BORDES,
        margin: [40, 0, 40, 10],
      },
      parrafo(
        'Si el préstamo se me paga en un mes posterior, las cuotas empiezan en la planilla de ese mes. Si dejo de trabajar en la empresa antes de terminar de pagarlo, autorizo que el saldo se descuente de mi liquidación o finiquito, según corresponda.',
      ),
    );
  } else {
    const mes = (MESES[Number((c.cuotas[0]?.mes ?? c.fecha).slice(5, 7)) - 1] ?? '').toUpperCase();
    contenido.push(
      parrafo('Me permito solicitar un anticipo sobre mi sueldo, para lo cual declaro:'),
      parrafo([
        'Yo, ',
        { text: quien, bold: true },
        `, con C.I. ${ci}, autorizo de forma voluntaria, expresa y escrita, a través de esta carta, a ${c.empresa} el descuento del anticipo solicitado de mi sueldo del mes de ${mes}, por la suma de `,
        { text: bs(monto), bold: true },
        ` (${c.montoLetras}), el mismo que solicito me sea depositado en mi cuenta bancaria de conocimiento de la empresa.`,
      ]),
      parrafo(
        'Si el anticipo se me paga en un mes posterior, se descuenta de la planilla de ese mes. Si dejo de trabajar en la empresa antes de que se descuente, autorizo que se descuente de mi liquidación o finiquito, según corresponda.',
      ),
    );
  }
  contenido.push(
    parrafo('Sin otro particular, y agradeciendo de antemano la atención brindada a mi solicitud, me despido con las consideraciones más distinguidas.'),
    { text: 'Atentamente,', margin: [0, 0, 0, 0] },
    {
      stack: [
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 190, y2: 0, lineWidth: 0.7, lineColor: TINTA }], margin: [0, 70, 0, 4] },
        { text: quien, bold: true },
        { text: `C.I. ${ci}` },
      ],
      alignment: 'left',
      margin: [150, 0, 0, 0],
    },
  );
  return crear({
    info: { title: prestamo ? 'Solicitud de préstamo al personal' : 'Solicitud de anticipo de sueldo', author: nombre },
    pageMargins: [70, 60, 70, 60],
    defaultStyle: { font: 'Helvetica', fontSize: 11, color: TINTA, lineHeight: 1.3 },
    content: contenido,
  });
}
