import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'anuncios_page.dart';

/// Las reacciones que acepta la API (anuncios.service.ts, EMOJIS).
const _reacciones = ['👍', '❤️', '🎉', '👏', '😂', '😄', '🙌', '☕'];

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
  return a;
});

final _comentariosProvider = FutureProvider.autoDispose.family<List<Comentario>, int>((ref, id) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/anuncios/$id/comentarios');
  return lista(r).map(Comentario.desde).toList();
});

class AnuncioPage extends ConsumerStatefulWidget {
  const AnuncioPage({super.key, required this.id});
  final int id;
  @override
  ConsumerState<AnuncioPage> createState() => _AnuncioPageState();
}

class _AnuncioPageState extends ConsumerState<AnuncioPage> {
  final _comentario = TextEditingController();

  Future<void> _reaccionar(String emoji) async {
    try {
      await ref.read(apiProvider).post('/anuncios/${widget.id}/reaccion', {'emoji': emoji});
      ref.invalidate(_anuncioProvider(widget.id));
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    }
  }

  Future<void> _comentar() async {
    final t = _comentario.text.trim();
    if (t.isEmpty) return;
    try {
      await ref.read(apiProvider).post('/anuncios/${widget.id}/comentarios', {'cuerpo': t});
      _comentario.clear();
      ref.invalidate(_comentariosProvider(widget.id));
      ref.invalidate(anunciosProvider);
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(_anuncioProvider(widget.id));
    final comentarios = ref.watch(_comentariosProvider(widget.id)).value ?? const <Comentario>[];
    return Scaffold(
      appBar: AppBar(title: const Text('Anuncio')),
      body: a.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_anuncioProvider(widget.id))),
        data: (a) {
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                children: [
                  Avatar(nombre: a.autor, foto: a.autorFoto, tam: 36),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(a.autor, style: const TextStyle(fontWeight: FontWeight.w700)),
                        Text(
                          '${hace(a.creado)} · ${a.area ?? 'Toda la empresa'}',
                          style: const TextStyle(color: Gx.apagado, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Text(
                a.titulo,
                style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Gx.navy),
              ),
              const SizedBox(height: 10),
              for (final f in a.fotos)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: FotoApi('/anuncios/fotos/$f?tam=vista', ajuste: BoxFit.fitWidth),
                ),
              SelectableText(a.cuerpo, style: const TextStyle(fontSize: 15, height: 1.45)),
              if (a.eventoFecha != null) ...[
                const SizedBox(height: 12),
                Aviso(
                  'Evento: ${larga(a.eventoFecha!.substring(0, 10))}${a.eventoLugar != null ? ' en ${a.eventoLugar}' : ''}',
                  icono: Icons.event_rounded,
                ),
              ],
              const SizedBox(height: 16),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final e in _reacciones)
                    ChoiceChip(
                      label: Text(
                        '$e ${a.reacciones.where((r) => r.emoji == e).map((r) => r.total).firstOrNull ?? ''}'.trim(),
                      ),
                      selected: a.miReaccion == e,
                      onSelected: (_) => _reaccionar(e),
                    ),
                ],
              ),
              Seccion('Comentarios (${comentarios.length})'),
              for (final c in comentarios)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Tarjeta(
                    relleno: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${c.de} · ${hace(c.creado)}', style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                        const SizedBox(height: 4),
                        Text(c.cuerpo),
                      ],
                    ),
                  ),
                ),
              TextField(
                controller: _comentario,
                minLines: 1,
                maxLines: 4,
                maxLength: 1000,
                decoration: InputDecoration(
                  labelText: 'Escribir un comentario',
                  suffixIcon: IconButton(icon: const Icon(Icons.send_rounded), onPressed: _comentar),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
