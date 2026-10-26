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
const _kUsuario = 'sesion.usuario';
const _kInstalacion = 'celular.instalacion';
const _kSecreto = 'celular.secreto';
const _kServidor = 'servidor';
const _kEmail = 'sesion.email';

/// Lo que la app sabe de la sesión.
class EstadoSesion {
  EstadoSesion({this.iniciando = true, this.usuario, this.token, String? servidor, this.estadoCelular}) : servidor = servidor ?? servidorPorDefecto;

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

/// El celular para la API (docs/30, 0.2): un identificador y un secreto que
/// se crean una vez y se guardan en el almacenamiento seguro. No es el IMEI.
/// Cerrar sesión no los borra; reinstalar la app sí.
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
    'nombre': await nombreDelCelular(),
    // En la web instalable (ADR-095) defaultTargetPlatform dice el sistema del celular: iPhone o Android.
    'plataforma': defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : (defaultTargetPlatform == TargetPlatform.android ? 'android' : (kIsWeb ? 'web' : 'android')),
    'versionApp': info.version,
  };
}

Future<String> nombreDelCelular() async {
  try {
    final d = DeviceInfoPlugin();
    if (kIsWeb) {
      if (defaultTargetPlatform == TargetPlatform.iOS) return 'iPhone (Safari)';
      if (defaultTargetPlatform == TargetPlatform.android) return 'Android (navegador)';
      return 'Navegador';
    }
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

/// El último correo con el que se entró (para no volver a escribirlo).
Future<String?> ultimoEmail() async => (await SharedPreferences.getInstance()).getString(_kEmail);

/// La sesión queda guardada en el celular (7.0a): el token y lo que la API
/// dijo del usuario. Al abrir la app se entra con eso, sin esperar al
/// servidor, y se vuelve a pedir `/auth/me` por detrás. Solo un 401 del
/// servidor (la sesión venció o la cerraron) obliga a escribir la contraseña:
/// un corte de internet, un reinicio del servidor o un error cualquiera no.
class Sesion extends Notifier<EstadoSesion> {
  @override
  EstadoSesion build() {
    Future.microtask(_restaurar);
    return EstadoSesion();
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
    // Lo guardado del usuario: entra al instante, aunque no haya internet.
    final guardado = await _almacen.read(key: _kUsuario);
    if (guardado != null) {
      try {
        state = state.copiar(iniciando: false, usuario: Usuario.desde(Map<String, dynamic>.from(jsonDecode(guardado) as Map)));
      } catch (_) {}
    }
    await _releerUsuario(obligatorio: state.usuario == null);
  }

  /// Vuelve a pedir `/auth/me`. Si la sesión ya no vale (401), se cierra; con
  /// cualquier otro error se sigue con lo guardado (salvo que no haya nada).
  Future<void> _releerUsuario({required bool obligatorio}) async {
    try {
      final me = await api.get<Json>('/auth/me');
      await _almacen.write(key: _kUsuario, value: jsonEncode(me));
      state = state.copiar(iniciando: false, usuario: Usuario.desde(me));
    } catch (e) {
      if (codigoDe(e) == 401 || (obligatorio && !esSinConexion(e) && codigoDe(e) != null && codigoDe(e)! < 500)) {
        await _borrar();
        state = state.copiar(iniciando: false, limpiar: true);
      } else {
        state = state.copiar(iniciando: false);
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
    final usuario = Map<String, dynamic>.from(r['usuario'] as Map);
    await _almacen.write(key: _kToken, value: token);
    await _almacen.write(key: _kUsuario, value: jsonEncode(usuario));
    (await SharedPreferences.getInstance()).setString(_kEmail, email.trim().toLowerCase());
    state = state.copiar(
      iniciando: false,
      token: token,
      usuario: Usuario.desde(usuario),
      estadoCelular: texto((r['celular'] as Map?)?['estado']),
    );
  }

  /// Aceptó los términos vigentes (ADR-084): la sesión guardada deja de pedirlos.
  Future<void> terminosAceptados() async {
    final guardado = await _almacen.read(key: _kUsuario);
    if (guardado != null) {
      try {
        final j = Map<String, dynamic>.from(jsonDecode(guardado) as Map);
        j['terminosPendientes'] = false;
        await _almacen.write(key: _kUsuario, value: jsonEncode(j));
      } catch (_) {}
    }
    final u = state.usuario;
    if (u != null) state = state.copiar(usuario: u.copiar(terminosPendientes: false));
  }

  /// Ya eligió su clave (ADR-093): la sesión guardada deja de pedirla.
  Future<void> claveCambiada() async {
    final guardado = await _almacen.read(key: _kUsuario);
    if (guardado != null) {
      try {
        final j = Map<String, dynamic>.from(jsonDecode(guardado) as Map);
        j['debeCambiarClave'] = false;
        await _almacen.write(key: _kUsuario, value: jsonEncode(j));
      } catch (_) {}
    }
    final u = state.usuario;
    if (u != null) state = state.copiar(usuario: u.copiar(debeCambiarClave: false));
  }

  /// Vuelve a leer el usuario (permisos que cambió el admin).
  Future<void> refrescar() async {
    if (state.token == null) return;
    await _releerUsuario(obligatorio: false);
  }

  Future<void> salir() async {
    try {
      await api.post('/auth/logout');
    } catch (_) {}
    await _borrar();
    state = state.copiar(limpiar: true, iniciando: false);
  }

  Future<void> _borrar() async {
    await _almacen.delete(key: _kToken);
    await _almacen.delete(key: _kUsuario);
  }

  void _sesionPerdida() {
    _borrar();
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
