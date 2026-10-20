import JSZip from 'jszip';

/**
 * Un Word (.docx) minimo escrito a mano (2026-10-20): parrafos, vinetas y tablas con la letra de
 * las actas de RR.HH. (Courier New, hoja oficio, margenes de 2,5 x 3 cm). Sin plantilla externa:
 * el formato de las actas del usuario se reproduce desde aca.
 */
export interface Corrida {
  t: string;
  b?: boolean;
  u?: boolean;
  /** Tamano en medios puntos (22 = 11 pt). */
  sz?: number;
}
export interface Parrafo {
  runs: Corrida[];
  jc?: 'left' | 'center' | 'both' | 'right';
  sz?: number;
  despues?: number;
  vineta?: boolean;
}
export interface Tabla {
  /** Anchos de columna en veinteavos de punto (dxa); la hoja util mide 8781. */
  anchos: number[];
  filas: string[][];
  sz?: number;
}
export type Bloque = Parrafo | { tabla: Tabla };

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function rPr(r: Corrida, sz: number): string {
  return `<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>${r.b ? '<w:b/><w:bCs/>' : ''}${r.u ? '<w:u w:val="single"/>' : ''}<w:sz w:val="${r.sz ?? sz}"/><w:szCs w:val="${r.sz ?? sz}"/></w:rPr>`;
}

function run(r: Corrida, sz: number): string {
  const partes = r.t.split('\n');
  return partes.map((p, i) => `<w:r>${rPr(r, sz)}${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(p)}</w:t></w:r>`).join('');
}

export function parrafo(p: Parrafo): string {
  const sz = p.sz ?? 22;
  const pPr = `<w:pPr>${p.vineta ? '<w:ind w:left="567" w:hanging="283"/>' : ''}<w:spacing w:after="${p.despues ?? 120}" w:line="259" w:lineRule="auto"/><w:jc w:val="${p.jc ?? 'both'}"/></w:pPr>`;
  const runs = [...(p.vineta ? [{ t: '•\t' } as Corrida] : []), ...p.runs];
  return `<w:p>${pPr}${runs.map((r) => run(r, sz)).join('')}</w:p>`;
}

/** Atajos: texto con partes en negrita ("**asi**"). */
export function texto(t: string, opciones: Omit<Parrafo, 'runs'> = {}): Parrafo {
  const runs: Corrida[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (m.index > i) runs.push({ t: t.slice(i, m.index) });
    runs.push({ t: m[1]!, b: true });
    i = m.index + m[0].length;
  }
  if (i < t.length) runs.push({ t: t.slice(i) });
  return { runs: runs.length ? runs : [{ t: '' }], ...opciones };
}

export function titulo(t: string): Parrafo {
  return { runs: [{ t, b: true, u: true, sz: 24 }], jc: 'center', sz: 24, despues: 240 };
}

export function seccion(t: string): Parrafo {
  return { runs: [{ t, b: true }], despues: 120 };
}

function celda(t: string, ancho: number, sz: number, negrita: boolean): string {
  const ps = t.split('\n').map((l) => `<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="${negrita ? 'center' : 'left'}"/></w:pPr>${run({ t: l, b: negrita }, sz)}</w:p>`).join('');
  return `<w:tc><w:tcPr><w:tcW w:w="${ancho}" w:type="dxa"/><w:tcMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr>${ps}</w:tc>`;
}

export function tabla(t: Tabla): string {
  const sz = t.sz ?? 18;
  const borde = (lado: string) => `<w:${lado} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const tblPr = `<w:tblPr><w:tblW w:w="${t.anchos.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(borde).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>`;
  const grid = `<w:tblGrid>${t.anchos.map((a) => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>`;
  const filas = t.filas.map((f, i) => `<w:tr>${i === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${f.map((c, j) => celda(c, t.anchos[j] ?? 1000, sz, i === 0)).join('')}</w:tr>`).join('');
  return `<w:tbl>${tblPr}${grid}${filas}</w:tbl><w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
}

export function bloque(b: Bloque): string {
  return 'tabla' in b ? tabla(b.tabla) : parrafo(b);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-BO"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

/** Arma el .docx: hoja oficio (21,5 x 31,5 cm) con los margenes de las actas. */
export async function armarDocx(bloques: Bloque[]): Promise<Buffer> {
  const cuerpo = bloques.map(bloque).join('');
  const documento = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${cuerpo}<w:sectPr><w:pgSz w:w="12183" w:h="17858"/><w:pgMar w:top="1418" w:right="1701" w:bottom="1418" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/><w:cols w:space="708"/></w:sectPr></w:body></w:document>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', RELS);
  zip.file('word/_rels/document.xml.rels', DOC_RELS);
  zip.file('word/styles.xml', STYLES);
  zip.file('word/document.xml', documento);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
