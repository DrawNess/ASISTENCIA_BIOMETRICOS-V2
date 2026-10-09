import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/datos.dart';
import '../core/sesion.dart';
import '../core/widgets.dart';
import 'tema.dart';

/// El marco de la app, como la maqueta: Inicio, Agenda, Marcar (al centro),
/// Solicitudes y Perfil, con íconos sin texto.
class ShellApp extends ConsumerWidget {
  const ShellApp({super.key, required this.nav});
  final StatefulNavigationShell nav;

  void _ir(int rama) => nav.goBranch(rama, initialLocation: rama == nav.currentIndex);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    final resumen = ref.watch(resumenAvisosProvider).value;
    final porAprobar = (resumen?.bandeja ?? 0);
    final ficha = ref.watch(miFichaProvider).value;
    final i = nav.currentIndex;
    return Scaffold(
      body: nav,
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: Gx.superficie,
          border: Border(top: BorderSide(color: Gx.linea)),
        ),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 58,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _Item(
                  etiqueta: 'Inicio',
                  activo: i == 0,
                  alTocar: () => _ir(0),
                  child: Icon(i == 0 ? Icons.home_rounded : Icons.home_outlined, size: 28),
                ),
                _Item(
                  etiqueta: 'Agenda',
                  activo: i == 1,
                  alTocar: () => _ir(1),
                  child: Icon(i == 1 ? Icons.calendar_month_rounded : Icons.calendar_month_outlined, size: 26),
                ),
                _Item(
                  etiqueta: u?.tiene('marcas.fuera') ?? false ? 'Marcar asistencia' : 'Mi día',
                  activo: false,
                  alTocar: () => context.push(u?.tiene('marcas.fuera') ?? false ? '/marcar' : '/historia/mi-dia'),
                  child: Container(
                    width: 48,
                    height: 34,
                    decoration: BoxDecoration(color: Gx.primario, borderRadius: BorderRadius.circular(12)),
                    child: const Icon(Icons.schedule_rounded, color: Colors.white, size: 22),
                  ),
                ),
                _Item(
                  etiqueta: 'Solicitudes',
                  activo: i == 2,
                  alTocar: () => _ir(2),
                  child: Badge(
                    isLabelVisible: porAprobar > 0,
                    label: Text('$porAprobar'),
                    child: Icon(
                      i == 2 ? Icons.assignment_turned_in_rounded : Icons.assignment_turned_in_outlined,
                      size: 26,
                    ),
                  ),
                ),
                _Item(
                  etiqueta: 'Mi perfil',
                  activo: i == 3,
                  alTocar: () => _ir(3),
                  child: Container(
                    padding: const EdgeInsets.all(2),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: i == 3 ? Gx.tinta : Colors.transparent, width: 1.5),
                    ),
                    child: Avatar(nombre: ficha?.nombre ?? u?.nombre ?? '', foto: ficha?.fotoUrl, tam: 26),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item({required this.etiqueta, required this.activo, required this.alTocar, required this.child});
  final String etiqueta;
  final bool activo;
  final VoidCallback alTocar;
  final Widget child;

  @override
  Widget build(BuildContext context) => Semantics(
    label: etiqueta,
    button: true,
    selected: activo,
    child: Tooltip(
      message: etiqueta,
      child: InkResponse(
        onTap: alTocar,
        radius: 28,
        child: SizedBox(
          width: 56,
          height: 44,
          child: Center(
            child: IconTheme(
              data: const IconThemeData(color: Gx.tinta),
              child: child,
            ),
          ),
        ),
      ),
    ),
  );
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
        smallSize: 9,
        backgroundColor: Gx.corazon,
        child: const Icon(Icons.notifications_none_rounded, size: 27),
      ),
    );
  }
}
