import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';

/// Las pestanas se pasan deslizando con el dedo (Inicio → Anuncios → Agenda →
/// Registro y al reves). Es el contenedor de las ramas del StatefulShellRoute:
/// un PageView con cada rama viva (su scroll y su estado no se pierden al
/// pasar a otra). Tocar la barra anima hasta la pestana; deslizar avisa al
/// router, y la gota de la barra la sigue.
class RamasDeslizables extends StatefulWidget {
  const RamasDeslizables({super.key, required this.shell, required this.ramas});
  final StatefulNavigationShell shell;
  final List<Widget> ramas;
  @override
  State<RamasDeslizables> createState() => _RamasDeslizablesState();
}

class _RamasDeslizablesState extends State<RamasDeslizables> {
  late final PageController _c = PageController(initialPage: widget.shell.currentIndex);
  bool _animando = false;

  @override
  void didUpdateWidget(covariant RamasDeslizables old) {
    super.didUpdateWidget(old);
    final i = widget.shell.currentIndex;
    if (i == old.shell.currentIndex || !_c.hasClients || _c.page?.round() == i) return;
    // Vino de la barra (o de un enlace): la pagina sigue a la rama.
    _animando = true;
    final reducir = MediaQuery.disableAnimationsOf(context);
    final ida = reducir
        ? Future<void>.sync(() => _c.jumpToPage(i))
        : _c.animateToPage(i, duration: const Duration(milliseconds: 280), curve: AppCurves.ease);
    ida.whenComplete(() => _animando = false);
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => PageView(
    controller: _c,
    physics: const PageScrollPhysics(parent: ClampingScrollPhysics()),
    onPageChanged: (i) {
      // Deslizo con el dedo: la rama sigue a la pagina.
      if (!_animando && i != widget.shell.currentIndex) widget.shell.goBranch(i);
    },
    children: [for (final r in widget.ramas) _Viva(child: r)],
  );
}

/// Mantiene viva la rama aunque no se vea: su scroll y lo cargado se conservan.
class _Viva extends StatefulWidget {
  const _Viva({required this.child});
  final Widget child;
  @override
  State<_Viva> createState() => _VivaState();
}

class _VivaState extends State<_Viva> with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return widget.child;
  }
}
