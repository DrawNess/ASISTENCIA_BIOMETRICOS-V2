import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/datos.dart';
import 'tema.dart';

/// El marco de la app: la barra de abajo con las cinco pestañas.
class ShellApp extends ConsumerWidget {
  const ShellApp({super.key, required this.nav});
  final StatefulNavigationShell nav;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final resumen = ref.watch(resumenAvisosProvider).value;
    final porAprobar = (resumen?.bandeja ?? 0) + (resumen?.marcasPorRevisar ?? 0);
    return Scaffold(
      body: nav,
      bottomNavigationBar: NavigationBar(
        selectedIndex: nav.currentIndex,
        onDestinationSelected: (i) => nav.goBranch(i, initialLocation: i == nav.currentIndex),
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: 'Inicio',
          ),
          const NavigationDestination(
            icon: Icon(Icons.schedule_outlined),
            selectedIcon: Icon(Icons.schedule_rounded),
            label: 'Asistencia',
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: porAprobar > 0,
              label: Text('$porAprobar'),
              child: const Icon(Icons.assignment_outlined),
            ),
            selectedIcon: const Icon(Icons.assignment_rounded),
            label: 'Solicitudes',
          ),
          const NavigationDestination(
            icon: Icon(Icons.event_outlined),
            selectedIcon: Icon(Icons.event_rounded),
            label: 'Agenda',
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: (resumen?.noLeidas ?? 0) > 0,
              backgroundColor: Gx.peligro,
              smallSize: 8,
              child: const Icon(Icons.menu_rounded),
            ),
            label: 'Más',
          ),
        ],
      ),
    );
  }
}

/// La campana para la barra de arriba, con las no leídas.
class Campana extends ConsumerWidget {
  const Campana({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final n = ref.watch(resumenAvisosProvider).value?.noLeidas ?? 0;
    return IconButton(
      tooltip: 'Avisos',
      onPressed: () => context.push('/avisos'),
      icon: Badge(
        isLabelVisible: n > 0,
        label: Text(n > 9 ? '9+' : '$n'),
        child: const Icon(Icons.notifications_none_rounded),
      ),
    );
  }
}
