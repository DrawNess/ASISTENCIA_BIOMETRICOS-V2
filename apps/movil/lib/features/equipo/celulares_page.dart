import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

final _celularesProvider = FutureProvider.autoDispose<List<CelularRegistrado>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/celulares');
  return lista(r).map(CelularRegistrado.desde).toList();
});

/// RR.HH.: los celulares desde los que se marca. Cada persona marca desde uno;
/// si cambia, lo pide desde el nuevo y aquí se aprueba (ADR-066).
class CelularesPage extends ConsumerWidget {
  const CelularesPage({super.key});

  Future<void> _accion(BuildContext context, WidgetRef ref, CelularRegistrado c, bool aprobar) async {
    String? motivo;
    if (!aprobar) {
      motivo = await pedirTexto(
        context,
        titulo: c.estado == 'activo' ? 'Dar de baja' : 'Rechazar',
        ayuda: '${c.persona} no podrá marcar desde ${c.nombre ?? 'ese celular'}.',
        boton: 'Confirmar',
        minimo: 0,
      );
      if (motivo == null) return;
    }
    try {
      final api = ref.read(apiProvider);
      if (aprobar) {
        await api.post('/celulares/${c.id}/aprobar');
      } else {
        await api.post('/celulares/${c.id}/rechazar', {if (motivo!.isNotEmpty) 'motivo': motivo});
      }
      ref.invalidate(_celularesProvider);
      if (context.mounted) {
        avisar(context, aprobar ? 'Aprobado: ${c.persona} ya marca desde ${c.nombre ?? 'ese celular'}.' : 'Listo.');
      }
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(_celularesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Celulares')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(_celularesProvider),
        child: r.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_celularesProvider)),
          data: (xs) => xs.isEmpty
              ? ListView(children: const [Vacio('Todavía nadie entró desde la app.')])
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: xs.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final c = xs[i];
                    final tono = switch (c.estado) {
                      'activo' => 'bien',
                      'pendiente' => 'espera',
                      'rechazado' || 'revocado' => 'mal',
                      _ => 'neutro',
                    };
                    return Tarjeta(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  c.persona,
                                  style: const TextStyle(fontWeight: FontWeight.w800, color: Gx.navy),
                                ),
                              ),
                              Pildora.estado(c.estadoTexto, tono),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            [
                              c.nombre ?? 'Sin nombre',
                              c.plataforma,
                              if (c.ultimoUso != null) 'usado ${hace(c.ultimoUso!)}',
                            ].whereType<String>().join(' · '),
                            style: const TextStyle(color: Gx.apagado, fontSize: 13),
                          ),
                          if (c.motivo != null)
                            Padding(padding: const EdgeInsets.only(top: 4), child: Text('"${c.motivo}"')),
                          if (c.estado == 'pendiente') ...[
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton(
                                    onPressed: () => _accion(context, ref, c, false),
                                    child: const Text('Rechazar'),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: FilledButton(
                                    onPressed: () => _accion(context, ref, c, true),
                                    child: const Text('Aprobar'),
                                  ),
                                ),
                              ],
                            ),
                          ] else if (c.estado == 'activo')
                            Align(
                              alignment: Alignment.centerLeft,
                              child: TextButton(
                                onPressed: () => _accion(context, ref, c, false),
                                child: const Text('Dar de baja'),
                              ),
                            ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ),
    );
  }
}
