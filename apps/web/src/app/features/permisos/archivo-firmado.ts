/**
 * Lo que se sube firmado: la hoja de un permiso (ADR-100) o la carta de un
 * anticipo (ADR-102). Una foto se achica para que se lea y pese poco; un PDF
 * va tal cual.
 */

/** Una foto de la hoja firmada, achicada para que se lea y pese poco (ADR-100): JPEG de hasta 1600 px. */
export function fotoDeHoja(archivo: File): Promise<{ mime: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(img.naturalWidth * escala);
      lienzo.height = Math.round(img.naturalHeight * escala);
      const ctx = lienzo.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) return reject(new Error('No se pudo leer la foto'));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
      resolve({ mime: 'image/jpeg', base64: lienzo.toDataURL('image/jpeg', 0.8).split(',')[1] ?? '' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la foto'));
    };
    img.src = url;
  });
}

/** Un PDF tal cual, en base64. */
export function enBase64(archivo: File): Promise<{ mime: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve({ mime: archivo.type, base64: String(lector.result).split(',')[1] ?? '' });
    lector.onerror = () => reject(new Error('No se pudo leer el archivo'));
    lector.readAsDataURL(archivo);
  });
}
