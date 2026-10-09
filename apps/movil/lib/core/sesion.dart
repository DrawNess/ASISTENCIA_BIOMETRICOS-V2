import 'dart:convert';
import 'dart:math';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import 'api.dart';
import 'modelos.dart';

const _almacen = FlutterSecureStorage();
const _kToken = 'sesion.token';
const _kInstalacion = 'celular.instalacion';
const _kSecreto = 'celular.secreto';
const _kServidor = 'servidor';

/// Lo que la app sabe de la sesión.
class EstadoSesion {
  const EstadoSesion({
    this.iniciando = true,
    this.usuario,
    this.token,
    this.servidor = servidorPorDefecto,
    this.estadoCelular,
  });

  final bool iniciando;
  final Usuario? usuario;
  final String? token;
  final String servidor;

  /// activo / inactivo / pendiente... (el celular desde el que se entró).
  final String? estadoCelular;

  bool get conectado => usuario != null && token != null;

  EstadoSesion copiar({
    bool? iniciando,
    Usuario? usuario,
    String? token,
    String? servidor,
    String? estadoCelular,
    bool limpiar = false,
  }) => EstadoSesion(
    iniciando: iniciando ?? this.iniciando,
    usuario: limpiar ? null : (usuario ?? this.usuario),
    token: limpiar ? null : (token ?? this.token),
    servidor: servidor ?? this.servidor,
    estadoCelular: limpiar ? null : (estadoCelular ?? this.estadoCelular),
  );
}

/// El celular para la API (ADR-066): un identificador y un secreto que se
/// crean una vez y se guardan en el almacenamiento seguro. No es el IMEI (las
/// apps no lo pueden leer). Cerrar sesión no los borra: así el celular sigue
/// siendo el mismo; reinstalar la app sí los pierde.
Future<Map<String, String>> celularDeEstaInstalacion() async {
  var instalacion = await _almacen.read(key: _kInstalacion);
  var secreto = await _almacen.read(key: _kSecreto);
  if (instalacion == null || secreto == null) {
    final r = Random.secure();
    instalacion = const Uuid().v4();
    secreto = base64Url.encode(List<int>.generate(32, (_) => r.nextInt(256))).replaceAll('=', '');
    await _almacen.write(key: _kInstalacion, value: instalacion);
    await _almacen.write(key: _kSecreto, value: secreto);
  }
  final info = await PackageInfo.fromPlatform();
  return {
    'instalacion': instalacion,
    'secreto': secreto,
    'nombre': await _nombreDelCelular(),
    'plataforma': kIsWeb ? 'web' : (defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android'),
    'versionApp': info.version,
  };
}

Future<String> _nombreDelCelular() async {
  try {
    final d = DeviceInfoPlugin();
    if (kIsWeb) return 'Navegador';
    if (defaultTargetPlatform == TargetPlatform.android) {
      final a = await d.androidInfo;
      return '${a.manufacturer} ${a.model}';
    }
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      final i = await d.iosInfo;
      return i.utsname.machine;
    }
  } catch (_) {}
  return 'Celular';
}

class Sesion extends Notifier<EstadoSesion> {
  @override
  EstadoSesion build() {
    Future.microtask(_restaurar);
    return const EstadoSesion();
  }

  /// La API con el servidor y el token de ahora.
  Api get api => Api(servidor: state.servidor, token: () => state.token, alPerderSesion: _sesionPerdida);

  Future<void> _restaurar() async {
    final prefs = await SharedPreferences.getInstance();
    final servidor = prefs.getString(_kServidor) ?? servidorPorDefecto;
    final token = await _almacen.read(key: _kToken);
    state = state.copiar(servidor: servidor, token: token);
    if (token == null) {
      state = state.copiar(iniciando: false);
      return;
    }
    try {
      final me = await api.get<Json>('/auth/me');
      state = state.copiar(iniciando: false, usuario: Usuario.desde(me));
    } catch (e) {
      // Sin conexión se queda con el token y vuelve a probar al entrar; si venció, a iniciar sesión.
      if (esSinConexion(e)) {
        state = state.copiar(iniciando: false);
      } else {
        await _almacen.delete(key: _kToken);
        state = state.copiar(iniciando: false, limpiar: true);
      }
    }
  }

  Future<void> cambiarServidor(String servidor) async {
    final limpio = servidor.trim().replaceAll(RegExp(r'/+$'), '');
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kServidor, limpio);
    state = state.copiar(servidor: limpio);
  }

  Future<void> entrar(String email, String clave) async {
    final celular = await celularDeEstaInstalacion();
    final r = await api.post<Json>('/auth/movil/login', {
      'email': email.trim().toLowerCase(),
      'password': clave,
      'celular': celular,
    });
    final token = texto(r['token'])!;
    await _almacen.write(key: _kToken, value: token);
    state = state.copiar(
      iniciando: false,
      token: token,
      usuario: Usuario.desde(Map<String, dynamic>.from(r['usuario'] as Map)),
      estadoCelular: texto((r['celular'] as Map?)?['estado']),
    );
  }

  /// Vuelve a leer el usuario (permisos que cambió el admin).
  Future<void> refrescar() async {
    if (state.token == null) return;
    try {
      final me = await api.get<Json>('/auth/me');
      state = state.copiar(usuario: Usuario.desde(me));
    } catch (_) {}
  }

  Future<void> salir() async {
    try {
      await api.post('/auth/logout');
    } catch (_) {}
    await _almacen.delete(key: _kToken);
    state = state.copiar(limpiar: true, iniciando: false);
  }

  void _sesionPerdida() {
    _almacen.delete(key: _kToken);
    state = state.copiar(limpiar: true, iniciando: false);
  }
}

final sesionProvider = NotifierProvider<Sesion, EstadoSesion>(Sesion.new);

/// La API de la sesión actual.
final apiProvider = Provider<Api>((ref) {
  ref.watch(sesionProvider.select((s) => (s.servidor, s.token)));
  return ref.read(sesionProvider.notifier).api;
});

/// El usuario conectado (o null).
final usuarioProvider = Provider<Usuario?>((ref) => ref.watch(sesionProvider.select((s) => s.usuario)));
