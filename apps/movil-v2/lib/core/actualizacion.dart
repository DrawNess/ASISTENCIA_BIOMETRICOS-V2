import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../app/theme.dart';
import 'data/sesion.dart';
import 'uso.dart';
import 'widgets/widgets.dart';

/// La versión publicada de la app, según `descargas/app.json` del servidor
/// (docs/32), cuando es más nueva que la instalada (ADR-113).
class VersionNueva {
  const VersionNueva({
    required this.version,
    required this.build,
    required this.archivo,
    required this.instalada,
    this.tamanoMb,
    this.novedades = const [],
    this.obligatoria = false,
  });

  final String version;
  final int? build;

  /// El APK dentro de `descargas/` (el nombre lleva la versión).
  final String archivo;

  /// La versión que tiene este celular.
  final String instalada;
  final num? tamanoMb;
  final List<String> novedades;

  /// La instalada es más vieja que `minima` de app.json: hay que actualizar para seguir.
  final bool obligatoria;

  /// Lo que se recuerda para no volver a mostrar la hoja de la misma versión.
  String get clave => '$version+${build ?? ''}';
}

/// Compara "2.12.0" con "2.11.3": positivo si `a` es más nueva, 0 si es la misma.
int compararVersiones(String a, String b) {
  List<int> partes(String v) => v.split('+').first.split('.').map((p) => int.tryParse(p.trim()) ?? 0).toList();
  final x = partes(a);
  final y = partes(b);
  for (var i = 0; i < 3; i++) {
    final d = (i < x.length ? x[i] : 0) - (i < y.length ? y[i] : 0);
    if (d != 0) return d;
  }
  return 0;
}

/// Lee app.json y dice si hay una versión más nueva que `instalada` (+`buildInstalado`).
/// Más nueva = el número de versión es mayor, o es el mismo con un `build` mayor.
VersionNueva? versionNuevaDe(Map<String, dynamic> j, String instalada, int? buildInstalado) {
  final version = j['version'];
  final archivo = j['archivo'];
  if (version is! String || archivo is! String || version.isEmpty || archivo.isEmpty) return null;
  final build = j['build'] is num ? (j['build'] as num).toInt() : null;
  final c = compararVersiones(version, instalada);
  final masNueva = c > 0 || (c == 0 && build != null && buildInstalado != null && build > buildInstalado);
  if (!masNueva) return null;
  final minima = j['minima'];
  return VersionNueva(
    version: version,
    build: build,
    archivo: archivo,
    instalada: instalada,
    tamanoMb: j['tamanoMb'] is num ? j['tamanoMb'] as num : null,
    novedades: j['novedades'] is List ? (j['novedades'] as List).map((e) => '$e').where((e) => e.trim().isNotEmpty).toList() : const [],
    obligatoria: minima is String && minima.isNotEmpty && compararVersiones(instalada, minima) < 0,
  );
}

/// ¿Hay una versión nueva publicada? Solo en el APK de Android: en el iPhone la
/// app es la web instalable y se pone al día sola. Se mira al entrar y, al
/// volver a la app, si pasaron unas horas. Sin internet o sin app.json: null.
final versionNuevaProvider = FutureProvider<VersionNueva?>((ref) async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return null;
  final revisada = DateTime.now();
  final ciclo = AppLifecycleListener(
    onResume: () {
      if (DateTime.now().difference(revisada) > const Duration(hours: 4)) ref.invalidateSelf();
    },
  );
  ref.onDispose(ciclo.dispose);
  final servidor = ref.watch(sesionProvider.select((s) => s.servidor));
  try {
    final r = await Dio(
      BaseOptions(connectTimeout: const Duration(seconds: 10), receiveTimeout: const Duration(seconds: 15)),
    ).get<dynamic>('$servidor/descargas/app.json', queryParameters: {'t': DateTime.now().millisecondsSinceEpoch});
    final datos = r.data is String ? jsonDecode(r.data as String) : r.data;
    if (datos is! Map) return null;
    final info = await PackageInfo.fromPlatform();
    return versionNuevaDe(Map<String, dynamic>.from(datos), info.version, int.tryParse(info.buildNumber));
  } catch (_) {
    return null;
  }
});

const _kAvisada = 'version_nueva_avisada';
bool _hojaAbierta = false;

/// La primera vez que aparece una versión, la hoja sale sola; después queda la
/// tarjeta del Inicio y la fila de Configuración. Si es obligatoria, sale siempre.
Future<void> avisarVersionNueva(BuildContext context, WidgetRef ref, VersionNueva v) async {
  if (_hojaAbierta) return;
  final prefs = await SharedPreferences.getInstance();
  if (!v.obligatoria && prefs.getString(_kAvisada) == v.clave) return;
  await prefs.setString(_kAvisada, v.clave);
  if (context.mounted) await mostrarVersionNueva(context, v);
}

/// La hoja "Versión nueva": qué trae y el botón Actualizar.
Future<void> mostrarVersionNueva(BuildContext context, VersionNueva v) async {
  if (_hojaAbierta) return;
  _hojaAbierta = true;
  try {
    await mostrarHoja<void>(
      context,
      titulo: 'Versión nueva',
      cerrable: !v.obligatoria,
      constructor: (_) => _HojaVersion(v: v),
    );
  } finally {
    _hojaAbierta = false;
  }
}

/// Android: la carpeta donde se baja el APK y el instalador del sistema (MainActivity.kt).
const _canal = MethodChannel('bo.com.gemmatex/actualizacion');

class _HojaVersion extends ConsumerStatefulWidget {
  const _HojaVersion({required this.v});
  final VersionNueva v;
  @override
  ConsumerState<_HojaVersion> createState() => _HojaVersionState();
}

class _HojaVersionState extends ConsumerState<_HojaVersion> {
  /// null = quieta; 0..1 = bajando.
  double? _progreso;
  String? _error;

  /// Baja el APK (una sola vez: si ya está entero, lo reusa) y abre el
  /// instalador de Android, que pregunta "¿Quieres actualizar esta app?". La
  /// primera vez Android pide permitir que esta app instale: se activa y se vuelve.
  Future<void> _actualizar() async {
    final v = widget.v;
    setState(() {
      _progreso = 0;
      _error = null;
    });
    try {
      final carpeta = await _canal.invokeMethod<String>('carpeta');
      if (carpeta == null) throw StateError('sin carpeta');
      final nombre = 'gemmatex-asistencia-${v.clave.replaceAll('+', '-')}.apk';
      final destino = File('$carpeta/$nombre');
      // Lo que quedó de versiones anteriores ya no sirve.
      await for (final f in Directory(carpeta).list()) {
        if (f is File && !f.path.endsWith('/$nombre')) await f.delete();
      }
      if (!await destino.exists()) {
        final parcial = File('${destino.path}.parte');
        var total = 0;
        final servidor = ref.read(sesionProvider).servidor;
        await Dio().download(
          '$servidor/descargas/${Uri.encodeComponent(v.archivo)}',
          parcial.path,
          onReceiveProgress: (recibido, t) {
            total = t;
            if (t > 0 && mounted) setState(() => _progreso = recibido / t);
          },
        );
        // Si se cortó a medias no se instala: Android diría que el archivo está dañado.
        if (total > 0 && await parcial.length() != total) {
          await parcial.delete();
          throw StateError('incompleto');
        }
        await parcial.rename(destino.path);
      }
      ref.read(usoProvider).accion('app.actualizar', detalle: v.clave);
      await _canal.invokeMethod<bool>('instalar', {'ruta': destino.path});
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is PlatformException
              ? 'No se pudo abrir el instalador. Descárgala desde la web: menú de tu cuenta → App del celular.'
              : 'No se pudo bajar la versión nueva. Revisa tu internet e intenta de nuevo.',
        );
      }
    } finally {
      if (mounted) setState(() => _progreso = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final v = widget.v;
    final bajando = _progreso != null;
    final peso = v.tamanoMb != null ? ' (${v.tamanoMb} MB)' : '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text.rich(
          TextSpan(
            children: [
              const TextSpan(text: 'Ya está la versión '),
              TextSpan(text: v.version, style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
              TextSpan(text: '. Tú tienes la ${v.instalada}.'),
            ],
          ),
          style: const TextStyle(fontSize: 14.5, height: 1.45, fontWeight: FontWeight.w600, color: AppColors.ink2),
        ),
        if (v.novedades.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('Qué trae', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.mute)),
          const SizedBox(height: 6),
          for (final n in v.novedades)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Padding(
                    padding: EdgeInsets.only(top: 7, right: 10),
                    child: SizedBox(width: 6, height: 6, child: DecoratedBox(decoration: BoxDecoration(color: AppColors.blue, shape: BoxShape.circle))),
                  ),
                  Expanded(child: Text(n, style: const TextStyle(fontSize: 13.5, height: 1.45, color: AppColors.ink))),
                ],
              ),
            ),
        ],
        const SizedBox(height: 12),
        if (v.obligatoria) ...[
          const CajaError('Esta versión hace falta para seguir usando la app.'),
          const SizedBox(height: 10),
        ],
        CajaInfo(
          'La app la baja$peso, mejor con wifi, y Android te pregunta si quieres actualizar: toca Instalar. '
          'La primera vez te pide permitir que Gemmatex Asistencia instale apps: actívalo y vuelve.',
        ),
        if (_error != null) ...[const SizedBox(height: 10), CajaError(_error!)],
        if (bajando) ...[
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(value: _progreso! > 0 ? _progreso : null, minHeight: 6, color: AppColors.blue, backgroundColor: AppColors.sky),
          ),
          const SizedBox(height: 6),
          Text(
            _progreso! > 0 ? 'Bajando… ${(_progreso! * 100).round()} %' : 'Bajando…',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.mute),
          ),
        ],
        const SizedBox(height: 16),
        Boton('Actualizar', primario: true, ancho: double.infinity, cargando: bajando, alTocar: _actualizar),
        if (!v.obligatoria) ...[
          const SizedBox(height: 8),
          Boton('Ahora no', ancho: double.infinity, alTocar: bajando ? null : () => Navigator.of(context).pop()),
        ],
      ],
    );
  }
}

/// La tarjeta del Inicio mientras haya una versión nueva sin instalar.
class TarjetaVersionNueva extends ConsumerWidget {
  const TarjetaVersionNueva({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final v = ref.watch(versionNuevaProvider).value;
    if (v == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
      child: Material(
        color: AppColors.sky,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: () => mostrarVersionNueva(context, v),
          borderRadius: BorderRadius.circular(16),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(12)),
                  child: const Icon(Icons.system_update_rounded, size: 20, color: AppColors.blue),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Versión nueva: ${v.version}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                      Text(
                        v.obligatoria ? 'Hace falta para seguir usando la app' : 'Toca para ver qué trae',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
                      ),
                    ],
                  ),
                ),
                const Text('Actualizar', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.blue)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
