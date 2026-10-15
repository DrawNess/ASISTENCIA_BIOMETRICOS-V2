import 'package:dio/dio.dart';

/// Servidor por defecto: el de producción. En pruebas se cambia en la
/// pantalla de inicio de sesión o con `--dart-define=SERVIDOR=...`.
const servidorPorDefecto = String.fromEnvironment('SERVIDOR', defaultValue: 'https://asistencia.gemmatex.store');

/// Error legible a partir de una respuesta de la API (NestJS: `{ statusCode, message }`).
String describirError(Object error, [String alternativa = 'Ocurrió un error inesperado.']) {
  if (error is DioException) {
    final datos = error.response?.data;
    if (datos is Map && datos['message'] != null) {
      final m = datos['message'];
      if (m is String) return m;
      if (m is List && m.isNotEmpty) return m.join(' ');
    }
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.sendTimeout:
        return 'El servidor tardó demasiado en responder.';
      case DioExceptionType.connectionError:
        return 'Sin conexión con el servidor. Revisa tu internet.';
      default:
        break;
    }
    final codigo = error.response?.statusCode;
    if (codigo == 401) return 'Tu sesión venció. Vuelve a entrar.';
    if (codigo == 403) return 'No tienes permiso para esto.';
    if (codigo == 404) return 'No se encontró.';
  }
  if (error is StateError) return error.message;
  return alternativa;
}

bool esSinConexion(Object error) =>
    error is DioException &&
    (error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.receiveTimeout ||
        error.type == DioExceptionType.sendTimeout);

int? codigoDe(Object error) => error is DioException ? error.response?.statusCode : null;

/// Cliente de la API de asistencia: `/api/v1`, con el token de la app en
/// `Authorization: Bearer` (docs/30_API_APP_MOVIL.md). Si el servidor dice
/// 401, avisa para volver al inicio de sesión.
class Api {
  Api({required this.servidor, required this.token, required this.alPerderSesion}) {
    dio = Dio(
      BaseOptions(
        baseUrl: '$servidor/api/v1',
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 45),
        headers: {'X-Cliente': 'app-movil'},
      ),
    );
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          final t = token();
          if (t != null) o.headers['Authorization'] = 'Bearer $t';
          h.next(o);
        },
        onError: (e, h) {
          if (e.response?.statusCode == 401 && !e.requestOptions.path.contains('/auth/')) alPerderSesion();
          h.next(e);
        },
      ),
    );
  }

  final String servidor;
  final String? Function() token;
  final void Function() alPerderSesion;
  late final Dio dio;

  /// Los encabezados para cargar imágenes protegidas (fotos).
  Map<String, String> get encabezados {
    final t = token();
    return t == null ? const {} : {'Authorization': 'Bearer $t'};
  }

  /// Una ruta de la API (`/anuncios/fotos/3`) o una ya con prefijo (`/api/v1/...`) como URL completa.
  String url(String ruta) => ruta.startsWith('/api/') ? '$servidor$ruta' : '$servidor/api/v1$ruta';

  Future<T> get<T>(String ruta, {Map<String, dynamic>? query}) async {
    final r = await dio.get<T>(ruta, queryParameters: query);
    return r.data as T;
  }

  Future<T> post<T>(String ruta, [Object? cuerpo]) async {
    final r = await dio.post<T>(ruta, data: cuerpo ?? const <String, dynamic>{});
    return r.data as T;
  }

  Future<T> put<T>(String ruta, [Object? cuerpo]) async {
    final r = await dio.put<T>(ruta, data: cuerpo ?? const <String, dynamic>{});
    return r.data as T;
  }

  Future<T> delete<T>(String ruta) async {
    final r = await dio.delete<T>(ruta);
    return r.data as T;
  }
}
