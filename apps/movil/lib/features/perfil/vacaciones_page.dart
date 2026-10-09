import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/widgets.dart';

/// Mis vacaciones: el saldo y el kardex gestión por gestión (ADR-060).
class VacacionesPage extends ConsumerWidget {
  const VacacionesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(vacacionesProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Mis vacaciones')),
      body: v.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(vacacionesProvider)),
        data: (v) {
          if (!v.vinculado) return const Vacio('Tu cuenta no está vinculada a una ficha de empleado.');
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Tarjeta(
                child: Column(
                  children: [
                    Text(
                      dias(v.saldo),
                      style: const TextStyle(fontSize: 44, fontWeight: FontWeight.w800, color: Gx.primario),
                    ),
                    const Text('días disponibles', style: TextStyle(color: Gx.apagado)),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(child: _Dato('Ganados', dias(v.ganados))),
                        Expanded(child: _Dato('Usados', dias(v.usados))),
                        Expanded(child: _Dato('Puedes pedir', dias(v.puedePedir))),
                      ],
                    ),
                    if (v.fechaIngreso != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          'Ingreso: ${corta(v.fechaIngreso!)}',
                          style: const TextStyle(color: Gx.apagado, fontSize: 12),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: () => context.push('/solicitudes/nueva?que=vacacion'),
                icon: const Icon(Icons.beach_access_outlined),
                label: const Text('Pedir vacaciones'),
              ),
              if (v.libro.isNotEmpty) ...[
                const Seccion('Gestión por gestión'),
                Tarjeta(
                  relleno: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: [
                      for (final g in v.libro.reversed)
                        ListTile(
                          dense: true,
                          title: Text('Gestión ${g.numero}${g.enCurso ? ' (en curso)' : ''}'),
                          subtitle: Text(
                            '${corta(g.desde)} al ${corta(g.hasta)} · ganó ${dias(g.generados)}, usó ${dias(g.gozados)}',
                          ),
                          trailing: Text(
                            dias(g.saldo),
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
              if (v.consumos.isNotEmpty) ...[
                const Seccion('Vacaciones tomadas'),
                Tarjeta(
                  relleno: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: [
                      for (final c in v.consumos.reversed)
                        ListTile(
                          dense: true,
                          title: Text(rango(c.desde, c.hasta)),
                          subtitle: c.motivo.isEmpty
                              ? null
                              : Text(c.motivo, maxLines: 1, overflow: TextOverflow.ellipsis),
                          trailing: Text('${dias(c.dias)} d'),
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

class _Dato extends StatelessWidget {
  const _Dato(this.etiqueta, this.valor);
  final String etiqueta;
  final String valor;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Text(
        valor,
        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Gx.navy),
      ),
      Text(etiqueta, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
    ],
  );
}
