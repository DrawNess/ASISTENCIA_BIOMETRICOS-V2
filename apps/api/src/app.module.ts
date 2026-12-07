import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { config } from './config';
import { HealthController } from './health.controller';
import { AuthModule } from './auth/auth.module';
import { GestionModule } from './gestion/gestion.module';
import { PermisosModule } from './permisos/permisos.module';
import { ReportesModule } from './reportes/reportes.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { ConfigModule } from './config/config.module';
import { MarcasModule } from './marcas/marcas.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { AgendaModule } from './agenda/agenda.module';
import { AnunciosModule } from './anuncios/anuncios.module';
import { AuditoriaModule } from './auditoria/auditoria.module';
import { FichasModule } from './fichas/fichas.module';
import { IntegracionesModule } from './integraciones/integraciones.module';
import { KardexModule } from './kardex/kardex.module';
import { AdelantosModule } from './adelantos/adelantos.module';
import { HorasExtraModule } from './horas-extra/horas-extra.module';
import { ActasModule } from './actas/actas.module';
import { PlanillaModule } from './planilla/planilla.module';
import { HojasModule } from './hojas/hojas.module';
import { VacacionesModule } from './vacaciones/vacaciones.module';
import { DocumentosModule } from './documentos/documentos.module';
import { HorariosModule } from './horarios/horarios.module';
import { PrismaModule } from './prisma/prisma.module';
import { MovilModule } from './movil/movil.module';
import { UsoModule } from './uso/uso.module';
import { EquipoModule } from './equipo/equipo.module';
import { PushModule } from './push/push.module';
import { TerminosModule } from './terminos/terminos.module';
import { ToleranciasModule } from './tolerancias/tolerancias.module';
import { HorariosEspecialesModule } from './horarios-especiales/horarios-especiales.module';
import { UnionModule } from './empleados-union/union.module';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: 'info',
        // La cookie de sesion tambien sale en la respuesta del login (Set-Cookie): tampoco va al log.
        redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
        // El calendario ICS se lee sin sesion: el token de la URL es la llave
        // y no puede quedar escrito en los logs.
        serializers: {
          req: (req: { url?: string; params?: Record<string, unknown> }) => {
            if (req.url?.includes('/agenda/ics/')) {
              req.url = req.url.replace(/\/agenda\/ics\/[^/?#]+/, '/agenda/ics/[oculto]');
              if (req.params && 'archivo' in req.params) req.params = { archivo: '[oculto]' };
            }
            return req;
          },
        },
        transport:
          config.logFormat === 'pretty'
            ? { target: 'pino-pretty', options: { singleLine: true } }
            : undefined,
      },
    }),
    PrismaModule,
    AuthModule,
    GestionModule,
    PermisosModule,
    ReportesModule,
    UsuariosModule,
    ConfigModule,
    ToleranciasModule,
    HorariosEspecialesModule,
    UnionModule,
    MarcasModule,
    DashboardModule,
    HorariosModule,
    FichasModule,
    IntegracionesModule,
    KardexModule,
    AdelantosModule,
    HorasExtraModule,
    ActasModule,
    PlanillaModule,
    HojasModule,
    VacacionesModule,
    MovilModule,
    DocumentosModule,
    AuditoriaModule,
    AgendaModule,
    AnunciosModule,
    UsoModule,
    EquipoModule,
    PushModule,
    TerminosModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
