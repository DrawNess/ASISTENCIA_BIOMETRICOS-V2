import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { UsuarioSesion } from '@asistencia/shared';
import { SessionGuard } from '../auth/session.guard';
import { RolesGuard } from '../auth/roles.guard';
import { UsuarioActual } from '../auth/usuario.decorator';
import { FichasService } from './fichas.service';
import { CredencialService } from './credencial.service';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = z.string().trim().max(200).nullish();
const fecha = z.union([z.string().regex(FECHA), z.literal('')]).nullish();
/**
 * El salario se guarda como Decimal y la API lo devuelve como texto ("5700"):
 * el formulario lo manda de vuelta tal cual, asi que se acepta el texto.
 */
const monto = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : Number(v)) : v),
  z.number().min(0).max(9_999_999).nullish(),
);

const contactoSchema = z.object({
  orden: z.number().int().min(1).max(9).optional(),
  nombre: z.string().trim().min(1).max(120),
  parentesco: texto,
  telefono: texto,
  telefonoAlt: texto,
  direccion: texto,
  observacion: texto,
});

const fichaSchema = z.object({
  nombres: texto,
  apellidoPaterno: texto,
  apellidoMaterno: texto,
  ci: texto,
  fechaNacimiento: fecha,
  estadoCivil: texto,
  emailPersonal: texto,
  emailCorporativo: texto,
  telefono: texto,
  direccion: z.string().trim().max(400).nullish(),
  direccionMaps: z.string().trim().max(600).nullish(),
  cargo: texto,
  fechaIngreso: fecha,
  tipoContrato: texto,
  genero: z.enum(['femenino', 'masculino', 'otro']).nullish(),
  salarioBasico: monto,
  banco: texto,
  numeroCuenta: texto,
  titularCuenta: texto,
  contactos: z.array(contactoSchema).max(5).optional(),
});

/**
 * Ficha del trabajador. Datos sensibles (carnet, banco, contactos): solo
 * rrhh/admin ven cualquiera; cada trabajador ve y actualiza la suya.
 */
@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class FichasController {
  constructor(
    private readonly fichas: FichasService,
    private readonly credencial: CredencialService,
  ) {}

  // ---------- foto de perfil corporativa ----------

  @Put('mi-ficha/foto')
  subirMiFoto(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.fichas.subirFoto(u, u.empleadoId ?? 0, parseFoto(body));
  }

  @Delete('mi-ficha/foto')
  quitarMiFoto(@UsuarioActual() u: UsuarioSesion) {
    return this.fichas.quitarFoto(u, u.empleadoId ?? 0);
  }

  @Put('empleados/:id/foto')
  subirFoto(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.fichas.subirFoto(u, id, parseFoto(body));
  }

  @Delete('empleados/:id/foto')
  quitarFoto(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.fichas.quitarFoto(u, id);
  }

  /** Los bytes de la foto; la URL lleva ?v= asi que se puede cachear sin miedo. */
  @Get('empleados/:id/foto')
  async verFoto(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number, @Res() res: FastifyReply) {
    const foto = await this.fichas.foto(u, id);
    void res
      .header('Content-Type', foto.mime)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .send(Buffer.from(foto.datos));
  }

  /** Sueldo y aportes del ERP, al momento: el propio (ADR-055). */
  @Get('mi-ficha/sueldo')
  miSueldo(@UsuarioActual() u: UsuarioSesion) {
    return this.fichas.sueldo(u, u.empleadoId ?? 0);
  }

  /** Sueldo y aportes del ERP de cualquiera: solo el admin (lo revisa el servicio). */
  @Get('empleados/:id/sueldo')
  sueldo(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.fichas.sueldo(u, id);
  }

  @Get('mi-ficha')
  mia(@UsuarioActual() u: UsuarioSesion) {
    return this.fichas.mia(u);
  }

  /** El codigo del reverso de la credencial digital (ADR-091): firmado, vale 30 s. */
  @Get('mi-ficha/credencial/token')
  tokenCredencial(@UsuarioActual() u: UsuarioSesion) {
    return this.credencial.token(u);
  }

  /** Porteria lee el QR de una credencial y confirma quien es (cualquier sesion de la empresa). */
  @Post('accesos/validar')
  validarAcceso(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    const parsed = z.object({ token: z.string().trim().min(8).max(200) }).safeParse(body);
    if (!parsed.success) throw new BadRequestException('Falta el token del codigo');
    return this.credencial.validar(u, parsed.data.token);
  }

  @Put('mi-ficha')
  guardarMia(@UsuarioActual() u: UsuarioSesion, @Body() body: unknown) {
    return this.fichas.guardar(u, u.empleadoId ?? 0, this.parse(body));
  }

  @Get('empleados/:id/ficha')
  obtener(@UsuarioActual() u: UsuarioSesion, @Param('id', ParseIntPipe) id: number) {
    return this.fichas.obtener(u, id);
  }

  @Put('empleados/:id/ficha')
  guardar(
    @UsuarioActual() u: UsuarioSesion,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.fichas.guardar(u, id, this.parse(body));
  }

  private parse(body: unknown) {
    const r = fichaSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Datos invalidos');
    return r.data;
  }
}

const fotoSchema = z.object({
  mime: z.string().max(50),
  base64: z.string().min(1).max(3_000_000), // ~2 MB decodificados
});

function parseFoto(body: unknown) {
  const r = fotoSchema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues[0]?.message ?? 'Foto invalida');
  return r.data;
}
