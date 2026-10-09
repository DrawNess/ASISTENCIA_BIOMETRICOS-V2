import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:visibility_detector/visibility_detector.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/mi_dia.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import '../anuncios/feed.dart';
import '../anuncios/post_card.dart';
import '../historias/historias.dart';

/// El Inicio como Instagram (maqueta, pantalla 1): historias, mi llegada, lo
/// que espera mi aprobación y el muro de anuncios.
class InicioPage extends ConsumerStatefulWidget {
  const InicioPage({super.key});
  @override
  ConsumerState<InicioPage> createState() => _InicioPageState();
}

class _InicioPageState extends ConsumerState<InicioPage> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 900) ref.read(feedProvider.notifier).cargarMas();
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _refrescar() async {
    refrescarTodo(ref);
    ref.invalidate(resumenAgendaProvider);
    ref.invalidate(cumpleanosProvider);
    ref.invalidate(documentosProvider);
    ref.invalidate(ausentesHoyProvider);
    ref.invalidate(miDiaProvider);
    await ref.read(sesionProvider.notifier).refrescar();
    ref.invalidate(feedProvider);
    try {
      await ref.read(feedProvider.future);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    if (u == null) return const Scaffold(body: Cargando());
    final feed = ref.watch(feedProvider);
    final destinos = ref.watch(destinosProvider).value;
    final puedePublicar = destinos != null && (destinos.empresa || destinos.areas.isNotEmpty);
    final noLeidas = ref.watch(resumenAvisosProvider).value?.noLeidas ?? 0;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: const Text(
          'Gemmatex',
          style: TextStyle(fontSize: 25, fontWeight: FontWeight.w900, color: Gx.primario, letterSpacing: -1),
        ),
        actions: [
          if (puedePublicar)
            IconButton(
              tooltip: 'Publicar un anuncio',
              onPressed: () => context.push('/publicar'),
              icon: const Icon(Icons.add_box_outlined, size: 27),
            ),
          IconButton(
            tooltip: 'Avisos',
            onPressed: () => context.push('/avisos'),
            icon: Badge(
              isLabelVisible: noLeidas > 0,
              smallSize: 9,
              backgroundColor: Gx.corazon,
              child: const Icon(Icons.notifications_none_rounded, size: 27),
            ),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refrescar,
        child: CustomScrollView(
          controller: _scroll,
          slivers: [
            const SliverToBoxAdapter(
              child: Padding(padding: EdgeInsets.only(top: 4, bottom: 8), child: FilaHistorias()),
            ),
            if (u.empleadoId != null) const SliverToBoxAdapter(child: _Llegada()),
            const SliverToBoxAdapter(child: _TeEsperan()),
            if (u.tiene('marcas.fuera')) const SliverToBoxAdapter(child: _AvisoCelular()),
            const SliverToBoxAdapter(child: Divider()),
            ...feed.when(
              loading: () => [const SliverToBoxAdapter(child: Cargando())],
              error: (e, _) => [
                SliverToBoxAdapter(child: ErrorConReintento(e, alReintentar: () => ref.invalidate(feedProvider))),
              ],
              data: (xs) => [
                if (xs.isEmpty)
                  const SliverToBoxAdapter(child: Vacio('Todavía no hay anuncios.', icono: Icons.campaign_outlined)),
                SliverList.builder(
                  itemCount: xs.length,
                  itemBuilder: (_, i) => VisibilityDetector(
                    key: ValueKey('anuncio-${xs[i].id}'),
                    onVisibilityChanged: (v) {
                      if (v.visibleFraction > 0.6) ref.read(feedProvider.notifier).visto(xs[i]);
                    },
                    child: PostCard(a: xs[i]),
                  ),
                ),
                SliverToBoxAdapter(
                  child: ref.read(feedProvider.notifier).hayMas
                      ? const Padding(
                          padding: EdgeInsets.all(24),
                          child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                        )
                      : (xs.isEmpty
                            ? const SizedBox(height: 24)
                            : const Padding(
                                padding: EdgeInsets.all(28),
                                child: Center(
                                  child: Text(
                                    'Estás al día',
                                    style: TextStyle(color: Gx.apagado, fontWeight: FontWeight.w700),
                                  ),
                                ),
                              )),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// "Llegaste 08:52 · 12 min tarde", con el retraso y los permisos del mes.
class _Llegada extends ConsumerWidget {
  const _Llegada();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final m = ref.watch(miDiaProvider).value;
    if (m == null) return const SizedBox(height: 4);
    final r = m.resumen;
    final String titulo;
    final String valor;
    Widget? chip;
    if (!m.laborable) {
      titulo = m.dia?.feriado != null ? 'Feriado' : 'Hoy';
      valor = m.dia?.feriado ?? 'Sin jornada';
    } else if (m.conPermiso) {
      titulo = 'Hoy';
      valor = 'Con permiso';
    } else if (m.llegada == null) {
      titulo = 'Tu entrada';
      valor = m.entradaEsperada ?? '--:--';
      chip = const ChipColor('Sin marcar', color: Gx.texto2, fondo: Colors.white);
    } else {
      titulo = 'Llegaste';
      valor = m.llegada!;
      chip = m.retraso > 0
          ? ChipColor('${m.retraso} min tarde', color: Gx.aviso, fondo: Gx.avisoFondo)
          : const ChipColor('A tiempo', color: Gx.exito, fondo: Gx.exitoFondo);
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 10),
      child: Material(
        color: Gx.activo,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFFCFDDF8)),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => context.push('/historia/mi-dia'),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      titulo,
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Gx.texto2),
                    ),
                    Text(
                      valor,
                      style: TextStyle(fontSize: valor.length > 6 ? 20 : 26, fontWeight: FontWeight.w900, height: 1.1),
                    ),
                  ],
                ),
                if (chip != null) ...[const SizedBox(width: 8), chip],
                const Spacer(),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text.rich(
                      TextSpan(
                        text: 'Retraso mes ',
                        children: [
                          TextSpan(
                            text: '${r?.retrasoMinutos ?? 0} min',
                            style: TextStyle(
                              fontWeight: FontWeight.w900,
                              color: (r?.retrasoMinutos ?? 0) > 0 ? Gx.aviso : Gx.tinta,
                            ),
                          ),
                        ],
                      ),
                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Gx.texto2),
                    ),
                    Text.rich(
                      TextSpan(
                        text: 'Permisos ',
                        children: [
                          TextSpan(
                            text: '${dias(r?.permisosDias ?? 0)} días',
                            style: const TextStyle(fontWeight: FontWeight.w900, color: Gx.tinta),
                          ),
                        ],
                      ),
                      style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Gx.texto2),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "5 permisos esperan tu aprobación · Revisar" y las marcas de afuera por revisar.
class _TeEsperan extends ConsumerWidget {
  const _TeEsperan();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(resumenAvisosProvider).value;
    final u = ref.watch(usuarioProvider);
    if (r == null || u == null) return const SizedBox.shrink();
    Widget fila(int n, String texto, String ruta, {bool push = false}) => Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
      child: Material(
        color: Gx.naranjaFondo,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () => push ? context.push(ruta) : context.go(ruta),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Container(
                  width: 30,
                  height: 30,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(9)),
                  child: Text(
                    '$n',
                    style: const TextStyle(color: Gx.naranja, fontSize: 15, fontWeight: FontWeight.w900),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(texto, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                ),
                const Text(
                  'Revisar',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Gx.primario),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    return Column(
      children: [
        if (r.bandeja > 0)
          fila(
            r.bandeja,
            r.bandeja == 1 ? 'Un permiso espera tu aprobación' : 'Permisos esperan tu aprobación',
            '/solicitudes?ver=bandeja',
          ),
        if (r.marcasPorRevisar > 0 && u.revisaMarcasFuera)
          fila(
            r.marcasPorRevisar,
            r.marcasPorRevisar == 1 ? 'Una marca de afuera por revisar' : 'Marcas de afuera por revisar',
            '/perfil/equipo',
            push: true,
          ),
      ],
    );
  }
}

/// Si este celular no puede marcar: por qué, y pedir el cambio.
class _AvisoCelular extends ConsumerWidget {
  const _AvisoCelular();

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
    final c = ref.watch(celularProvider).value;
    if (c == null || c.puedeMarcar) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: const Color(0xFFF3F6FB), borderRadius: BorderRadius.circular(14)),
        child: Row(
          children: [
            const Icon(Icons.phone_android_rounded, color: Gx.texto2),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                c.mensaje,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Gx.texto2),
              ),
            ),
            if (c.puedePedirCambio) TextButton(onPressed: () => _pedir(context, ref), child: const Text('Pedir')),
          ],
        ),
      ),
    );
  }
}
