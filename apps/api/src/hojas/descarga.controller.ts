import { Controller, Get, Param, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { HojasService } from './hojas.service';
import { enviarArchivo } from './hojas.controller';

const VENCIDO = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Enlace vencido</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:32px 20px;color:#1d2230;background:#f6f7fb}main{max-width:420px;margin:0 auto}h1{font-size:20px;margin:0 0 8px}p{font-size:15px;line-height:1.45;margin:0;color:#4a5060}</style>
</head><body><main><h1>Este enlace ya venció</h1>
<p>Los documentos se descargan durante 5 minutos. Vuelve a la app y toca otra vez «Descargar».</p></main></body></html>`;

/**
 * La descarga por enlace (ADR-109): sin sesion, porque la abre el navegador
 * del celular. El enlace lo dio la API a quien podia ver el documento y vale
 * 5 minutos.
 */
@Controller('hojas/descarga')
export class HojasDescargaController {
  constructor(private readonly hojas: HojasService) {}

  @Get(':token')
  bajar(@Param('token') token: string, @Res() res: FastifyReply) {
    const a = /^[A-Za-z0-9_-]{32}$/.test(token) ? this.hojas.porEnlace(token) : null;
    if (!a) {
      void res.status(410).header('Content-Type', 'text/html; charset=utf-8').header('Cache-Control', 'no-store').send(VENCIDO);
      return;
    }
    enviarArchivo(res, a, true);
  }
}
