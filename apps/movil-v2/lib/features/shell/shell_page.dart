import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/actualizacion.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/notificaciones_locales.dart';
import '../../core/push.dart';
import '../bienvenida/bienvenida.dart';
import '../marcar/marcar_sheet.dart';
import 'agua_nav_bar.dart';
import 'app_header.dart';

/// El cascaron de las pestanas: cabecera, contenido y la barra "Agua".
/// El contenido lleva 84 px de margen inferior para que la barra no tape nada.
class ShellPage extends ConsumerWidget {
  const ShellPage({super.key, required this.shell});
  final StatefulNavigationShell shell;

  /// Rama de go_router (0 inicio, 1 anuncios, 2 agenda, 3 registro) -> posicion en la barra.
  static const _posicionDeRama = [0, 1, 3, 4];
  static const _ramaDePosicion = {0: 0, 1: 1, 3: 2, 4: 3};

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final posicion = _posicionDeRama[shell.currentIndex];
    // Para RR.HH. el boton central es "Equipo" (brief 5): abre el horario de todos.
    final equipo = ref.watch(usuarioProvider)?.veTodaLaEmpresa ?? false;
    // Cada vez que llega la semana (al abrir, al refrescar), se reprograman los recordatorios.
    ref.listen(semanaProvider, (_, s) {
      if (s.hasValue) programarRecordatorios(ref);
    });
    // El token de Firebase va a la API al entrar; no hace nada si ya esta (ADR-077).
    ref.read(pushProvider).iniciar();
    // Hay una version nueva de la app (ADR-113): la hoja sale sola la primera vez.
    ref.listen(versionNuevaProvider, (_, v) {
      final nueva = v.value;
      if (nueva != null) avisarVersionNueva(context, ref, nueva);
    });
    // Despues del primer ingreso con contrasena: "¿Quieres entrar con tu huella la proxima vez?".
    ref.listen(preguntarHuellaProvider, (_, v) {
      if (!v) return;
      ref.read(preguntarHuellaProvider.notifier).set(false);
      preguntarHuella(context, ref);
    });
    return Scaffold(
      backgroundColor: AppColors.surface,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            AppHeader(tenido: shell.currentIndex == 0),
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(child: shell),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: AguaNavBar(
                      indice: posicion,
                      equipo: equipo,
                      alElegir: (i) {
                        final rama = _ramaDePosicion[i];
                        if (rama != null) shell.goBranch(rama, initialLocation: rama == shell.currentIndex);
                      },
                      alMarcar: () => equipo ? context.push('/equipo') : abrirMarcar(context, ref),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Las pantallas fuera de las pestanas (perfil, configuracion, nueva solicitud,
/// buscar): cabecera con flecha y titulo, y la barra "Agua" sin gota (o con la
/// gota en `indice`: Equipo, para RR.HH., la lleva al centro).
class PaginaConBarra extends ConsumerWidget {
  const PaginaConBarra({super.key, required this.titulo, required this.child, this.acciones = const [], this.indice = -1});
  final String titulo;
  final Widget child;
  final List<Widget> acciones;
  final int indice;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final equipo = ref.watch(usuarioProvider)?.veTodaLaEmpresa ?? false;
    return Scaffold(
      backgroundColor: AppColors.surface,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Container(
              height: 56,
              padding: const EdgeInsets.only(left: 8, right: 8),
              child: Row(
                children: [
                  IconButton(
                    tooltip: 'Volver',
                    onPressed: () => context.canPop() ? context.pop() : context.go('/inicio'),
                    icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
                  ),
                  Expanded(child: Text(titulo, style: AppText.pantalla, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  ...acciones,
                ],
              ),
            ),
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(child: child),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: AguaNavBar(
                      indice: indice,
                      equipo: equipo,
                      alElegir: (i) => context.go(posicionesNav[i].ruta == '/registro' ? '/registro/asistencia' : posicionesNav[i].ruta),
                      alMarcar: () => equipo ? (indice == 2 ? null : context.push('/equipo')) : abrirMarcar(context, ref),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
