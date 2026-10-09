import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// En el Inicio: el botón de marcar fuera de la oficina, o por qué no se puede
/// desde este celular (y pedirlo).
class CelularCard extends ConsumerWidget {
  const CelularCard({super.key});

  Future<void> _pedir(BuildContext context, WidgetRef ref) async {
    final motivo = await pedirTexto(
      context,
      titulo: 'Marcar desde este celular',
      ayuda: 'RR.HH. lo aprueba. Desde ese momento marcas solo desde este celular y el anterior queda dado de baja.',
      etiqueta: '¿Por qué? (cambié de celular, se me perdió...)',
      boton: 'Pedir',
    );
    if (motivo == null) return;
    try {
      await ref.read(apiProvider).post('/celulares/mio/pedir', {'motivo': motivo});
      ref.invalidate(celularProvider);
      if (context.mounted) avisar(context, 'Listo: RR.HH. va a revisar tu pedido.');
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = ref.watch(celularProvider);
    return c.when(
      loading: () => const SizedBox(height: 90, child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
      error: (e, _) => Aviso(describirError(e), tono: 'espera'),
      data: (cel) {
        if (cel.puedeMarcar) {
          return Material(
            color: Gx.primario,
            borderRadius: BorderRadius.circular(18),
            child: InkWell(
              borderRadius: BorderRadius.circular(18),
              onTap: () => context.push('/marcar'),
              child: const Padding(
                padding: EdgeInsets.all(18),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 26,
                      backgroundColor: Colors.white24,
                      child: Icon(Icons.fingerprint_rounded, color: Colors.white, size: 30),
                    ),
                    SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Marcar',
                            style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                          ),
                          Text('Fuera de la oficina, con foto y ubicación', style: TextStyle(color: Colors.white70)),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right_rounded, color: Colors.white),
                  ],
                ),
              ),
            ),
          );
        }
        return Tarjeta(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Row(
                children: [
                  Icon(Icons.phone_android_rounded, color: Gx.apagado),
                  SizedBox(width: 8),
                  Text(
                    'Marcar fuera de la oficina',
                    style: TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Aviso(
                cel.otroActivo != null ? '${cel.mensaje} Hoy marcas desde: ${cel.otroActivo}.' : cel.mensaje,
                tono: cel.estado == 'pendiente' ? 'espera' : 'info',
              ),
              if (cel.puedePedirCambio) ...[
                const SizedBox(height: 10),
                OutlinedButton.icon(
                  onPressed: () => _pedir(context, ref),
                  icon: const Icon(Icons.swap_horiz_rounded),
                  label: const Text('Pedir marcar desde este celular'),
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}
