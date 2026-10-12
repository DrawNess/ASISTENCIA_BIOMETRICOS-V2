import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';

/// El muro y el tablon comparten los anuncios: una lista por filtro, y las
/// acciones (reaccionar, comentar, marcar vistos, anotarse a un evento) se
/// aplican a la copia local sin volver a pedir el feed.
class Feed extends Notifier<Map<String, List<Anuncio>>> {
  @override
  Map<String, List<Anuncio>> build() => const {};

  Future<List<Anuncio>> cargar(String filtro, {int? area, int limite = 50}) async {
    final api = ref.read(apiProvider);
    final r = await api.get<List<dynamic>>('/anuncios', query: {
      'filtro': filtro,
      'limite': '$limite',
      if (area != null) 'area': '$area',
    });
    final items = lista(r).map(Anuncio.desde).toList();
    state = {...state, _clave(filtro, area): items};
    return items;
  }

  String _clave(String filtro, int? area) => area == null ? filtro : '$filtro@$area';

  List<Anuncio>? de(String filtro, {int? area}) => state[_clave(filtro, area)];

  void _reemplazar(Anuncio a) {
    state = {
      for (final e in state.entries) e.key: [for (final x in e.value) x.id == a.id ? a : x],
    };
  }

  Anuncio? _buscar(int id) {
    for (final l in state.values) {
      for (final a in l) {
        if (a.id == id) return a;
      }
    }
    return null;
  }

  /// La misma reaccion la quita; otra la cambia.
  Future<void> reaccionar(Anuncio a, String emoji) async {
    final r = await ref.read(apiProvider).post<Json>('/anuncios/${a.id}/reaccion', {'emoji': emoji});
    final mia = texto(r['miReaccion']);
    _reemplazar(
      a.copiar(
        reacciones: lista(r['reacciones']).map((x) => (emoji: texto(x['emoji']) ?? '', total: entero(x['total']))).toList(),
        miReaccion: mia,
        quitarReaccion: mia == null,
        meGusta: entero(r['meGusta']),
      ),
    );
  }

  Future<Comentario> comentar(Anuncio a, String cuerpo) async {
    final r = await ref.read(apiProvider).post<Json>('/anuncios/${a.id}/comentarios', {'cuerpo': cuerpo});
    final c = Comentario.desde(r);
    final actual = _buscar(a.id) ?? a;
    _reemplazar(actual.copiar(comentarios: actual.comentarios + 1, primerComentario: actual.primerComentario ?? c));
    return c;
  }

  Future<List<Comentario>> comentarios(int id) async {
    final r = await ref.read(apiProvider).get<List<dynamic>>('/anuncios/$id/comentarios');
    return lista(r).map(Comentario.desde).toList();
  }

  Future<void> agendar(Anuncio a) async {
    await ref.read(apiProvider).post('/anuncios/${a.id}/agenda');
    _reemplazar((_buscar(a.id) ?? a).copiar(enMiAgenda: true));
  }

  /// Marca como vistos los que estuvieron en pantalla (sin repetir).
  final _vistos = <int>{};
  Future<void> vistos(Iterable<int> ids) async {
    final nuevos = ids.where(_vistos.add).toList();
    if (nuevos.isEmpty) return;
    try {
      await ref.read(apiProvider).post('/anuncios/vistos', {'ids': nuevos});
      state = {
        for (final e in state.entries) e.key: [for (final x in e.value) nuevos.contains(x.id) ? x.copiar(loVi: true) : x],
      };
    } catch (_) {}
  }
}

final feedProvider = NotifierProvider<Feed, Map<String, List<Anuncio>>>(Feed.new);

/// Un filtro del muro, cargado una vez y refrescable.
final anunciosDeProvider = FutureProvider.family<List<Anuncio>, String>((ref, filtro) async {
  final feed = ref.watch(feedProvider.notifier);
  final cache = ref.watch(feedProvider)[filtro];
  if (cache != null) return cache;
  return feed.cargar(filtro);
});

/// Las areas con anuncios (los circulos de historias del muro).
final areasAnunciosProvider = FutureProvider<List<({int id, String nombre, String? color, int total})>>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/anuncios/resumen');
  return lista(r['porArea']).map((a) => (id: entero(a['id']), nombre: texto(a['nombre']) ?? '', color: texto(a['color']), total: entero(a['total']))).toList();
});

/// Si puedo publicar (toda la empresa o alguna area).
final destinosProvider = FutureProvider<({bool empresa, List<({int id, String nombre})> areas})>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/anuncios/destinos');
  return (empresa: siNo(r['empresa']), areas: lista(r['areas']).map((a) => (id: entero(a['id']), nombre: texto(a['nombre']) ?? '')).toList());
});
