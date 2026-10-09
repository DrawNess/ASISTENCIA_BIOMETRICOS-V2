import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

final anunciosProvider = FutureProvider<List<Anuncio>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/anuncios', query: {'filtro': 'todos', 'limite': 40});
  return lista(r).map(Anuncio.desde).toList();
});

/// El tablón: los anuncios de la empresa y de mi área. Publicar queda en la web.
class AnunciosPage extends ConsumerWidget {
  const AnunciosPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = ref.watch(anunciosProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Anuncios')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(anunciosProvider),
        child: a.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(anunciosProvider)),
          data: (xs) => xs.isEmpty
              ? ListView(children: const [Vacio('No hay anuncios.')])
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: xs.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 12),
                  itemBuilder: (_, i) => _Tarjeta(a: xs[i]),
                ),
        ),
      ),
    );
  }
}

class _Tarjeta extends StatelessWidget {
  const _Tarjeta({required this.a});
  final Anuncio a;

  @override
  Widget build(BuildContext context) => Tarjeta(
    relleno: EdgeInsets.zero,
    alTocar: () => context.push('/mas/anuncios/${a.id}'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (a.fotos.isNotEmpty) FotoApi('/anuncios/fotos/${a.fotos.first}?tam=vista', alto: 180, radio: 0),
        Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Avatar(nombre: a.autor, foto: a.autorFoto, tam: 30),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${a.autor} · ${hace(a.creado)}',
                      style: const TextStyle(color: Gx.apagado, fontSize: 12),
                    ),
                  ),
                  if (a.fijado) const Icon(Icons.push_pin_rounded, size: 16, color: Gx.primario),
                  if (!a.loVi) const Padding(padding: EdgeInsets.only(left: 6), child: Pildora('Nuevo')),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                a.titulo,
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Gx.navy),
              ),
              const SizedBox(height: 4),
              Text(
                a.cuerpo,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(color: Gx.tinta),
              ),
              const SizedBox(height: 8),
              Text(
                [
                  if (a.area != null) a.area! else 'Toda la empresa',
                  if (a.comentarios > 0) '${a.comentarios} comentario(s)',
                ].join(' · '),
                style: const TextStyle(color: Gx.apagado, fontSize: 12),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}
