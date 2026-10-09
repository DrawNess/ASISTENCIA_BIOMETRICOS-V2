import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/shell.dart';
import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Lo de los próximos 30 días: eventos, permisos aprobados, feriados y tareas con fecha.
final agendaProvider = FutureProvider<List<ItemAgenda>>((ref) async {
  final hoy = await ref.watch(hoyProvider.future);
  final hasta = iso(deIso(hoy).add(const Duration(days: 30)));
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/agenda', query: {'desde': hoy, 'hasta': hasta});
  final items = lista(r).map(ItemAgenda.desde).toList()..sort((a, b) => a.dia.compareTo(b.dia));
  return items;
});

final tareasProvider = FutureProvider<List<Tarea>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/tareas/mias', query: {'estado': 'pendiente'});
  return lista(r).map(Tarea.desde).toList();
});

class AgendaPage extends ConsumerWidget {
  const AgendaPage({super.key});

  Future<void> _completar(BuildContext context, WidgetRef ref, Tarea t) async {
    try {
      await ref.read(apiProvider).post('/tareas/${t.id}/completar');
      ref.invalidate(tareasProvider);
      ref.invalidate(agendaProvider);
      if (context.mounted) avisar(context, 'Tarea completada.');
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  Future<void> _nuevaTarea(BuildContext context, WidgetRef ref) async {
    final titulo = await pedirTexto(
      context,
      titulo: 'Nueva tarea',
      etiqueta: '¿Qué tienes que hacer?',
      boton: 'Agregar',
      minimo: 1,
    );
    if (titulo == null) return;
    try {
      await ref.read(apiProvider).post('/tareas', {'titulo': titulo});
      ref.invalidate(tareasProvider);
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final agenda = ref.watch(agendaProvider);
    final tareas = ref.watch(tareasProvider).value ?? const <Tarea>[];
    return Scaffold(
      appBar: AppBar(title: const Text('Agenda'), actions: const [Campana(), SizedBox(width: 4)]),
      floatingActionButton: FloatingActionButton(
        tooltip: 'Nueva tarea',
        onPressed: () => _nuevaTarea(context, ref),
        child: const Icon(Icons.add_task_rounded),
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(agendaProvider);
          ref.invalidate(tareasProvider);
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
          children: [
            if (tareas.isNotEmpty) ...[
              const Seccion('Tareas pendientes'),
              Tarjeta(
                relleno: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    for (final t in tareas)
                      CheckboxListTile(
                        value: false,
                        onChanged: (_) => _completar(context, ref, t),
                        controlAffinity: ListTileControlAffinity.leading,
                        title: Text(t.titulo),
                        subtitle: Text(
                          [
                            if (t.fechaLimite != null) 'Para el ${diaMes(t.fechaLimite!)}',
                            if (t.creadaPor != null) 'De ${t.creadaPor}',
                            if (t.prioridad == 'alta' || t.prioridad == 'urgente') 'Prioridad ${t.prioridad}',
                          ].join(' · '),
                        ),
                      ),
                  ],
                ),
              ),
            ],
            const Seccion('Próximos 30 días'),
            ...agenda.when(
              loading: () => [const Cargando()],
              error: (e, _) => [ErrorConReintento(e, alReintentar: () => ref.invalidate(agendaProvider))],
              data: (items) {
                final visibles = items.where((i) => i.tipo != 'tarea').toList();
                if (visibles.isEmpty) {
                  return [
                    const Vacio(
                      'No tienes nada en la agenda en los próximos días.',
                      icono: Icons.event_available_outlined,
                    ),
                  ];
                }
                final porDia = <String, List<ItemAgenda>>{};
                for (final i in visibles) {
                  porDia.putIfAbsent(iso(i.dia), () => []).add(i);
                }
                return [
                  for (final e in porDia.entries) ...[
                    Padding(
                      padding: const EdgeInsets.fromLTRB(4, 10, 4, 6),
                      child: Text(
                        larga(e.key),
                        style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.apagado),
                      ),
                    ),
                    for (final i in e.value) _ItemFila(i: i),
                  ],
                ];
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _ItemFila extends StatelessWidget {
  const _ItemFila({required this.i});
  final ItemAgenda i;

  @override
  Widget build(BuildContext context) {
    final (icono, color) = switch (i.tipo) {
      'evento' || 'cita' => (Icons.event_rounded, Gx.primario),
      'permiso' => (Icons.beach_access_rounded, Gx.exito),
      'feriado' => (Icons.flag_rounded, Gx.aviso),
      'cumple' => (Icons.cake_outlined, Gx.peligro),
      _ => (Icons.circle_outlined, Gx.apagado),
    };
    final cuando = i.todoElDia || i.inicia == null
        ? 'Todo el día'
        : '${hora(i.inicia!)}${i.termina != null ? ' a ${hora(i.termina!)}' : ''}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Tarjeta(
        relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        alTocar: i.eventoId != null ? () => context.push('/agenda/evento/${i.eventoId}') : null,
        child: Row(
          children: [
            Icon(icono, color: color),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    i.titulo,
                    style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                  ),
                  Text(
                    [cuando, if (texto(i.meta['lugar']) != null) texto(i.meta['lugar'])!].join(' · '),
                    style: const TextStyle(color: Gx.apagado, fontSize: 13),
                  ),
                ],
              ),
            ),
            if (i.eventoId != null) const Icon(Icons.chevron_right_rounded, color: Gx.apagado),
          ],
        ),
      ),
    );
  }
}
