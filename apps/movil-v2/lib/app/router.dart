import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/data/sesion.dart';
import '../core/uso.dart';
import '../features/agenda/agenda_page.dart';
import '../features/anuncios/anuncios_page.dart';
import '../features/buscar/buscar_page.dart';
import '../features/cuenta/cambiar_clave_page.dart';
import '../features/cuenta/config_page.dart';
import '../features/terminos/terminos_page.dart';
import '../features/equipo/equipo_page.dart';
import '../features/inicio/inicio_page.dart';
import '../features/login/login_page.dart';
import '../features/perfil/perfil_page.dart';
import '../features/registro/registro_page.dart';
import '../features/shell/ramas_deslizables.dart';
import '../features/shell/shell_page.dart';
import '../features/solicitudes/adelanto_page.dart';
import '../features/registro/mi_permiso_page.dart';
import '../features/registro/fuera_horario_page.dart';
import '../features/solicitudes/nueva_solicitud_page.dart';

final _raiz = GlobalKey<NavigatorState>();

/// go_router + StatefulShellRoute con 4 ramas (la quinta posicion de la barra,
/// Marcar, no es una pantalla: abre una hoja). Rutas de la seccion 5 del brief.
final routerProvider = Provider<GoRouter>((ref) {
  final avisador = _Avisador(ref);
  ref.onDispose(avisador.dispose);
  final uso = ref.read(usoProvider);
  final router = _armar(ref, avisador);
  // Cada pantalla que se abre queda en la medicion de uso (ADR-072).
  router.routerDelegate.addListener(() => uso.pantalla(router.routerDelegate.currentConfiguration.uri.path));
  return router;
});

GoRouter _armar(Ref ref, Listenable avisador) {
  return GoRouter(
    navigatorKey: _raiz,
    initialLocation: '/inicio',
    refreshListenable: avisador,
    redirect: (context, state) {
      final s = ref.read(sesionProvider);
      if (s.iniciando) return null;
      final enLogin = state.matchedLocation == '/login';
      if (!s.conectado) return enLogin ? null : '/login';
      if (enLogin) return '/inicio';
      // La clave inicial del admin se cambia al entrar, antes de todo (ADR-093).
      final enClave = state.matchedLocation == '/cambiar-clave';
      if (s.usuario?.debeCambiarClave ?? false) return enClave ? null : '/cambiar-clave';
      if (enClave) return '/inicio';
      // Los términos vigentes se aceptan una sola vez, antes de todo (ADR-084);
      // con ?leer=1 es la misma pantalla, solo para releerlos.
      final enTerminos = state.matchedLocation == '/terminos';
      if (s.usuario?.terminosPendientes ?? false) return enTerminos ? null : '/terminos';
      if (enTerminos && state.uri.queryParameters['leer'] != '1') return '/inicio';
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, _) => const LoginPage()),
      StatefulShellRoute(
        builder: (context, state, shell) => ShellPage(shell: shell),
        // Las pestanas se pasan deslizando con el dedo (y cada rama queda viva).
        navigatorContainerBuilder: (context, shell, ramas) => RamasDeslizables(shell: shell, ramas: ramas),
        branches: [
          StatefulShellBranch(routes: [GoRoute(path: '/inicio', builder: (_, _) => const InicioPage())]),
          StatefulShellBranch(routes: [GoRoute(path: '/anuncios', builder: (_, s) => AnunciosPage(abrirId: s.uri.queryParameters['id']))]),
          StatefulShellBranch(
            routes: [GoRoute(path: '/agenda', builder: (_, s) => AgendaPage(dia: s.uri.queryParameters['dia'], calendario: s.uri.queryParameters['cal']))],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(path: '/registro', redirect: (_, _) => '/registro/asistencia'),
              GoRoute(
                path: '/registro/asistencia',
                builder: (_, s) => RegistroPage(pestana: 0, abrirDia: s.uri.queryParameters['dia']),
              ),
              GoRoute(
                path: '/registro/permisos',
                builder: (_, s) => RegistroPage(pestana: 1, subpestana: s.uri.queryParameters['tab']),
              ),
              // "Mi equipo" (jefe): la asistencia de su gente, dentro de Registro (brief 7.13).
              GoRoute(path: '/registro/equipo', builder: (_, _) => const RegistroPage(pestana: 2)),
            ],
          ),
        ],
      ),
      // Equipo / Horario de todos (RR.HH. desde el boton central; el jefe tambien puede entrar).
      GoRoute(path: '/equipo', parentNavigatorKey: _raiz, builder: (_, _) => const EquipoPage()),
      GoRoute(path: '/registro/permisos/nueva', parentNavigatorKey: _raiz, builder: (_, s) => NuevaSolicitudPage(tipo: s.uri.queryParameters['tipo'], fecha: s.uri.queryParameters['fecha'])),
      // El detalle de un anticipo o préstamo con su pago y sus cuotas (ADR-101).
      GoRoute(path: '/registro/adelanto/:id', parentNavigatorKey: _raiz, builder: (_, s) => AdelantoPage(id: int.tryParse(s.pathParameters['id'] ?? '') ?? 0)),
      GoRoute(
        path: '/registro/permiso/:id',
        parentNavigatorKey: _raiz,
        builder: (_, s) => MiPermisoPage(id: int.tryParse(s.pathParameters['id'] ?? '') ?? 0, enviada: s.uri.queryParameters['enviada'] == '1'),
      ),
      // Las marcas fuera del horario de la gente a cargo: el jefe directo decide (ADR-132).
      GoRoute(path: '/registro/fuera-horario', parentNavigatorKey: _raiz, builder: (_, _) => const FueraHorarioPage()),
      GoRoute(path: '/perfil', parentNavigatorKey: _raiz, builder: (_, s) => PerfilPage(pestana: s.uri.queryParameters['tab'])),
      GoRoute(path: '/config', parentNavigatorKey: _raiz, builder: (_, _) => const ConfigPage()),
      GoRoute(path: '/cambiar-clave', parentNavigatorKey: _raiz, builder: (_, _) => const CambiarClavePage()),
      GoRoute(path: '/terminos', parentNavigatorKey: _raiz, builder: (_, s) => TerminosPage(soloLectura: s.uri.queryParameters['leer'] == '1')),
      GoRoute(path: '/buscar', parentNavigatorKey: _raiz, builder: (_, _) => const BuscarPage()),
    ],
  );
}

/// Avisa al router cuando cambia la sesion (para redirigir al login o al inicio).
class _Avisador extends ChangeNotifier {
  _Avisador(Ref ref) {
    _sub = ref.listen(sesionProvider.select((s) => (s.iniciando, s.conectado)), (_, _) => notifyListeners());
  }
  late final ProviderSubscription _sub;
  @override
  void dispose() {
    _sub.close();
    super.dispose();
  }
}
