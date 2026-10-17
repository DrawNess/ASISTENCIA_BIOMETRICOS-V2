import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:local_auth/local_auth.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/uso.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../shell/agua_nav_bar.dart';

/// Abre la hoja de Marcar (seccion 7.4). Mientras esta abierta, la gota de la
/// barra viaja al centro y el boton Marcar pasa a azul; al cerrar, vuelve.
Future<void> abrirMarcar(BuildContext context, WidgetRef ref) async {
  ref.read(marcandoProvider.notifier).set(true);
  try {
    await mostrarHoja<void>(context, desplazable: false, constructor: (_) => const _HojaMarcar());
  } finally {
    ref.read(marcandoProvider.notifier).set(false);
  }
}

/// Arriba el reloj en vivo, la fecha y "tu salida es a las HH:MM". La tarjeta de
/// ubicacion, la foto (la API la pide: la ve tu jefe), la lista de marcas de
/// hoy y el boton principal. La hora la pone el servidor.
class _HojaMarcar extends ConsumerStatefulWidget {
  const _HojaMarcar();
  @override
  ConsumerState<_HojaMarcar> createState() => _HojaMarcarState();
}

class _HojaMarcarState extends ConsumerState<_HojaMarcar> {
  Timer? _reloj;
  DateTime _ahora = DateTime.now();
  Position? _posicion;
  String? _errorUbicacion;
  bool _ubicando = false;
  bool _sinGps = false;
  Uint8List? _foto;
  bool _enviando = false;
  String? _error;
  Json? _hecho;

  @override
  void initState() {
    super.initState();
    _reloj = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _ahora = DateTime.now()));
    _ubicar();
  }

  @override
  void dispose() {
    _reloj?.cancel();
    super.dispose();
  }

  Future<void> _ubicar() async {
    setState(() {
      _ubicando = true;
      _errorUbicacion = null;
      _sinGps = false;
    });
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        _sinGps = true;
        throw StateError('La ubicación del celular está apagada.');
      }
      var permiso = await Geolocator.checkPermission();
      if (permiso == LocationPermission.denied) permiso = await Geolocator.requestPermission();
      if (permiso == LocationPermission.denied) {
        _sinGps = true;
        throw StateError('Sin permiso de ubicación no se puede marcar.');
      }
      if (permiso == LocationPermission.deniedForever) {
        _sinGps = true;
        throw StateError('La app no tiene permiso de ubicación. Dalo en los ajustes del celular.');
      }
      final p = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.best, timeLimit: Duration(seconds: 30)),
      );
      if (mounted) setState(() => _posicion = p);
    } catch (e) {
      if (mounted) {
        setState(() => _errorUbicacion = e is StateError ? e.message : 'No se pudo saber dónde estás. Sal a un lugar abierto y vuelve a intentar.');
      }
    } finally {
      if (mounted) setState(() => _ubicando = false);
    }
  }

  Future<void> _activarUbicacion() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      await Geolocator.openLocationSettings();
    } else {
      await Geolocator.openAppSettings();
    }
    await _ubicar();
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
    } catch (_) {
      if (mounted) mostrarToast(context, 'No se pudo abrir la cámara. Revisa el permiso de cámara de la app.');
    }
  }

  String _mime(Uint8List b) {
    if (b.length > 4 && b[0] == 0x89 && b[1] == 0x50) return 'image/png';
    if (b.length > 12 && String.fromCharCodes(b.sublist(8, 12)) == 'WEBP') return 'image/webp';
    return 'image/jpeg';
  }

  /// Confirmar con huella o rostro, si esta prendido en Configuracion.
  Future<bool> _confirmarHuella() async {
    if (!ref.read(preferenciasProvider).huellaAlMarcar) return true;
    try {
      final auth = LocalAuthentication();
      if (!await auth.canCheckBiometrics && !await auth.isDeviceSupported()) return true;
      return await auth.authenticate(localizedReason: 'Confirma que eres tú para marcar');
    } catch (_) {
      return false;
    }
  }

  Future<void> _marcar() async {
    final p = _posicion;
    final f = _foto;
    if (p == null) {
      mostrarToast(context, 'Falta tu ubicación');
      return;
    }
    if (f == null) {
      mostrarToast(context, 'Falta la foto');
      return;
    }
    if (!await _confirmarHuella()) {
      if (mounted) mostrarToast(context, 'No se pudo confirmar con la huella');
      return;
    }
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
      ref.read(usoProvider).accion('marcar', detalle: _queMarco());
      if (mounted) {
        setState(() => _hecho = r);
        mostrarToast(context, '${_queMarco()} marcada a las ${texto(r['hora']) ?? ''}');
      }
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  /// La proxima marca que toca, segun lo que ya hay hoy: Entrada, Salida almuerzo, Regreso o Salida.
  Asignacion? _proxima(DiaAsistencia? dia) {
    if (dia == null) return null;
    for (final a in dia.asignaciones) {
      if (a.marca == null) return a;
    }
    return null;
  }

  String _queMarco() {
    final a = _proxima(ref.read(miDiaProvider).value?.dia);
    return a?.nombreLargo ?? 'Marca';
  }

  @override
  Widget build(BuildContext context) {
    final cel = ref.watch(celularProvider);
    final md = ref.watch(miDiaProvider).value;
    final hoy = md?.hoy ?? iso(DateTime.now());
    final dia = md?.dia;
    final proxima = _proxima(dia);
    final hora = '${_ahora.hour.toString().padLeft(2, '0')}:${_ahora.minute.toString().padLeft(2, '0')}';
    final salida = md?.salidaEsperada;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const CabeceraHoja('Marcar asistencia'),
        const SizedBox(height: 14),
        Flexible(
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Reloj en vivo
                Text(hora, textAlign: TextAlign.center, style: AppText.num(64, FontWeight.w900, height: 1, spacing: -1.9)),
                const SizedBox(height: 4),
                Text(
                  '${largaMayus(hoy)}${salida != null ? ' · tu salida es a las $salida' : ''}',
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.mute),
                ),
                const SizedBox(height: 14),
                cel.when(
                  loading: () => const Cargando(alto: 80),
                  error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(celularProvider)),
                  data: (c) => _hecho != null
                      ? _Hecho(r: _hecho!, que: _queMarco())
                      : !c.puedeMarcar
                          ? _SinCelular(c: c)
                          : _formulario(dia, proxima),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _formulario(DiaAsistencia? dia, Asignacion? proxima) {
    final p = _posicion;
    final listo = p != null && _foto != null && !_enviando;
    final todas = dia != null && dia.asignaciones.isNotEmpty && proxima == null;
    final textoBoton = todas
        ? 'Ya marcaste todo hoy'
        : _enviando
            ? 'Marcando…'
            : 'Marcar ${(proxima?.nombreLargo ?? 'ahora').toLowerCase()}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Ubicacion (`.geo`)
        _Geo(
          posicion: p,
          buscando: _ubicando,
          error: _errorUbicacion,
          sinGps: _sinGps,
          alReubicar: _ubicar,
          alActivar: _activarUbicacion,
        ),
        const SizedBox(height: 14),
        // Foto (la API la pide: la ve tu jefe al revisar la marca)
        Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: 56,
                height: 56,
                color: AppColors.soft,
                child: _foto != null ? Image.memory(_foto!, fit: BoxFit.cover) : const Icon(Icons.face_outlined, size: 28, color: Color(0xFFC3C5CC)),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Una foto tuya', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  Text(_foto == null ? 'La ve tu jefe al revisar la marca' : 'Lista', style: AppText.secundarioChico.copyWith(fontWeight: FontWeight.w600)),
                ],
              ),
            ),
            Boton(_foto == null ? 'Tomar foto' : 'Otra', mini: true, icono: const Icon(Icons.photo_camera_front_outlined), alTocar: _tomarFoto),
          ],
        ),
        const SizedBox(height: 14),
        // Marcas de hoy
        if (dia != null && dia.asignaciones.isNotEmpty)
          Column(
            children: [
              for (final a in dia.asignaciones)
                _FilaMarca(
                  nombre: a.nombreLargo,
                  hora: a.marca,
                  tarde: a.rol == 'entrada_jornada' && dia.retrasoMin > 0 && a.marca != null,
                  minutosTarde: dia.retrasoMin,
                  ultima: a == dia.asignaciones.last,
                ),
            ],
          )
        else if (dia != null && dia.marcas.isNotEmpty)
          Column(
            children: [
              for (var i = 0; i < dia.marcas.length; i++)
                _FilaMarca(nombre: 'Marca ${i + 1}', hora: dia.marcas[i], tarde: false, minutosTarde: 0, ultima: i == dia.marcas.length - 1),
            ],
          ),
        if (_error != null) ...[const SizedBox(height: 12), CajaError(_error!)],
        const SizedBox(height: 16),
        Boton(
          textoBoton,
          primario: true,
          alto: 54,
          ancho: double.infinity,
          cargando: _enviando,
          alTocar: listo && !todas ? _marcar : null,
        ),
        const SizedBox(height: 8),
        Text(
          'La foto y la ubicación las ve tu jefe para revisar la marca. La foto se borra a los 90 días.',
          textAlign: TextAlign.center,
          style: AppText.pie.copyWith(fontWeight: FontWeight.w600),
        ),
      ],
    );
  }
}

/// `.geo`: la tarjeta de ubicacion (130 de alto) con la zona circular, el pin y la etiqueta abajo a la izquierda.
class _Geo extends StatelessWidget {
  const _Geo({required this.posicion, required this.buscando, required this.error, required this.sinGps, required this.alReubicar, required this.alActivar});
  final Position? posicion;
  final bool buscando;
  final String? error;
  final bool sinGps;
  final VoidCallback alReubicar;
  final VoidCallback alActivar;

  @override
  Widget build(BuildContext context) {
    final p = posicion;
    final malaPrecision = p != null && p.accuracy > 200;
    final etiqueta = buscando
        ? 'Buscando tu ubicación…'
        : error != null
            ? error!
            : p == null
                ? 'Sin ubicación'
                : 'Tu ubicación de ahora · ±${p.accuracy.round()} m';
    final color = buscando ? AppColors.mute : (error != null ? AppColors.red : (malaPrecision ? AppColors.ora : AppColors.grn));
    return Semantics(
      label: etiqueta,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(18),
        child: Container(
          height: 130,
          color: error != null ? AppColors.oraSoft : const Color(0xFFE6EEDF),
          child: Stack(
            children: [
              if (error == null) ...[
                // Las "calles"
                Positioned(left: 0, right: 0, top: 61, child: Container(height: 8, color: Colors.white)),
                Positioned(top: 0, bottom: 0, left: 0, child: FractionallySizedBox(widthFactor: 1, child: LayoutBuilder(builder: (_, c) => Stack(children: [
                  Positioned(left: c.maxWidth * .30, top: 0, bottom: 0, child: Container(width: c.maxWidth * .05, color: Colors.white)),
                  Positioned(left: c.maxWidth * .70, top: 0, bottom: 0, child: Container(width: c.maxWidth * .04, color: Colors.white)),
                ])))),
                Center(
                  child: Container(
                    width: 110,
                    height: 110,
                    decoration: BoxDecoration(
                      color: AppColors.blue.withValues(alpha: .12),
                      shape: BoxShape.circle,
                      border: Border.all(color: AppColors.blue.withValues(alpha: .45), width: 2),
                    ),
                  ),
                ),
                Center(
                  child: Container(
                    width: 18,
                    height: 18,
                    decoration: BoxDecoration(
                      color: AppColors.blue,
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 3),
                      boxShadow: const [BoxShadow(color: Color(0x660B4DB5), blurRadius: 8, offset: Offset(0, 2))],
                    ),
                  ),
                ),
              ] else
                Positioned(
                  left: 14,
                  right: 14,
                  top: 16,
                  child: Row(
                    children: [
                      const Icon(Icons.location_off_outlined, color: AppColors.oraInk),
                      const SizedBox(width: 10),
                      Expanded(child: Text(error!, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.oraInk))),
                    ],
                  ),
                ),
              Positioned(
                left: 10,
                bottom: 10,
                right: 10,
                child: Row(
                  children: [
                    if (error == null)
                      Flexible(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(10)),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
                              const SizedBox(width: 6),
                              Flexible(child: Text(etiqueta, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800))),
                            ],
                          ),
                        ),
                      ),
                    const Spacer(),
                    if (sinGps)
                      Boton('Activar ubicación', mini: true, primario: true, alTocar: alActivar)
                    else if (!buscando)
                      BotonIcono(Icons.my_location_rounded, etiqueta: 'Volver a ubicar', tam: 20, alTocar: alReubicar),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// `.tlv .r`: una marca de hoy con su punto de color (naranja si fue tarde) y la hora; la que falta dice "pendiente".
class _FilaMarca extends StatelessWidget {
  const _FilaMarca({required this.nombre, required this.hora, required this.tarde, required this.minutosTarde, required this.ultima});
  final String nombre;
  final String? hora;
  final bool tarde;
  final int minutosTarde;
  final bool ultima;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 9),
    decoration: BoxDecoration(border: ultima ? null : const Border(bottom: BorderSide(color: AppColors.line))),
    child: Row(
      children: [
        Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(color: hora == null ? const Color(0xFFD6D9E0) : (tarde ? AppColors.ora : AppColors.blue), shape: BoxShape.circle),
        ),
        const SizedBox(width: 12),
        Expanded(child: Text(nombre, style: const TextStyle(fontWeight: FontWeight.w800))),
        if (tarde) ...[StatusChip('$minutosTarde min tarde', tono: TonoChip.ora, alto: 22, tam: 11), const SizedBox(width: 10)],
        Text(hora ?? 'pendiente', style: AppText.num(14, FontWeight.w900, color: hora == null ? AppColors.faint : AppColors.ink)),
      ],
    ),
  );
}

class _SinCelular extends ConsumerStatefulWidget {
  const _SinCelular({required this.c});
  final EstadoCelular c;
  @override
  ConsumerState<_SinCelular> createState() => _SinCelularState();
}

class _SinCelularState extends ConsumerState<_SinCelular> {
  bool _pidiendo = false;

  Future<void> _pedir() async {
    final motivo = await pedirTexto(context, titulo: 'Marcar desde este celular', hint: 'Por ejemplo: cambié de celular', boton: 'Pedir');
    if (motivo == null) return;
    setState(() => _pidiendo = true);
    try {
      await ref.read(apiProvider).post('/celulares/mio/pedir', {'motivo': motivo});
      ref.invalidate(celularProvider);
      if (mounted) mostrarToast(context, 'Pedido enviado a RR.HH.');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _pidiendo = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.c;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: AppColors.oraSoft, borderRadius: BorderRadius.circular(16)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.phonelink_lock_outlined, color: AppColors.oraInk),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('No puedes marcar desde este celular', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.oraInk)),
                    const SizedBox(height: 4),
                    Text(c.mensaje, style: const TextStyle(fontSize: 13, height: 1.4, color: AppColors.oraInk)),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        if (c.puedePedirCambio)
          Boton('Pedir marcar desde este celular', primario: true, alto: 50, ancho: double.infinity, cargando: _pidiendo, alTocar: _pidiendo ? null : _pedir)
        else if (c.estado == 'pendiente')
          const Text('RR.HH. está revisando tu pedido.', textAlign: TextAlign.center, style: TextStyle(fontWeight: FontWeight.w700, color: AppColors.mute)),
      ],
    );
  }
}

class _Hecho extends StatelessWidget {
  const _Hecho({required this.r, required this.que});
  final Json r;
  final String que;
  @override
  Widget build(BuildContext context) {
    final alertas = lista(r['alertas']).map((a) => texto(a['texto']) ?? '').toList();
    final n = entero(r['marcasDelDia']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Container(
          width: 80,
          height: 80,
          alignment: Alignment.center,
          decoration: const BoxDecoration(color: AppColors.grnBg, shape: BoxShape.circle),
          child: const Icon(Icons.check_rounded, color: AppColors.grn, size: 44),
        ),
        const SizedBox(height: 18),
        Text('$que registrada', textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
        const SizedBox(height: 6),
        Text(
          'A las ${texto(r['hora']) ?? ''} · ${n <= 1 ? 'es tu primera marca de hoy' : 'es tu marca número $n de hoy'}.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AppColors.mute, fontWeight: FontWeight.w700),
        ),
        if (alertas.isNotEmpty) ...[
          const SizedBox(height: 14),
          CajaInfo('Tu jefe la va a mirar con cuidado: ${alertas.join('; ').toLowerCase()}.', icono: Icons.warning_amber_rounded),
        ],
        const SizedBox(height: 20),
        Boton('$que registrada', primario: true, alto: 54, ancho: double.infinity),
        const SizedBox(height: 10),
        Boton('Listo', alto: 44, ancho: double.infinity, alTocar: () => Navigator.of(context).pop()),
      ],
    );
  }
}
