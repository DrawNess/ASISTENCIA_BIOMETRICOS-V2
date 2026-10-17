import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'data/api.dart';
import 'data/sesion.dart';

/// Medicion de uso de la app (ADR-072): que pantalla abre cada persona, que
/// hace (marcar, pedir, aprobar...) y que errores ve. Se acumula y se manda a
/// `POST /uso` por lotes: cada minuto, al llegar a 50 y al irse a segundo
/// plano (antes se guarda, por si el sistema cierra la app). Solo con sesion.
class Uso {
  Uso(this._ref) {
    _ciclo = AppLifecycleListener(onHide: _guardarYEnviar, onPause: _guardarYEnviar);
    _cada = Timer.periodic(const Duration(seconds: 60), (_) => enviar());
    _cargarGuardado();
    PackageInfo.fromPlatform().then((i) => _version = i.version, onError: (Object _) {});
    usoAlError = error;
  }

  static const _kCola = 'uso.cola';
  static const _lote = 200;
  static const _tope = 500;

  final Ref _ref;
  late final AppLifecycleListener _ciclo;
  Timer? _cada;
  String? _version;
  String? _ultimaPantalla;
  bool _enviando = false;
  final List<Map<String, dynamic>> _cola = [];

  void dispose() {
    _cada?.cancel();
    _ciclo.dispose();
    if (usoAlError == error) usoAlError = null;
  }

  /// Una pantalla abierta (la ruta sin ids: '/permisos/:id').
  void pantalla(String ruta) {
    final r = rutaGenerica(ruta);
    if (r.isEmpty || r == _ultimaPantalla) return;
    _ultimaPantalla = r;
    _agregar('pantalla', r);
  }

  /// Algo que la persona hizo: 'marcar', 'solicitud.enviar', 'anuncio.reaccion'...
  void accion(String nombre, {String? detalle}) => _agregar('accion', nombre, detalle);

  /// Un pedido que fallo por el servidor o la red (lo avisa `Api`).
  void error(String nombre, String detalle) => _agregar('error', nombre, detalle);

  void _agregar(String tipo, String nombre, [String? detalle]) {
    if (!_ref.read(sesionProvider).conectado) return;
    _cola.add({
      'tipo': tipo,
      'nombre': nombre,
      'detalle': ?detalle,
      'en': DateTime.now().toUtc().toIso8601String(),
    });
    if (_cola.length > _tope) _cola.removeRange(0, _cola.length - _tope);
    if (_cola.length >= 50) enviar();
  }

  Future<void> enviar() async {
    if (_enviando || _cola.isEmpty || !_ref.read(sesionProvider).conectado) return;
    _enviando = true;
    final lote = _cola.take(_lote).toList();
    try {
      await _ref.read(apiProvider).post('/uso', {'eventos': lote, if (_version != null) 'versionApp': _version});
      _cola.removeRange(0, lote.length);
    } catch (_) {
      // Queda en la cola y se vuelve a intentar en el proximo envio.
    } finally {
      _enviando = false;
    }
  }

  Future<void> _cargarGuardado() async {
    try {
      final p = await SharedPreferences.getInstance();
      final s = p.getString(_kCola);
      if (s == null) return;
      await p.remove(_kCola);
      final viejos = (jsonDecode(s) as List).whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
      _cola.insertAll(0, viejos);
    } catch (_) {}
  }

  Future<void> _guardarYEnviar() async {
    if (_cola.isEmpty) return;
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_kCola, jsonEncode(_cola));
      await enviar();
      if (_cola.isEmpty) await p.remove(_kCola);
    } catch (_) {}
  }
}

final usoProvider = Provider<Uso>((ref) {
  final u = Uso(ref);
  ref.onDispose(u.dispose);
  return u;
});
