import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'feed.dart';
import 'post_card.dart';

final _anuncioProvider = FutureProvider.autoDispose.family<Anuncio, int>((ref, id) async {
  final api = ref.watch(apiProvider);
  final a = Anuncio.desde(await api.get<Json>('/anuncios/$id'));
  if (!a.loVi) {
    try {
      await api.post('/anuncios/vistos', {
        'ids': [id],
      });
    } catch (_) {}
  }
  return a.copiar(loVi: true);
});

/// Un anuncio solo (desde un aviso o una historia), con todo el texto.
class AnuncioPage extends ConsumerWidget {
  const AnuncioPage({super.key, required this.id});
  final int id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final enFeed = ref.watch(feedProvider).value?.where((x) => x.id == id).firstOrNull;
    final r = ref.watch(_anuncioProvider(id));
    ref.listen(_anuncioProvider(id), (_, s) {
      if (s.hasValue) ref.read(feedProvider.notifier).asegurar(s.value!);
    });
    return Scaffold(
      appBar: AppBar(title: const Text('Anuncio')),
      body: enFeed != null
          ? ListView(children: [PostCard(a: enFeed, completo: true)])
          : r.when(
              loading: () => const Cargando(),
              error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_anuncioProvider(id))),
              data: (a) => ListView(children: [PostCard(a: a, completo: true)]),
            ),
    );
  }
}
