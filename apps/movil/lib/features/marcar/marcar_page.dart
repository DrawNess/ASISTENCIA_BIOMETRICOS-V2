import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Marcar fuera de la oficina (ADR-066): la ubicación de este momento y una
/// selfie con la cámara. La hora la pone el servidor. Sin señal no se marca.
class MarcarPage extends ConsumerStatefulWidget {
  const MarcarPage({super.key});
  @override
  ConsumerState<MarcarPage> createState() => _MarcarPageState();
}

class _MarcarPageState extends ConsumerState<MarcarPage> {
  Position? _posicion;
  String? _errorUbicacion;
  bool _ubicando = false;
  Uint8List? _foto;
  bool _enviando = false;
  Json? _hecho;
  String? _error;

  @override
  void initState() {
    super.initState();
    _ubicar();
  }

  Future<void> _ubicar() async {
    setState(() {
      _ubicando = true;
      _errorUbicacion = null;
    });
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        throw StateError('La ubicación del celular está apagada. Préndela y vuelve a intentar.');
      }
      var permiso = await Geolocator.checkPermission();
      if (permiso == LocationPermission.denied) permiso = await Geolocator.requestPermission();
      if (permiso == LocationPermission.denied) throw StateError('Sin permiso de ubicación no se puede marcar.');
      if (permiso == LocationPermission.deniedForever) {
        throw StateError('La app no tiene permiso de ubicación. Dalo en los ajustes del celular.');
      }
      final p = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.best, timeLimit: Duration(seconds: 30)),
      );
      if (mounted) setState(() => _posicion = p);
    } catch (e) {
      if (mounted) {
        setState(
          () => _errorUbicacion = e is StateError
              ? e.message
              : 'No se pudo saber dónde estás. Sal a un lugar abierto y vuelve a intentar.',
        );
      }
    } finally {
      if (mounted) setState(() => _ubicando = false);
    }
  }

  Future<void> _tomarFoto() async {
    try {
      final x = await ImagePicker().pickImage(
        source: ImageSource.camera,
        preferredCameraDevice: CameraDevice.front,
        maxWidth: 720,
        maxHeight: 960,
        imageQuality: 70,
      );
      if (x == null) return;
      final bytes = await x.readAsBytes();
      if (mounted) setState(() => _foto = bytes);
    } catch (e) {
      if (mounted) avisar(context, 'No se pudo abrir la cámara. Revisa el permiso de cámara de la app.', error: true);
    }
  }

  String _mime(Uint8List b) {
    if (b.length > 4 && b[0] == 0x89 && b[1] == 0x50) return 'image/png';
    if (b.length > 12 && String.fromCharCodes(b.sublist(8, 12)) == 'WEBP') return 'image/webp';
    return 'image/jpeg';
  }

  Future<void> _marcar() async {
    final p = _posicion;
    final f = _foto;
    if (p == null || f == null) return;
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      final r = await ref.read(apiProvider).post<Json>('/marcas-fuera', {
        'latitud': p.latitude,
        'longitud': p.longitude,
        'precisionM': p.accuracy,
        'ubicacionEn': p.timestamp.toUtc().toIso8601String(),
        'simulada': p.isMocked,
        'foto': {'mime': _mime(f), 'base64': base64Encode(f)},
      });
      refrescarTodo(ref);
      if (mounted) setState(() => _hecho = r);
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cel = ref.watch(celularProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Marcar')),
      body: SafeArea(
        child: _hecho != null
            ? _Hecho(r: _hecho!)
            : cel.when(
                loading: () => const Cargando(),
                error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(celularProvider)),
                data: (c) => !c.puedeMarcar
                    ? Padding(
                        padding: const EdgeInsets.all(20),
                        child: Aviso(c.mensaje, tono: 'espera'),
                      )
                    : _formulario(),
              ),
      ),
    );
  }

  Widget _formulario() {
    final p = _posicion;
    final listo = p != null && _foto != null && !_enviando;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'Para marcar fuera de la oficina hacen falta tu ubicación de ahora y una foto tuya. La hora la pone el servidor.',
          style: TextStyle(color: Gx.apagado),
        ),
        const SizedBox(height: 16),
        // 1. Ubicación
        Tarjeta(
          child: Row(
            children: [
              _Paso(numero: 1, hecho: p != null),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Tu ubicación',
                      style: TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                    ),
                    const SizedBox(height: 2),
                    if (_ubicando)
                      const Text('Buscando dónde estás...', style: TextStyle(color: Gx.apagado))
                    else if (_errorUbicacion != null)
                      Text(_errorUbicacion!, style: const TextStyle(color: Gx.peligro))
                    else if (p != null) ...[
                      Text(
                        'Con unos ${p.accuracy.round()} m de precisión',
                        style: TextStyle(color: p.accuracy > 200 ? Gx.aviso : Gx.exito),
                      ),
                      if (p.accuracy > 200)
                        const Text(
                          'Es poco precisa: si puedes, sal a un lugar abierto y vuelve a ubicar.',
                          style: TextStyle(color: Gx.apagado, fontSize: 12),
                        ),
                      TextButton(
                        style: TextButton.styleFrom(padding: EdgeInsets.zero, visualDensity: VisualDensity.compact),
                        onPressed: () => launchUrl(
                          Uri.parse(
                            'https://www.openstreetmap.org/?mlat=${p.latitude}&mlon=${p.longitude}#map=17/${p.latitude}/${p.longitude}',
                          ),
                          mode: LaunchMode.externalApplication,
                        ),
                        child: const Text('Ver en el mapa'),
                      ),
                    ],
                  ],
                ),
              ),
              if (!_ubicando)
                IconButton(tooltip: 'Volver a ubicar', onPressed: _ubicar, icon: const Icon(Icons.my_location_rounded)),
              if (_ubicando) const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2)),
            ],
          ),
        ),
        const SizedBox(height: 12),
        // 2. Foto
        Tarjeta(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  _Paso(numero: 2, hecho: _foto != null),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Text(
                      'Una foto tuya',
                      style: TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (_foto != null)
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Image.memory(_foto!, height: 280, fit: BoxFit.cover),
                )
              else
                Container(
                  height: 180,
                  decoration: BoxDecoration(
                    color: Gx.fondo,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: Gx.borde),
                  ),
                  child: const Center(child: Icon(Icons.face_retouching_natural_outlined, size: 56, color: Gx.borde)),
                ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: _tomarFoto,
                icon: const Icon(Icons.photo_camera_front_outlined),
                label: Text(_foto == null ? 'Tomar la foto' : 'Tomar otra'),
              ),
              if (kIsWeb)
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    'En el navegador se abre la cámara o un archivo.',
                    style: TextStyle(color: Gx.apagado, fontSize: 12),
                  ),
                ),
            ],
          ),
        ),
        if (_error != null) ...[const SizedBox(height: 12), Aviso(_error!, tono: 'mal')],
        const SizedBox(height: 18),
        FilledButton.icon(
          onPressed: listo ? _marcar : null,
          icon: _enviando
              ? const SizedBox(
                  width: 20,
                  height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                )
              : const Icon(Icons.check_rounded),
          label: Text(_enviando ? 'Marcando...' : 'Marcar ahora'),
        ),
        const SizedBox(height: 10),
        const Text(
          'La foto y la ubicación las ve tu jefe y RR.HH. para revisar la marca. La foto se borra a los 90 días. La ubicación se toma solo al marcar.',
          style: TextStyle(color: Gx.apagado, fontSize: 12),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}

class _Paso extends StatelessWidget {
  const _Paso({required this.numero, required this.hecho});
  final int numero;
  final bool hecho;

  @override
  Widget build(BuildContext context) => CircleAvatar(
    radius: 16,
    backgroundColor: hecho ? Gx.exito : Gx.activo,
    child: hecho
        ? const Icon(Icons.check_rounded, color: Colors.white, size: 18)
        : Text(
            '$numero',
            style: const TextStyle(color: Gx.primario, fontWeight: FontWeight.w700),
          ),
  );
}

class _Hecho extends StatelessWidget {
  const _Hecho({required this.r});
  final Json r;

  @override
  Widget build(BuildContext context) {
    final alertas = lista(r['alertas']).map((a) => texto(a['texto']) ?? '').toList();
    final n = entero(r['marcasDelDia']);
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const CircleAvatar(
            radius: 40,
            backgroundColor: Gx.exitoFondo,
            child: Icon(Icons.check_rounded, color: Gx.exito, size: 48),
          ),
          const SizedBox(height: 20),
          Text(
            'Marcaste a las ${texto(r['hora']) ?? ''}',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Gx.navy),
          ),
          const SizedBox(height: 6),
          Text(
            n <= 1 ? 'Es tu primera marca de hoy.' : 'Es tu marca número $n de hoy.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Gx.apagado),
          ),
          if (alertas.isNotEmpty) ...[
            const SizedBox(height: 18),
            Aviso('Tu jefe la va a mirar con cuidado: ${alertas.join('; ').toLowerCase()}.', tono: 'espera'),
          ],
          const SizedBox(height: 28),
          FilledButton(onPressed: () => context.pop(), child: const Text('Listo')),
        ],
      ),
    );
  }
}
