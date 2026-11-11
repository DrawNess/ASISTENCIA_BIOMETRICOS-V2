/** Lo que usamos de pdfmake 0.3 en el servidor (no trae tipos propios). */
declare module 'pdfmake' {
  interface DocumentoPdf {
    getBuffer(): Promise<Buffer>;
  }
  interface PdfMake {
    setUrlAccessPolicy(politica: (url: string) => boolean): void;
    setLocalAccessPolicy(politica: (ruta: string) => boolean): void;
    addFonts(fuentes: Record<string, Record<'normal' | 'bold' | 'italics' | 'bolditalics', string>>): void;
    createPdf(definicion: Record<string, unknown>): DocumentoPdf;
  }
  const pdfmake: PdfMake;
  export default pdfmake;
}
