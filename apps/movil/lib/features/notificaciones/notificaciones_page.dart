import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/avisos.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

final _notificacionesProvider = FutureProvider.autoDispose<List<Notificacion>>((ref) async {
  final api = ref.watch(apiProvider);
  final r = lista(await api.get<List<dynamic>>('/notificaciones')).map(Notificacion.desde).toList();
  // Al abrir la lista quedan leídas (como el panel de la web).
  if (r.any((n) => !n.leida)) {
    try {
      await api.post('/notificaciones/leidas');
    } catch (_) {}
  }
  return r;
});

class NotificacionesPage extends ConsumerWidget {
  const NotificacionesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final n = ref.watch(_notificacionesProvider);
    ref.listen(_notificacionesProvider, (_, s) {
      if (s.hasValue) ref.invalidate(resumenAvisosProvider);
    });
    return Scaffold(
      appBar: AppBar(title: const Text('Avisos')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(_notificacionesProvider),
        child: n.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_notificacionesProvider)),
          data: (xs) => xs.isEmpty
              ? ListView(children: const [Vacio('No tienes avisos.', icono: Icons.notifications_none_rounded)])
              : ListView.separated(
                  itemCount: xs.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (_, i) {
                    final x = xs[i];
                    final a = avisoDe(x);
                    return ListTile(
                      tileColor: x.leida ? null : Gx.activo,
                      leading: Icon(
                        x.leida ? Icons.notifications_none_rounded : Icons.notifications_active_rounded,
                        color: Gx.primario,
                      ),
                      title: Text(a.titulo, style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text('${a.detalle}\n${x.cuando.isNotEmpty ? hace(x.cuando) : ''}'),
                      isThreeLine: true,
                      onTap: a.ruta == null ? null : () => context.go(a.ruta!),
                    );
                  },
                ),
        ),
      ),
    );
  }
}
