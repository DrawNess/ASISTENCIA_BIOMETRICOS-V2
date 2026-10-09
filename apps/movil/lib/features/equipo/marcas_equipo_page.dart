import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

final _marcasEquipoProvider = FutureProvider.autoDispose.family<List<MarcaFuera>, String>((ref, estado) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/marcas-fuera', query: {'estado': estado});
  return lista(r).map(MarcaFuera.desde).toList();
});

/// Las marcas de afuera de mi gente (jefe) o de todos (RR.HH.): aceptar o rechazar (ADR-066).
class MarcasEquipoPage extends ConsumerWidget {
  const MarcasEquipoPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Marcas de afuera'),
          bottom: const TabBar(
            tabs: [
              Tab(text: 'Por revisar'),
              Tab(text: 'Aceptadas'),
              Tab(text: 'Rechazadas'),
            ],
          ),
        ),
        body: const TabBarView(children: [_Lista('por_revisar'), _Lista('aceptada'), _Lista('rechazada')]),
      ),
    );
  }
}

class _Lista extends ConsumerWidget {
  const _Lista(this.estado);
  final String estado;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(_marcasEquipoProvider(estado));
    return RefreshIndicator(
      onRefresh: () async => ref.invalidate(_marcasEquipoProvider(estado)),
      child: r.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_marcasEquipoProvider(estado))),
        data: (xs) => xs.isEmpty
            ? ListView(
                children: [
                  Vacio(
                    estado == 'por_revisar' ? 'No hay marcas de afuera por revisar.' : 'No hay marcas en esta lista.',
                    icono: Icons.task_alt_rounded,
                  ),
                ],
              )
            : ListView.separated(
                padding: const EdgeInsets.all(16),
                itemCount: xs.length,
                separatorBuilder: (_, _) => const SizedBox(height: 12),
                itemBuilder: (_, i) => _MarcaCard(m: xs[i]),
              ),
      ),
    );
  }
}

class _MarcaCard extends ConsumerStatefulWidget {
  const _MarcaCard({required this.m});
  final MarcaFuera m;
  @override
  ConsumerState<_MarcaCard> createState() => _MarcaCardState();
}

class _MarcaCardState extends ConsumerState<_MarcaCard> {
  bool _trabajando = false;

  Future<void> _resolver(bool aceptar) async {
    final m = widget.m;
    String? motivo;
    if (!aceptar) {
      motivo = await pedirTexto(
        context,
        titulo: 'Rechazar la marca',
        ayuda:
            'Se borra la marca de ${m.empleadoNombre} del ${diaMes(m.fecha)} a las ${m.hora}: ese día se recalcula y puede quedar como falta. La persona recibe el motivo.',
        boton: 'Rechazar',
      );
      if (motivo == null) return;
    }
    setState(() => _trabajando = true);
    try {
      final api = ref.read(apiProvider);
      if (aceptar) {
        await api.post('/marcas-fuera/${m.id}/aceptar');
      } else {
        await api.post('/marcas-fuera/${m.id}/rechazar', {'motivo': motivo});
      }
      ref.invalidate(_marcasEquipoProvider);
      ref.invalidate(resumenAvisosProvider);
      if (mounted) avisar(context, aceptar ? 'Marca aceptada.' : 'Marca rechazada.');
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    } finally {
      if (mounted) setState(() => _trabajando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.m;
    return Tarjeta(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            m.empleadoNombre ?? '',
            style: const TextStyle(fontWeight: FontWeight.w800, color: Gx.navy, fontSize: 16),
          ),
          if (m.empleadoDetalle.isNotEmpty)
            Text(m.empleadoDetalle, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: _Foto(ruta: m.foto, pie: m.fotoBorrada ? 'Foto borrada (90 días)' : 'Al marcar'),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _Foto(ruta: m.fotoPerfil, pie: 'Foto de perfil'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text('${larga(m.fecha)}, ${m.hora}', style: const TextStyle(fontWeight: FontWeight.w700)),
          Row(
            children: [
              Text('Precisión unos ${m.precisionM} m', style: const TextStyle(color: Gx.apagado)),
              const Spacer(),
              TextButton.icon(
                onPressed: () => launchUrl(Uri.parse(m.mapa), mode: LaunchMode.externalApplication),
                icon: const Icon(Icons.map_outlined, size: 18),
                label: const Text('Mapa'),
              ),
            ],
          ),
          if (m.celular != null) Text('Celular: ${m.celular}', style: const TextStyle(color: Gx.apagado, fontSize: 12)),
          for (final a in m.alertas)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Aviso(a, tono: 'espera'),
            ),
          const SizedBox(height: 10),
          if (m.estado == 'por_revisar')
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: _trabajando ? null : () => _resolver(false),
                    child: const Text('Rechazar'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton(
                    onPressed: _trabajando ? null : () => _resolver(true),
                    child: const Text('Aceptar'),
                  ),
                ),
              ],
            )
          else ...[
            Text(
              '${m.estadoTexto}${m.revisadoPor != null ? ' por ${m.revisadoPor}' : ''}',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            if (m.motivoRechazo != null) Text('Motivo: ${m.motivoRechazo}', style: const TextStyle(color: Gx.apagado)),
            if (m.estado == 'aceptada')
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton(
                  onPressed: _trabajando ? null : () => _resolver(false),
                  child: const Text('Rechazar de todos modos'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _Foto extends StatelessWidget {
  const _Foto({required this.ruta, required this.pie});
  final String? ruta;
  final String pie;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      AspectRatio(
        aspectRatio: 3 / 4,
        child: FotoApi(
          ruta,
          alternativa: Container(
            color: Gx.fondo,
            child: const Icon(Icons.person_outline_rounded, color: Gx.borde, size: 40),
          ),
        ),
      ),
      const SizedBox(height: 4),
      Text(pie, style: const TextStyle(color: Gx.apagado, fontSize: 11)),
    ],
  );
}
