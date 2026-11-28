import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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

/// Lo que acepta la API para el comentario (ADR-105).
const _comentarioMin = 3;
const _comentarioMax = 300;

/// Arriba lo que toca marcar, la hora en vivo y las marcas de hoy. Debajo, los tres
/// pasos: ubicacion, foto y comentario (los ve tu jefe). El boton queda siempre a
/// la vista. La hora de la marca la pone el servidor.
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
  final _comentario = TextEditingController();
  bool _enviando = false;
  String? _error;
  Json? _hecho;
  String? _marcada;

  @override
  void initState() {
    super.initState();
    _reloj = Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _ahora = DateTime.now()));
    _ubicar();
  }

  @override
  void dispose() {
    _reloj?.cancel();
    _comentario.dispose();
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
    final comentario = _comentario.text.trim();
    if (p == null) {
      mostrarToast(context, 'Falta tu ubicación');
      return;
    }
    if (f == null) {
      mostrarToast(context, 'Falta la foto');
      return;
    }
    if (comentario.length < _comentarioMin) {
      mostrarToast(context, 'Falta el comentario');
      return;
    }
    if (!await _confirmarHuella()) {
      if (mounted) mostrarToast(context, 'No se pudo confirmar con la huella');
      return;
    }
    // Al refrescar el dia, la proxima marca ya es otra: aqui se guarda el nombre de esta.
    final que = _queMarco();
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
        'comentario': comentario,
        'foto': {'mime': _mime(f), 'base64': base64Encode(f)},
      });
      refrescarTodo(ref);
      ref.read(usoProvider).accion('marcar', detalle: que);
      if (mounted) {
        setState(() {
          _hecho = r;
          _marcada = que;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  /// La proxima marca que toca, segun lo que ya hay hoy: Entrada, Salida almuerzo, Regreso o Salida.
  /// Con las del horario hechas, o un dia sin horario, se sigue marcando (ADR-132): una entrada y
  /// una salida, de a pares. El sabado, la marca que sigue a la salida del mediodia es la entrada
  /// despues del almuerzo. Nunca se cierra: la tarde de una feria tambien se marca.
  Asignacion? _proxima(DiaAsistencia? dia) {
    if (dia == null) return null;
    for (final a in dia.asignaciones) {
      if (a.marca == null) return a;
    }
    final n = dia.marcas.length;
    if (n.isOdd) return Asignacion('salida_extra', '', null);
    final unSoloTramo = dia.asignaciones.length == 2;
    return Asignacion(unSoloTramo && n == 2 ? 'entrada_tarde_extra' : 'entrada_extra', '', null);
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
    final salida = md?.salidaEsperada;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const CabeceraHoja('Marcar afuera'),
        Text('${largaMayus(hoy)}${salida != null ? ' · tu salida es a las $salida' : ''}', style: AppText.secundario),
        const SizedBox(height: 12),
        Flexible(
          child: cel.when(
            loading: () => const SingleChildScrollView(child: Cargando(alto: 80)),
            error: (e, _) => SingleChildScrollView(child: ErrorConReintento(e, alReintentar: () => ref.invalidate(celularProvider))),
            data: (c) => _hecho != null
                ? SingleChildScrollView(child: _Hecho(r: _hecho!, que: _marcada ?? 'Marca', comentario: _comentario.text.trim()))
                : !c.puedeMarcar
                    ? SingleChildScrollView(child: _SinCelular(c: c))
                    : _formulario(dia, _proxima(dia)),
          ),
        ),
      ],
    );
  }

  Widget _formulario(DiaAsistencia? dia, Asignacion? proxima) {
    final hora = '${_ahora.hour.toString().padLeft(2, '0')}:${_ahora.minute.toString().padLeft(2, '0')}';
    final todas = dia != null && dia.asignaciones.isNotEmpty && proxima == null;
    if (todas) {
      return SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _Resumen(hora: hora, dia: dia, proxima: null, todas: true),
            const SizedBox(height: 16),
            Boton('Listo', primario: true, alto: 54, ancho: double.infinity, alTocar: () => Navigator.of(context).pop()),
          ],
        ),
      );
    }
    final comentarioListo = _comentario.text.trim().length >= _comentarioMin;
    final faltan = [
      if (_posicion == null) 'tu ubicación',
      if (_foto == null) 'la foto',
      if (!comentarioListo) 'el comentario',
    ];
    final teclado = MediaQuery.viewInsetsOf(context).bottom > 0;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Flexible(
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _Resumen(hora: hora, dia: dia, proxima: proxima, todas: false),
                const SizedBox(height: 10),
                _PasoUbicacion(
                  posicion: _posicion,
                  buscando: _ubicando,
                  error: _errorUbicacion,
                  sinGps: _sinGps,
                  alReubicar: _ubicar,
                  alActivar: _activarUbicacion,
                ),
                const SizedBox(height: 8),
                _PasoFoto(foto: _foto, alTomar: _tomarFoto),
                const SizedBox(height: 8),
                _Paso(
                  numero: 3,
                  listo: comentarioListo,
                  titulo: '¿Dónde estás o qué estás haciendo?',
                  debajo: Entrada(
                    controlador: _comentario,
                    hint: 'Por ejemplo: visita a un cliente en la Zona Sur',
                    lineas: 2,
                    mayuscula: TextCapitalization.sentences,
                    formateadores: [LengthLimitingTextInputFormatter(_comentarioMax)],
                    alCambiar: (_) => setState(() {}),
                  ),
                ),
                if (_error != null) ...[const SizedBox(height: 10), CajaError(_error!)],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Boton(
          _enviando ? 'Marcando…' : 'Marcar ${(proxima?.nombreLargo ?? 'ahora').toLowerCase()}',
          primario: true,
          alto: 54,
          ancho: double.infinity,
          cargando: _enviando,
          alTocar: faltan.isEmpty && !_enviando ? _marcar : null,
        ),
        if (faltan.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            '${faltan.length > 1 ? 'Faltan' : 'Falta'} ${_juntar(faltan)}.',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.oraInk),
          ),
        ],
        if (!teclado) ...[
          const SizedBox(height: 6),
          Text(
            'Tu jefe ve la foto, la ubicación y el comentario para revisar la marca. La foto se borra a los 90 días.',
            textAlign: TextAlign.center,
            style: AppText.pie.copyWith(fontWeight: FontWeight.w600),
          ),
        ],
      ],
    );
  }

  /// "la foto y el comentario", "tu ubicación, la foto y el comentario".
  String _juntar(List<String> partes) =>
      partes.length < 2 ? partes.join() : '${partes.sublist(0, partes.length - 1).join(', ')} y ${partes.last}';
}

/// Lo que toca marcar, la hora en vivo y las marcas de hoy, sobre el azul de la barra.
class _Resumen extends StatelessWidget {
  const _Resumen({required this.hora, required this.dia, required this.proxima, required this.todas});
  final String hora;
  final DiaAsistencia? dia;
  final Asignacion? proxima;
  final bool todas;

  static const _claro = Color(0xD9FFFFFF);

  @override
  Widget build(BuildContext context) {
    final d = dia;
    final esperado = proxima?.esperado ?? '';
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
      decoration: BoxDecoration(
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [AppColors.blue, AppColors.blueD]),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(todas ? 'Hoy' : 'Vas a marcar', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: _claro)),
                    Text(
                      todas ? 'Ya marcaste todo' : (proxima?.nombreLargo ?? 'Tu marca'),
                      style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w900, height: 1.2, color: Colors.white),
                    ),
                    if (!todas && esperado.isNotEmpty)
                      Text('Te toca a las $esperado', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: _claro)),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Text(hora, style: AppText.num(42, FontWeight.w900, color: Colors.white, height: 1, spacing: -1.2)),
            ],
          ),
          if (d != null && d.asignaciones.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(height: 1, color: const Color(0x33FFFFFF)),
            const SizedBox(height: 8),
            Row(
              children: [
                for (final a in d.asignaciones)
                  Expanded(
                    child: Column(
                      children: [
                        FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(a.nombre, maxLines: 1, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: _claro)),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          a.marca ?? '—',
                          style: AppText.num(
                            15,
                            FontWeight.w900,
                            color: a.marca == null
                                ? _claro
                                : (a.rol == 'entrada_jornada' && d.retrasoMin > 0 ? AppColors.yel : Colors.white),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
            if (d.huerfanas.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'Fuera del horario: ${d.huerfanas.map((h) => h.length > 5 ? h.substring(0, 5) : h).join(', ')}',
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: _claro),
              ),
            ],
          ] else if (d != null && d.marcas.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text('Hoy marcaste a las ${d.marcas.join(', ')}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: _claro)),
          ],
        ],
      ),
    );
  }
}

/// Un paso de la hoja: el numero o el visto, el titulo, un detalle y lo que se hace en ese paso.
class _Paso extends StatelessWidget {
  const _Paso({required this.numero, required this.listo, required this.titulo, this.detalle, this.lado, this.debajo, this.buscando = false, this.aviso = false});
  final int numero;
  final bool listo;
  final String titulo;
  final String? detalle;
  final Widget? lado;
  final Widget? debajo;
  final bool buscando;

  /// Algo por resolver (sin ubicacion): en naranja.
  final bool aviso;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(color: aviso ? AppColors.oraSoft : AppColors.soft, borderRadius: BorderRadius.circular(16)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Container(
              width: 28,
              height: 28,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: listo ? AppColors.grn : AppColors.surface,
                shape: BoxShape.circle,
                border: listo ? null : Border.all(color: AppColors.line, width: 1.5),
              ),
              child: listo
                  ? const Icon(Icons.check_rounded, size: 18, color: Colors.white)
                  : buscando
                      ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                      : Text('$numero', style: AppText.num(13, FontWeight.w900, color: aviso ? AppColors.oraInk : AppColors.mute)),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(titulo, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: aviso ? AppColors.oraInk : AppColors.ink)),
                  if (detalle != null)
                    Text(detalle!, style: AppText.secundarioChico.copyWith(fontWeight: FontWeight.w600, color: aviso ? AppColors.oraInk : null)),
                ],
              ),
            ),
            if (lado != null) ...[const SizedBox(width: 8), lado!],
          ],
        ),
        if (debajo != null) ...[const SizedBox(height: 10), debajo!],
      ],
    ),
  );
}

class _PasoUbicacion extends StatelessWidget {
  const _PasoUbicacion({required this.posicion, required this.buscando, required this.error, required this.sinGps, required this.alReubicar, required this.alActivar});
  final Position? posicion;
  final bool buscando;
  final String? error;
  final bool sinGps;
  final VoidCallback alReubicar;
  final VoidCallback alActivar;

  @override
  Widget build(BuildContext context) {
    final p = posicion;
    final metros = p?.accuracy.round();
    final detalle = buscando
        ? 'Buscando dónde estás…'
        : error ??
            (p == null
                ? 'Sin ubicación'
                : p.accuracy > 200
                    ? 'Poco precisa: unos $metros m. Sal a un lugar abierto y vuelve a ubicar.'
                    : 'Lista · unos $metros m de precisión');
    return Semantics(
      label: 'Tu ubicación. $detalle',
      child: _Paso(
        numero: 1,
        listo: p != null && !buscando,
        buscando: buscando,
        aviso: error != null,
        titulo: 'Tu ubicación',
        detalle: detalle,
        lado: sinGps
            ? Boton('Activar', mini: true, primario: true, alTocar: alActivar)
            : buscando
                ? null
                : BotonIcono(Icons.my_location_rounded, etiqueta: 'Volver a ubicar', tam: 20, alTocar: alReubicar),
      ),
    );
  }
}

class _PasoFoto extends StatelessWidget {
  const _PasoFoto({required this.foto, required this.alTomar});
  final Uint8List? foto;
  final VoidCallback alTomar;

  @override
  Widget build(BuildContext context) {
    final f = foto;
    return _Paso(
      numero: 2,
      listo: f != null,
      titulo: 'Tu foto',
      detalle: f == null ? 'Tómala donde estás' : 'Lista · toca la foto para repetirla',
      lado: f == null
          ? Boton('Tomar foto', mini: true, primario: true, icono: const Icon(Icons.photo_camera_front_outlined), alTocar: alTomar)
          : Semantics(
              button: true,
              label: 'Repetir la foto',
              child: GestureDetector(
                onTap: alTomar,
                child: Stack(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.memory(f, width: 51, height: 68, fit: BoxFit.cover),
                    ),
                    Positioned(
                      right: 3,
                      bottom: 3,
                      child: Container(
                        width: 20,
                        height: 20,
                        decoration: const BoxDecoration(color: AppColors.surface, shape: BoxShape.circle),
                        child: const Icon(Icons.photo_camera_front_outlined, size: 13, color: AppColors.blue),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }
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
  const _Hecho({required this.r, required this.que, required this.comentario});
  final Json r;
  final String que;
  final String comentario;
  @override
  Widget build(BuildContext context) {
    final alertas = lista(r['alertas']).map((a) => texto(a['texto']) ?? '').toList();
    final n = entero(r['marcasDelDia']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Center(
          child: Container(
            width: 72,
            height: 72,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: AppColors.grnBg, shape: BoxShape.circle),
            child: const Icon(Icons.check_rounded, color: AppColors.grn, size: 40),
          ),
        ),
        const SizedBox(height: 14),
        const Text('Marca registrada', textAlign: TextAlign.center, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
        const SizedBox(height: 4),
        Text(
          '$que a las ${texto(r['hora']) ?? ''} · ${n <= 1 ? 'es tu primera marca de hoy' : 'es tu marca número $n de hoy'}.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AppColors.mute, fontWeight: FontWeight.w700),
        ),
        if (comentario.isNotEmpty) ...[
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(14)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Tu comentario', style: AppText.secundarioChico),
                const SizedBox(height: 2),
                Text(comentario, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.35)),
              ],
            ),
          ),
        ],
        if (alertas.isNotEmpty) ...[
          const SizedBox(height: 14),
          CajaInfo('Tu jefe la va a mirar con cuidado: ${alertas.join('; ').toLowerCase()}.', icono: Icons.warning_amber_rounded),
        ],
        const SizedBox(height: 18),
        Boton('Listo', primario: true, alto: 54, ancho: double.infinity, alTocar: () => Navigator.of(context).pop()),
      ],
    );
  }
}
