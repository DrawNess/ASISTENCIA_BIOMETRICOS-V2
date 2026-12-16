import { Routes } from '@angular/router';
import { authGuard, loginGuard } from './core/auth.guard';

export const routes: Routes = [
  // La app del celular como web instalable (ADR-095): si el servidor no entrega /movil/index.html
  // al pedir /movil, esta ruta lo abre.
  { path: 'movil', loadComponent: () => import('./features/app-celular/movil-redirigir').then((m) => m.MovilRedirigir) },
  {
    path: 'login',
    canActivate: [loginGuard],
    loadComponent: () => import('./features/login/login').then((m) => m.Login),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./core/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      {
        path: 'inicio',
        loadComponent: () => import('./features/inicio/inicio').then((m) => m.Inicio),
      },
      {
        // Instalar la app del celular (descarga el APK y explica los pasos; ADR-083).
        // Con sesión, desde el 2026-10-22: el QR lleva a /login y de ahí vuelve acá.
        path: 'app',
        loadComponent: () => import('./features/app-celular/instalar-app').then((m) => m.InstalarApp),
      },
      {
        path: 'agenda',
        loadComponent: () => import('./features/agenda/agenda').then((m) => m.Agenda),
      },
      {
        // Amigo invisible (2026-12-16): RR.HH. carga las parejas; la API pide anuncios.amigo_invisible.
        path: 'anuncios/amigo-invisible',
        loadComponent: () => import('./features/anuncios/amigo-invisible').then((m) => m.AmigoInvisible),
      },
      {
        path: 'anuncios',
        loadComponent: () => import('./features/anuncios/anuncios').then((m) => m.Anuncios),
      },
      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'empleados',
        loadComponent: () => import('./features/empleados/empleados').then((m) => m.Empleados),
      },
      {
        // Los equipos biométricos viven en Configuración (2026-10-20); el enlace viejo sigue valiendo
        path: 'equipos',
        redirectTo: () => '/configuracion?tab=biometricos',
      },
      {
        path: 'reportes',
        loadComponent: () => import('./features/reportes/reportes').then((m) => m.Reportes),
      },
      {
        path: 'reportes/empleado/:id',
        loadComponent: () =>
          import('./features/reportes/reporte-empleado').then((m) => m.ReporteEmpleado),
      },
      {
        // La hoja de asistencia de una persona para imprimir (2026-10-21, ADR-081)
        path: 'reportes/empleado/:id/imprimir',
        loadComponent: () => import('./features/reportes/reporte-empleado-imprimir').then((m) => m.ReporteEmpleadoImprimir),
      },
      {
        path: 'reportes/imprimir',
        loadComponent: () =>
          import('./features/reportes/reporte-imprimir').then((m) => m.ReporteImprimir),
      },
      {
        path: 'timesheet',
        loadComponent: () => import('./features/timesheet/timesheet').then((m) => m.Timesheet),
      },
      {
        // El timesheet por area para imprimir en oficio apaisado, con firmas (ADR-089)
        path: 'timesheet/imprimir',
        loadComponent: () => import('./features/timesheet/timesheet-imprimir').then((m) => m.TimesheetImprimir),
      },
      {
        // RR.HH. registra las horas extra dia por dia y acomoda las marcas (ADR-136)
        path: 'horas-extra',
        loadComponent: () => import('./features/horas-extra/registrar-horas-extra').then((m) => m.RegistrarHorasExtra),
      },
      {
        // Un horario especial por fechas para unas personas: una feria (ADR-138)
        path: 'horarios-especiales',
        loadComponent: () => import('./features/horarios-especiales/horarios-especiales').then((m) => m.HorariosEspeciales),
      },
      {
        // La tolerancia de un dia o unos dias que pone RR.HH.: un paro, una marcha (ADR-134)
        path: 'tolerancias',
        loadComponent: () => import('./features/tolerancias/tolerancias').then((m) => m.Tolerancias),
      },
      {
        // Las hojas de asistencia para hacer firmar a cada persona (ADR-133)
        path: 'firmas',
        loadComponent: () => import('./features/firmas/firmas').then((m) => m.Firmas),
      },
      {
        path: 'permisos',
        loadComponent: () => import('./features/permisos/permisos').then((m) => m.Permisos),
      },
      {
        // Vacaciones vive dentro de "Permisos y vacaciones": va ANTES de
        // permisos/:id para que "vacaciones" no se lea como un id.
        path: 'permisos/vacaciones',
        loadComponent: () =>
          import('./features/vacaciones/vacaciones').then((m) => m.Vacaciones),
      },
      {
        // Vacaciones colectivas (ADR-060): antes de :empleadoId para no leerse como un id
        path: 'permisos/vacaciones/colectivas',
        loadComponent: () =>
          import('./features/vacaciones/vacaciones-colectivas').then((m) => m.VacacionesColectivas),
      },
      {
        // El kardex de vacaciones para imprimir y firmar (ADR-060)
        path: 'permisos/vacaciones/:empleadoId/kardex',
        loadComponent: () => import('./features/vacaciones/vacacion-kardex').then((m) => m.VacacionKardex),
      },
      {
        path: 'permisos/vacaciones/:empleadoId',
        loadComponent: () =>
          import('./features/vacaciones/vacacion-detalle').then((m) => m.VacacionDetalle),
      },
      {
        path: 'permisos/nuevo',
        loadComponent: () =>
          import('./features/permisos/permiso-nuevo').then((m) => m.PermisoNuevo),
      },
      {
        // Un anticipo o prestamo en Solicitudes (ADR-063): antes de permisos/:id
        path: 'permisos/adelantos/:id',
        loadComponent: () => import('./features/permisos/adelanto-detalle').then((m) => m.AdelantoDetalle),
      },
      {
        // Pagina completa: es el documento que RRHH imprime como respaldo
        path: 'permisos/:id',
        loadComponent: () =>
          import('./features/permisos/permiso-detalle').then((m) => m.PermisoDetalle),
      },
      {
        // Los anticipos y prestamos viven en Solicitudes (ADR-063): la direccion vieja lleva alla
        path: 'adelantos',
        redirectTo: 'permisos',
      },
      {
        // Marcas desde el celular, fuera de la oficina, y los celulares (ADR-066)
        path: 'marcas-fuera',
        loadComponent: () => import('./features/marcas-fuera/marcas-fuera').then((m) => m.MarcasFuera),
      },
      {
        // Descuentos del mes para la planilla del ERP (ADR-061)
        path: 'descuentos',
        loadComponent: () => import('./features/descuentos/descuentos').then((m) => m.Descuentos),
      },
      {
        path: 'mi-perfil',
        loadComponent: () => import('./features/perfil/mi-perfil').then((m) => m.MiPerfil),
      },
      {
        // Las actas de RR.HH. (2026-10-20): van antes de la página de la persona para no caer en sus pestañas
        path: 'empleados/:id/actas/horas-extra',
        loadComponent: () => import('./features/actas/acta-horas-extra').then((m) => m.ActaHorasExtra),
      },
      {
        path: 'empleados/:id/actas/vacaciones',
        loadComponent: () => import('./features/actas/acta-vacaciones').then((m) => m.ActaVacaciones),
      },
      {
        // La página de una persona para RR.HH. (2026-10-20, ADR-079): una cabecera y pestañas.
        // Las pestañas leen el :id del padre (paramsInheritanceStrategy 'always').
        path: 'empleados/:id',
        loadComponent: () => import('./features/empleados/empleado-pagina').then((m) => m.EmpleadoPagina),
        children: [
          { path: '', redirectTo: 'resumen', pathMatch: 'full' },
          {
            path: 'resumen',
            loadComponent: () => import('./features/empleados/resumen-persona').then((m) => m.ResumenPersona),
          },
          {
            path: 'ficha',
            loadComponent: () => import('./features/perfil/ficha-empleado-rrhh').then((m) => m.FichaEmpleadoRrhh),
          },
          {
            path: 'vacaciones',
            loadComponent: () => import('./features/vacaciones/vacaciones-persona').then((m) => m.VacacionesPersona),
          },
          {
            path: 'descuentos',
            loadComponent: () => import('./features/descuentos/descuentos-persona').then((m) => m.DescuentosPersona),
          },
          {
            // Kardex del trabajador (ADR-054): todo lo de una persona para decidir
            path: 'kardex',
            loadComponent: () => import('./features/kardex/kardex').then((m) => m.Kardex),
          },
          {
            path: 'horario',
            loadComponent: () => import('./features/empleados/horario-persona').then((m) => m.HorarioPersona),
          },
          {
            path: 'equipo',
            loadComponent: () => import('./features/empleados/equipo-persona').then((m) => m.EquipoPersona),
          },
        ],
      },
      {
        // Mi equipo / Horario de todos (2026-10-19): la asistencia de la gente a cargo, como en la app
        path: 'mi-equipo',
        loadComponent: () => import('./features/mi-equipo/mi-equipo').then((m) => m.MiEquipo),
      },
      {
        path: 'mi-asistencia',
        loadComponent: () =>
          import('./features/mi-asistencia/mi-asistencia').then((m) => m.MiAsistencia),
      },
      {
        path: 'configuracion',
        loadComponent: () =>
          import('./features/configuracion/configuracion').then((m) => m.Configuracion),
      },
      {
        path: '**',
        loadComponent: () =>
          import('./features/en-construccion/en-construccion').then((m) => m.EnConstruccion),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
