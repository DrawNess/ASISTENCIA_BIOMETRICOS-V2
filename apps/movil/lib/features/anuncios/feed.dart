import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/modelos.dart';
import '../../core/sesion.dart';

const _porPagina = 10;

/// El muro de anuncios del Inicio: se carga de a 10, se actualiza en el lugar
/// al reaccionar o comentar, y marca como visto lo que aparece en pantalla.
class Feed extends AsyncNotifier<List<Anuncio>> {
  bool _hayMas = true;
  bool _cargando = false;
  final _vistos = <int>{};
  Timer? _timer;

  bool get hayMas => _hayMas;

  @override
  Future<List<Anuncio>> build() async {
    ref.watch(apiProvider);
    ref.onDispose(() => _timer?.cancel());
    _hayMas = true;
    return _pagina(0);
  }

  Future<List<Anuncio>> _pagina(int desde) async {
    final r = await ref
        .read(apiProvider)
        .get<List<dynamic>>('/anuncios', query: {'filtro': 'todos', 'limite': _porPagina, 'desde': desde});
    final xs = lista(r).map(Anuncio.desde).toList();
    if (xs.length < _porPagina) _hayMas = false;
    return xs;
  }

  Future<void> cargarMas() async {
    final actual = state.value;
    if (!_hayMas || _cargando || actual == null) return;
    _cargando = true;
    try {
      final mas = await _pagina(actual.length);
      final ids = actual.map((a) => a.id).toSet();
      state = AsyncData([...actual, ...mas.where((a) => !ids.contains(a.id))]);
    } catch (_) {
      // Sin conexión: se vuelve a intentar al llegar otra vez al final.
    } finally {
      _cargando = false;
    }
  }

  /// Un anuncio abierto desde un aviso que no estaba en el muro cargado: se suma arriba.
  void asegurar(Anuncio a) {
    final xs = state.value;
    if (xs == null || xs.any((x) => x.id == a.id)) return;
    state = AsyncData([a, ...xs]);
  }

  void reemplazar(Anuncio a) {
    final xs = state.value;
    if (xs == null) return;
    state = AsyncData([for (final x in xs) x.id == a.id ? a : x]);
  }

  /// Reaccionar: la misma reacción la quita, otra la cambia (la API decide).
  Future<Anuncio> reaccionar(Anuncio a, String emoji) async {
    final r = await ref.read(apiProvider).post<Json>('/anuncios/${a.id}/reaccion', {'emoji': emoji});
    final nuevo = a.copiar(
      reacciones: lista(r['reacciones'])
          .map((x) => (emoji: texto(x['emoji']) ?? '', total: entero(x['total'])))
          .toList(),
      miReaccion: texto(r['miReaccion']),
      quitarReaccion: r['miReaccion'] == null,
      meGusta: entero(r['meGusta']),
    );
    reemplazar(nuevo);
    return nuevo;
  }

  /// "Asistiré": crea el evento en mi agenda.
  Future<Anuncio> agendar(Anuncio a) async {
    await ref.read(apiProvider).post('/anuncios/${a.id}/agenda');
    final nuevo = a.copiar(enMiAgenda: true);
    reemplazar(nuevo);
    return nuevo;
  }

  /// Un anuncio apareció en pantalla: se avisa a la API en tandas.
  void visto(Anuncio a) {
    if (a.loVi || _vistos.contains(a.id)) return;
    _vistos.add(a.id);
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 1200), _mandarVistos);
  }

  Future<void> _mandarVistos() async {
    final ids = _vistos.toList();
    if (ids.isEmpty) return;
    try {
      await ref.read(apiProvider).post('/anuncios/vistos', {'ids': ids});
      final xs = state.value;
      if (xs != null) state = AsyncData([for (final x in xs) ids.contains(x.id) ? x.copiar(loVi: true) : x]);
    } catch (_) {
      _vistos.removeAll(ids);
    }
  }
}

final feedProvider = AsyncNotifierProvider<Feed, List<Anuncio>>(Feed.new);

/// Quién puede publicar y dónde (GET /anuncios/destinos).
final destinosProvider = FutureProvider<({bool empresa, List<({int id, String nombre})> areas})>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/anuncios/destinos');
  return (
    empresa: siNo(r['empresa']),
    areas: lista(r['areas']).map((a) => (id: entero(a['id']), nombre: texto(a['nombre']) ?? '')).toList(),
  );
});
