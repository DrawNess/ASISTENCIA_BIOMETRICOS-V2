import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'agenda_page.dart';

final _eventoProvider = FutureProvider.autoDispose.family<Json, int>(
  (ref, id) => ref.watch(apiProvider).get<Json>('/eventos/$id'),
);

/// Un evento: cuándo, dónde, quiénes van, y responder si voy o no.
class EventoPage extends ConsumerWidget {
  const EventoPage({super.key, required this.id});
  final int id;

  Future<void> _responder(BuildContext context, WidgetRef ref, String respuesta) async {
    try {
      await ref.read(apiProvider).post('/eventos/$id/respuesta', {'respuesta': respuesta});
      ref.invalidate(_eventoProvider(id));
      ref.invalidate(agendaProvider);
      if (context.mounted) avisar(context, respuesta == 'acepta' ? 'Respondiste que vas.' : 'Respondiste que no vas.');
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(_eventoProvider(id));
    final u = ref.watch(usuarioProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Evento')),
      body: r.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_eventoProvider(id))),
        data: (e) {
          final inicia = texto(e['inicia']);
          final termina = texto(e['termina']);
          final todoElDia = siNo(e['todoElDia']);
          final participantes = lista(e['participantes']);
          final mia = participantes.where((p) => entero(p['usuarioId']) == u?.id).firstOrNull;
          final miRespuesta = texto(mia?['respuesta']);
          String nombre(Json p) =>
              texto((p['usuario'] as Map?)?['nombreCompleto']) ?? texto((p['usuario'] as Map?)?['email']) ?? '';
          final cuando = inicia == null
              ? ''
              : todoElDia
              ? larga(inicia.substring(0, 10))
              : '${larga(iso(DateTime.parse(inicia).toLocal()))}, ${hora(inicia)}${termina != null ? ' a ${hora(termina)}' : ''}';
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                texto(e['titulo']) ?? '',
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Gx.navy),
              ),
              const SizedBox(height: 12),
              Tarjeta(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.schedule_rounded, color: Gx.primario, size: 20),
                        const SizedBox(width: 8),
                        Expanded(child: Text(cuando)),
                      ],
                    ),
                    if (texto(e['lugar']) != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          const Icon(Icons.place_outlined, color: Gx.primario, size: 20),
                          const SizedBox(width: 8),
                          Expanded(child: Text(texto(e['lugar'])!)),
                        ],
                      ),
                    ],
                    if (texto(e['repeticion']) != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          const Icon(Icons.repeat_rounded, color: Gx.primario, size: 20),
                          const SizedBox(width: 8),
                          Expanded(child: Text(texto(e['repeticion'])!)),
                        ],
                      ),
                    ],
                    if (texto(e['descripcion']) != null) ...[const Divider(height: 24), Text(texto(e['descripcion'])!)],
                  ],
                ),
              ),
              if (mia != null && entero((e['creadoPor'] as Map?)?['id']) != u?.id) ...[
                const Seccion('¿Vas?'),
                Row(
                  children: [
                    Expanded(
                      child: miRespuesta == 'rechaza'
                          ? FilledButton.tonal(onPressed: null, child: const Text('No voy'))
                          : OutlinedButton(
                              onPressed: () => _responder(context, ref, 'rechaza'),
                              child: const Text('No voy'),
                            ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: miRespuesta == 'acepta'
                          ? FilledButton.tonal(onPressed: null, child: const Text('Voy'))
                          : FilledButton(onPressed: () => _responder(context, ref, 'acepta'), child: const Text('Voy')),
                    ),
                  ],
                ),
              ],
              if (participantes.isNotEmpty) ...[
                Seccion('Invitados (${participantes.length})'),
                Tarjeta(
                  relleno: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: [
                      for (final p in participantes)
                        ListTile(
                          dense: true,
                          leading: Avatar(nombre: nombre(p), tam: 32),
                          title: Text(nombre(p)),
                          trailing: Text(switch (texto(p['respuesta'])) {
                            'acepta' => 'Va',
                            'rechaza' => 'No va',
                            _ => 'Sin responder',
                          }, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                        ),
                    ],
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
