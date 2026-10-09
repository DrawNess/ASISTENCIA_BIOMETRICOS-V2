import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/sesion.dart';
import '../features/agenda/agenda_page.dart';
import '../features/agenda/evento_page.dart';
import '../features/anuncios/anuncio_page.dart';
import '../features/anuncios/anuncios_page.dart';
import '../features/asistencia/asistencia_page.dart';
import '../features/equipo/celulares_page.dart';
import '../features/equipo/marcas_equipo_page.dart';
import '../features/inicio/inicio_page.dart';
import '../features/login/login_page.dart';
import '../features/marcar/marcar_page.dart';
import '../features/mas/mas_page.dart';
import '../features/notificaciones/notificaciones_page.dart';
import '../features/perfil/clave_page.dart';
import '../features/perfil/perfil_page.dart';
import '../features/perfil/vacaciones_page.dart';
import '../features/solicitudes/adelanto_page.dart';
import '../features/solicitudes/nueva_solicitud_page.dart';
import '../features/solicitudes/permiso_page.dart';
import '../features/solicitudes/solicitudes_page.dart';
import 'shell.dart';

/// Las rutas de la app. Cinco pestañas abajo; "Marcar" se abre a pantalla completa.
final rutasProvider = Provider<GoRouter>((ref) {
  final aviso = ValueNotifier<int>(0);
  ref.listen(sesionProvider.select((s) => (s.iniciando, s.conectado)), (_, _) => aviso.value++);
  ref.onDispose(aviso.dispose);

  GoRoute ruta(String path, Widget Function(GoRouterState s) pagina, {List<RouteBase> hijas = const []}) =>
      GoRoute(path: path, builder: (_, s) => pagina(s), routes: hijas);

  return GoRouter(
    initialLocation: '/inicio',
    refreshListenable: aviso,
    redirect: (context, state) {
      final s = ref.read(sesionProvider);
      final lugar = state.matchedLocation;
      if (s.iniciando) return lugar == '/cargando' ? null : '/cargando';
      if (!s.conectado) return lugar == '/entrar' ? null : '/entrar';
      if (lugar == '/entrar' || lugar == '/cargando') return '/inicio';
      return null;
    },
    routes: [
      ruta('/cargando', (_) => const _Arranque()),
      ruta('/entrar', (_) => const LoginPage()),
      ruta('/marcar', (_) => const MarcarPage()),
      ruta('/avisos', (_) => const NotificacionesPage()),
      StatefulShellRoute.indexedStack(
        builder: (context, state, nav) => ShellApp(nav: nav),
        branches: [
          StatefulShellBranch(routes: [ruta('/inicio', (_) => const InicioPage())]),
          StatefulShellBranch(routes: [ruta('/asistencia', (_) => const AsistenciaPage())]),
          StatefulShellBranch(
            routes: [
              ruta(
                '/solicitudes',
                (s) => SolicitudesPage(pestana: s.uri.queryParameters['ver']),
                hijas: [
                  ruta('nueva', (s) => NuevaSolicitudPage(que: s.uri.queryParameters['que'])),
                  ruta('permiso/:id', (s) => PermisoPage(id: int.parse(s.pathParameters['id']!))),
                  ruta('adelanto/:id', (s) => AdelantoPage(id: int.parse(s.pathParameters['id']!))),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              ruta(
                '/agenda',
                (_) => const AgendaPage(),
                hijas: [ruta('evento/:id', (s) => EventoPage(id: int.parse(s.pathParameters['id']!)))],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              ruta(
                '/mas',
                (_) => const MasPage(),
                hijas: [
                  ruta(
                    'anuncios',
                    (_) => const AnunciosPage(),
                    hijas: [ruta(':id', (s) => AnuncioPage(id: int.parse(s.pathParameters['id']!)))],
                  ),
                  ruta('perfil', (_) => const PerfilPage()),
                  ruta('vacaciones', (_) => const VacacionesPage()),
                  ruta('clave', (_) => const ClavePage()),
                  ruta('equipo', (_) => const MarcasEquipoPage()),
                  ruta('celulares', (_) => const CelularesPage()),
                ],
              ),
            ],
          ),
        ],
      ),
    ],
  );
});

class _Arranque extends StatelessWidget {
  const _Arranque();
  @override
  Widget build(BuildContext context) => const Scaffold(body: Center(child: CircularProgressIndicator()));
}
