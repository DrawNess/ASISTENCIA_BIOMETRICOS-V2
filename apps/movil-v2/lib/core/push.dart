import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../app/router.dart';
import 'data/repos.dart';
import 'data/sesion.dart';
import 'notificaciones_locales.dart';

/// Con la app cerrada, Android muestra el aviso solo (viene con titulo y
/// cuerpo); este manejador existe porque Firebase lo exige. No hace nada.
@pragma('vm:entry-point')
Future<void> _pushEnSegundoPlano(RemoteMessage m) async {}

/// Arranca Firebase antes de la app (ADR-077). Sin `google-services.json`
/// (vista previa web, o una compilacion sin Firebase) la app sigue sin push.
Future<void> iniciarFirebase() async {
  if (kIsWeb) return;
  try {
    await Firebase.initializeApp();
    FirebaseMessaging.onBackgroundMessage(_pushEnSegundoPlano);
  } catch (e) {
    debugPrint('Firebase no arranco: $e');
  }
}

final pushProvider = Provider<Push>((ref) => Push(ref));

/// Push al celular (ADR-077): el token de Firebase de este celular va a la
/// API al entrar (y cada vez que cambia); con la app abierta, el aviso se
/// muestra como notificacion local y se refresca la campanita; al tocarlo,
/// abierta o cerrada, se abre la ruta que trae.
class Push {
  Push(this.ref);
  final Ref ref;
  bool _escuchando = false;
  /// La sesion (token de la API) con la que ya se registro el token: una por ingreso.
  String? _sesionRegistrada;

  /// Idempotente: se llama cada vez que se arma la pantalla principal.
  Future<void> iniciar() async {
    if (kIsWeb || Firebase.apps.isEmpty) return;
    final sesion = ref.read(sesionProvider).token;
    if (sesion == null || (sesion == _sesionRegistrada && _escuchando)) return;
    try {
      final fm = FirebaseMessaging.instance;
      if (!_escuchando) {
        _escuchando = true;
        alTocarAviso = _abrir;
        // Se usa el token clasico: la API de Firebase (HTTP v1) manda a `token`. El
        // registro por FID (firebase_messaging 17) queda para cuando Google lo documente.
        // ignore: deprecated_member_use
        fm.onTokenRefresh.listen(_registrar);
        FirebaseMessaging.onMessage.listen(_enPrimerPlano);
        FirebaseMessaging.onMessageOpenedApp.listen((m) => _abrir(m.data['ruta'] as String?));
        final inicial = await fm.getInitialMessage();
        if (inicial != null) _abrir(inicial.data['ruta'] as String?);
      }
      final permiso = await fm.requestPermission();
      if (permiso.authorizationStatus == AuthorizationStatus.denied) return;
      // ignore: deprecated_member_use
      final token = await fm.getToken();
      if (token == null) return;
      // Si la API no lo tomo (sin internet, servidor viejo), se vuelve a intentar en la proxima pantalla.
      if (await _registrar(token)) _sesionRegistrada = sesion;
    } catch (e) {
      debugPrint('push: $e');
    }
  }

  Future<bool> _registrar(String token) async {
    try {
      await ref.read(apiProvider).put<Object?>('/celulares/mio/push', {'token': token});
      return true;
    } catch (e) {
      debugPrint('push: no se pudo registrar el token: $e');
      return false;
    }
  }

  /// Llego con la app abierta: se ve como notificacion y la campanita se actualiza.
  void _enPrimerPlano(RemoteMessage m) {
    ref.invalidate(resumenAvisosProvider);
    ref.invalidate(notificacionesProvider);
    // Un jefe con la app abierta ve la solicitud nueva en "Por aprobar" sin salir y volver.
    ref.invalidate(bandejaProvider);
    final n = m.notification;
    if (n != null) mostrarAviso(n.title ?? 'Aviso', n.body ?? '', ruta: m.data['ruta'] as String?);
  }

  void _abrir(String? ruta) {
    if (ruta == null || ruta.isEmpty) return;
    ref.read(routerProvider).go(ruta);
  }
}
