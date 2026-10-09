import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'feed.dart';

final _comentariosProvider = FutureProvider.autoDispose.family<List<Comentario>, int>((ref, id) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/anuncios/$id/comentarios');
  return lista(r).map(Comentario.desde).toList();
});

/// Los comentarios en una hoja que sube desde abajo, como en Instagram.
void abrirComentarios(BuildContext context, Anuncio a) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (_) => _Comentarios(a: a),
  );
}

class _Comentarios extends ConsumerStatefulWidget {
  const _Comentarios({required this.a});
  final Anuncio a;
  @override
  ConsumerState<_Comentarios> createState() => _ComentariosState();
}

class _ComentariosState extends ConsumerState<_Comentarios> {
  final _texto = TextEditingController();
  bool _enviando = false;

  Future<void> _enviar() async {
    final t = _texto.text.trim();
    if (t.isEmpty) return;
    setState(() => _enviando = true);
    try {
      await ref.read(apiProvider).post('/anuncios/${widget.a.id}/comentarios', {'cuerpo': t});
      _texto.clear();
      ref.invalidate(_comentariosProvider(widget.a.id));
      final lista = await ref.read(_comentariosProvider(widget.a.id).future);
      ref.read(feedProvider.notifier).reemplazar(widget.a.copiar(comentarios: lista.length));
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = ref.watch(_comentariosProvider(widget.a.id));
    final u = ref.watch(usuarioProvider);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.7,
        child: Column(
          children: [
            const Text('Comentarios', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
            const SizedBox(height: 8),
            const Divider(),
            Expanded(
              child: c.when(
                loading: () => const Cargando(),
                error: (e, _) =>
                    ErrorConReintento(e, alReintentar: () => ref.invalidate(_comentariosProvider(widget.a.id))),
                data: (xs) => xs.isEmpty
                    ? const Vacio('Todavía no hay comentarios. Sé el primero.', icono: Icons.mode_comment_outlined)
                    : ListView.builder(
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                        itemCount: xs.length,
                        itemBuilder: (_, i) {
                          final x = xs[i];
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Avatar(nombre: x.de, foto: x.foto, tam: 34),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text.rich(
                                        TextSpan(
                                          style: const TextStyle(fontSize: 14, height: 1.4, color: Gx.tinta),
                                          children: [
                                            TextSpan(
                                              text: '${x.de} ',
                                              style: const TextStyle(fontWeight: FontWeight.w800),
                                            ),
                                            TextSpan(text: x.cuerpo),
                                          ],
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        haceLargo(x.creado),
                                        style: const TextStyle(fontSize: 12, color: Gx.apagado),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ),
            const Divider(),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
                child: Row(
                  children: [
                    Avatar(nombre: u?.nombre ?? '', tam: 34),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _texto,
                        minLines: 1,
                        maxLines: 4,
                        maxLength: 1000,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: const InputDecoration(
                          hintText: 'Agrega un comentario…',
                          counterText: '',
                          isDense: true,
                        ),
                        onSubmitted: (_) => _enviar(),
                      ),
                    ),
                    TextButton(onPressed: _enviando ? null : _enviar, child: const Text('Publicar')),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
