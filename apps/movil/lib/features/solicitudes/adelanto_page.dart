import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'solicitudes_page.dart';

final _adelantoProvider = FutureProvider.autoDispose.family<Json, int>(
  (ref, id) => ref.watch(apiProvider).get<Json>('/adelantos/$id'),
);

/// Un anticipo o préstamo: el recorrido y el estado de cuenta (ADR-064).
class AdelantoPage extends ConsumerStatefulWidget {
  const AdelantoPage({super.key, required this.id});
  final int id;
  @override
  ConsumerState<AdelantoPage> createState() => _AdelantoPageState();
}

class _AdelantoPageState extends ConsumerState<AdelantoPage> {
  bool _trabajando = false;

  Future<void> _hacer(Future<void> Function(Api api) accion, String listo) async {
    setState(() => _trabajando = true);
    try {
      await accion(ref.read(apiProvider));
      ref.invalidate(_adelantoProvider(widget.id));
      ref.invalidate(bandejaAdelantosProvider);
      refrescarTodo(ref);
      if (mounted) avisar(context, listo);
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    } finally {
      if (mounted) setState(() => _trabajando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = ref.watch(_adelantoProvider(widget.id));
    final u = ref.watch(usuarioProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Anticipo o préstamo')),
      body: r.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_adelantoProvider(widget.id))),
        data: (j) {
          final a = Adelanto.desde(j);
          final limite = j['limite'] is Map ? Map<String, dynamic>.from(j['limite']) : null;
          final mio = u?.empleadoId == a.empleadoId;
          final tono = switch (a.estado) {
            'aprobado' || 'pagado' || 'descontado' => 'bien',
            'rechazado' || 'anulado' => 'mal',
            'cancelado' => 'neutro',
            _ => 'espera',
          };
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      a.tipoTexto,
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Gx.navy),
                    ),
                  ),
                  Pildora.estado(a.estadoTexto, tono),
                ],
              ),
              if (!mio)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(a.empleadoNombre, style: const TextStyle(color: Gx.apagado)),
                ),
              const SizedBox(height: 14),
              Tarjeta(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      bs(a.monto),
                      style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800, color: Gx.navy),
                    ),
                    if (a.esPrestamo)
                      Text('${a.cuotas} cuotas de ${bs(a.cuota)}', style: const TextStyle(color: Gx.apagado)),
                    const SizedBox(height: 10),
                    const Text('Para qué es', style: TextStyle(color: Gx.apagado, fontSize: 12)),
                    Text(a.motivo),
                    if (a.rechazoMotivo != null) ...[
                      const SizedBox(height: 10),
                      const Text('Motivo del rechazo', style: TextStyle(color: Gx.apagado, fontSize: 12)),
                      Text(a.rechazoMotivo!),
                    ],
                    Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: Text('Pedido ${hace(a.creado)}', style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                    ),
                  ],
                ),
              ),
              if (limite != null && !mio) ...[
                const SizedBox(height: 12),
                Aviso(
                  siNo(limite['entra'])
                      ? 'Está dentro de lo que puede deber.'
                      : (texto(limite['motivo']) ?? 'Pasa el límite de lo que puede deber.'),
                  tono: siNo(limite['entra']) ? 'bien' : 'mal',
                ),
                if (a.debe != null && a.debe! > 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text('Ya debe ${bs(a.debe!)}.', style: const TextStyle(color: Gx.apagado)),
                  ),
              ],
              if (a.movimientos.isNotEmpty) ...[
                const Seccion('Estado de cuenta'),
                Tarjeta(
                  relleno: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: [
                      for (final m in a.movimientos)
                        ListTile(
                          dense: true,
                          title: Text(m.tipoTexto),
                          subtitle: Text([corta(m.fecha), if (m.detalle != null) m.detalle!].join(' · ')),
                          trailing: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Text(bs(m.monto), style: const TextStyle(fontWeight: FontWeight.w700)),
                              Text('debe ${bs(m.saldo)}', style: const TextStyle(color: Gx.apagado, fontSize: 11)),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ],
              if (a.puedeAprobar || a.puedeRechazar) ...[
                const SizedBox(height: 16),
                Row(
                  children: [
                    if (a.puedeRechazar)
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _trabajando
                              ? null
                              : () async {
                                  final m = await pedirTexto(
                                    context,
                                    titulo: 'Rechazar',
                                    ayuda: 'La persona va a leer el motivo.',
                                    boton: 'Rechazar',
                                  );
                                  if (m != null) {
                                    await _hacer(
                                      (api) => api.post('/adelantos/${a.id}/rechazar', {'motivo': m}),
                                      'Rechazado.',
                                    );
                                  }
                                },
                          child: const Text('Rechazar'),
                        ),
                      ),
                    if (a.puedeAprobar && a.puedeRechazar) const SizedBox(width: 12),
                    if (a.puedeAprobar)
                      Expanded(
                        child: FilledButton(
                          onPressed: _trabajando
                              ? null
                              : () async {
                                  if (await confirmar(
                                    context,
                                    titulo: 'Aprobar',
                                    texto: '¿Apruebas ${a.tipoTexto.toLowerCase()} de ${bs(a.monto)}?',
                                    boton: 'Aprobar',
                                  )) {
                                    await _hacer((api) => api.post('/adelantos/${a.id}/aprobar'), 'Aprobado.');
                                  }
                                },
                          child: const Text('Aprobar'),
                        ),
                      ),
                  ],
                ),
              ],
              if (a.puedeCancelar) ...[
                const SizedBox(height: 16),
                OutlinedButton(
                  style: OutlinedButton.styleFrom(foregroundColor: Gx.peligro),
                  onPressed: _trabajando
                      ? null
                      : () async {
                          if (await confirmar(
                            context,
                            titulo: 'Cancelar el pedido',
                            texto: '¿Cancelas este pedido?',
                            boton: 'Cancelarlo',
                          )) {
                            await _hacer((api) => api.post('/adelantos/${a.id}/cancelar'), 'Pedido cancelado.');
                          }
                        },
                  child: const Text('Cancelar el pedido'),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}
