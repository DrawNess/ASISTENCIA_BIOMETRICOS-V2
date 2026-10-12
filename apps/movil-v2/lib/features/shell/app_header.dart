import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';
import '../cuenta/cuenta_sheet.dart';
import '../notificaciones/notificaciones_sheet.dart';

/// `AppHeader`: 56 de alto, fondo blanco (en Inicio, `blueBg`). Logo completo a
/// la izquierda (alto 30, sin recortar). A la derecha: buscar, campana con
/// punto rojo y avatar de 32 que abre "Mi cuenta".
class AppHeader extends ConsumerWidget implements PreferredSizeWidget {
  const AppHeader({super.key, this.tenido = false});
  final bool tenido;

  @override
  Size get preferredSize => const Size.fromHeight(56);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    final ficha = ref.watch(miFichaProvider).value;
    final avisos = ref.watch(resumenAvisosProvider).value;
    final api = ref.watch(apiProvider);
    final nombre = ficha?.nombre ?? u?.nombre ?? '';
    return Container(
      height: 56,
      padding: const EdgeInsets.only(left: 18, right: 8),
      color: tenido ? AppColors.blueBg : AppColors.surface,
      child: Row(
        children: [
          Expanded(
            child: Align(
              alignment: Alignment.centerLeft,
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .62),
                child: Semantics(
                  image: true,
                  label: 'GEMMATEX · Maquinaria & Insumos Gráficos Publicitarios Textil',
                  child: Image.asset('assets/img/logo_gemmatex.png', height: 30, fit: BoxFit.contain, alignment: Alignment.centerLeft),
                ),
              ),
            ),
          ),
          BotonIcono(Icons.search_rounded, etiqueta: 'Buscar', alTocar: () => context.push('/buscar')),
          BotonIcono(
            Icons.notifications_none_rounded,
            etiqueta: (avisos?.noLeidas ?? 0) > 0 ? 'Notificaciones, ${avisos!.noLeidas} nuevas' : 'Notificaciones',
            punto: (avisos?.noLeidas ?? 0) > 0,
            alTocar: () => mostrarNotificaciones(context, ref),
          ),
          const SizedBox(width: 2),
          Semantics(
            button: true,
            label: 'Mi cuenta',
            child: InkWell(
              onTap: () => mostrarCuenta(context, ref),
              customBorder: const CircleBorder(),
              child: InitialsAvatar(nombre, tam: 32, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
            ),
          ),
          const SizedBox(width: 6),
        ],
      ),
    );
  }
}
