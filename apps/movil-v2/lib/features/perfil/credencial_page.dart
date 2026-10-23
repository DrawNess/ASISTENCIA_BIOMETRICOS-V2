import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/widgets/widgets.dart';

/// Abre la credencial a pantalla completa (ADR-091) encima de lo que haya: es
/// un dialogo, no una ruta. Se cierra con la X, tocando el fondo o con Atras.
Future<void> mostrarCredencial(BuildContext context) {
  return Navigator.of(context, rootNavigator: true).push(
    PageRouteBuilder<void>(
      opaque: false,
      transitionDuration: const Duration(milliseconds: 250),
      reverseTransitionDuration: const Duration(milliseconds: 280),
      pageBuilder: (_, _, _) => const CredencialPage(),
      transitionsBuilder: (_, a, _, child) => FadeTransition(opacity: a, child: child),
    ),
  );
}

const _azul = AppColors.blue; // #0B4DB5
const _lineaSuave = Color(0xFFD9E3F5);
const _rojo = Color(0xFFD32F2F);
const _sombraSuelo = Color(0x47142850); // rgba(20,40,90,.28)
const _entradaCurva = Cubic(.2, 1.25, .4, 1);
const _resorteCurva = Cubic(.2, 1.4, .4, 1);
const _logo = 'assets/img/logo_gemmatex.png';
const _renovarCada = 10;

double _c(double minimo, double v, double maximo) => v.clamp(minimo, maximo).toDouble();

/// "7 568 5855": asi se lee un celular boliviano de 8 cifras. Otra cosa, tal cual.
String _celular(String t) {
  final d = t.replaceAll(RegExp(r'\D'), '');
  return d.length == 8 ? '${d[0]} ${d.substring(1, 4)} ${d.substring(4)}' : t;
}

/// El cargo en dos lineas parejas ("Jefe de Adm." / "y Finanzas"); una si es una sola palabra.
String _dosLineas(String cargo) {
  final palabras = cargo.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (palabras.length < 2) return cargo.trim();
  var mejor = 1;
  var diferencia = double.infinity;
  for (var i = 1; i < palabras.length; i++) {
    final a = palabras.sublist(0, i).join(' ').length;
    final b = palabras.sublist(i).join(' ').length;
    if ((a - b).abs() < diferencia) {
      diferencia = (a - b).abs().toDouble();
      mejor = i;
    }
  }
  return '${palabras.sublist(0, mejor).join(' ')}\n${palabras.sublist(mejor).join(' ')}';
}

/// La credencial a pantalla completa: la tarjeta 54:86 en 3D que se inclina
/// con el dedo y se gira al tocarla; atras, el QR que se renueva cada 10 s.
class CredencialPage extends ConsumerStatefulWidget {
  const CredencialPage({super.key});
  @override
  ConsumerState<CredencialPage> createState() => _CredencialPageState();
}

class _CredencialPageState extends ConsumerState<CredencialPage> with TickerProviderStateMixin {
  late final AnimationController _entrada = AnimationController(vsync: this, duration: const Duration(milliseconds: 800));
  late final AnimationController _resorte = AnimationController(vsync: this, duration: const Duration(milliseconds: 700), value: 1);
  late final AnimationController _parpadeo = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));
  bool _preparado = false;
  bool _reducir = false;

  // Inclinacion (grados) y giro (0 = frente, 1 = reverso).
  double _rx = 0, _ry = 0; // con el dedo o el mouse encima
  double _rxDesde = 0, _ryDesde = 0; // desde donde vuelve el resorte
  double _giroDesde = 0, _giroHasta = 0;
  double _rxEf = 0, _ryEf = 0, _giroEf = 0; // lo que se ve en este cuadro
  bool _enMano = false;
  Offset? _bajo;
  double _rx0 = 0, _ry0 = 0;
  bool _movido = false;
  bool get _girada => _giroHasta >= .5;

  // El QR del reverso.
  Timer? _reloj;
  String? _token;
  bool _sinConexion = false;
  bool _pidiendo = false;
  bool _vioQr = false;
  int _quedan = _renovarCada;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_preparado) return;
    _preparado = true;
    _reducir = MediaQuery.disableAnimationsOf(context);
    if (_reducir) {
      _entrada.value = 1;
      _resorte.duration = const Duration(milliseconds: 200);
    } else {
      _entrada.forward();
      _parpadeo.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _reloj?.cancel();
    _entrada.dispose();
    _resorte.dispose();
    _parpadeo.dispose();
    super.dispose();
  }

  Curve get _curva => _reducir ? Curves.linear : _resorteCurva;

  void _animarA({required double giro}) {
    _rxDesde = _rxEf;
    _ryDesde = _ryEf;
    _giroDesde = _giroEf;
    _giroHasta = giro;
    _enMano = false;
    _resorte.forward(from: 0);
  }

  void _girar() {
    final alReverso = !_girada;
    _animarA(giro: alReverso ? 1 : 0);
    if (alReverso) _mostrarQr();
    setState(() {});
  }

  void _mostrarQr() {
    if (!_vioQr) {
      _vioQr = true;
      ref.read(usoProvider).accion('perfil.qr');
    }
    _quedan = _renovarCada;
    _pedirToken();
    _reloj ??= Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || !_girada) return;
      setState(() => _quedan -= 1);
      if (_quedan <= 0) {
        _quedan = _renovarCada;
        _pedirToken();
      }
    });
  }

  /// Un codigo nuevo. Sin internet se sigue mostrando el ultimo, con el aviso.
  Future<void> _pedirToken() async {
    if (_pidiendo) return;
    _pidiendo = true;
    try {
      final r = await ref.read(apiProvider).get<Json>('/mi-ficha/credencial/token');
      if (mounted) {
        setState(() {
          _token = texto(r['token']);
          _sinConexion = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _sinConexion = true);
    } finally {
      _pidiendo = false;
    }
  }

  // --- el dedo ---
  void _bajar(PointerDownEvent e) {
    _resorte.stop();
    _bajo = e.position;
    _rx0 = _rxEf;
    _ry0 = _ryEf;
    _movido = false;
    setState(() {
      _enMano = true;
      _rx = _rxEf;
      _ry = _ryEf;
      _giroDesde = _giroEf;
    });
  }

  void _mover(PointerMoveEvent e) {
    final b = _bajo;
    if (b == null) return;
    final dx = e.position.dx - b.dx;
    final dy = e.position.dy - b.dy;
    if (dx.abs() + dy.abs() > 6) _movido = true;
    setState(() {
      _ry = _c(-35, _ry0 + dx * .35, 35);
      _rx = _c(-25, _rx0 - dy * .30, 25);
    });
  }

  void _soltar() {
    if (_bajo == null) return;
    _bajo = null;
    if (!_movido) {
      _girar();
      return;
    }
    _animarA(giro: _giroHasta);
    setState(() {});
  }

  // --- el mouse, sin apretar (web o escritorio) ---
  void _flotar(PointerHoverEvent e, Size tam) {
    if (_bajo != null || e.kind != PointerDeviceKind.mouse || _resorte.isAnimating) return;
    final px = e.localPosition.dx / tam.width - .5;
    final py = e.localPosition.dy / tam.height - .5;
    setState(() {
      _enMano = true;
      _rx = -py * 18;
      _ry = px * 22;
      _giroDesde = _giroHasta;
    });
  }

  void _salir() {
    if (_bajo != null || !_enMano) return;
    _animarA(giro: _giroHasta);
    setState(() {});
  }

  void _cerrar() {
    if (mounted) Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final ficha = ref.watch(miFichaProvider).value;
    final api = ref.watch(apiProvider);
    final nombre = ficha?.nombre ?? ref.watch(usuarioProvider)?.nombre ?? '';
    final tam = MediaQuery.sizeOf(context);
    final safe = MediaQuery.paddingOf(context);
    final baja = tam.height < 760;
    final ancho = math.min(360.0, math.min(tam.width * .88, (tam.height - (baja ? 150 : 190)) * .628));
    return Material(
      color: Colors.transparent,
      child: Stack(
        children: [
          // El fondo: lo de atras desenfocado bajo un degradado azul muy claro. Tocarlo cierra.
          Positioned.fill(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: _cerrar,
              child: BackdropFilter(
                filter: ui.ImageFilter.blur(sigmaX: 8, sigmaY: 8),
                child: const DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: RadialGradient(center: Alignment(0, -.4), radius: 1.1, colors: [Color(0xF7E5EEFF), Color(0xF7CDDEFC)]),
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            top: 12 + safe.top,
            left: 16,
            right: 12,
            child: Row(
              children: [
                const Expanded(child: Text('Mi credencial', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: AppColors.ink))),
                _BotonCerrar(alTocar: _cerrar),
              ],
            ),
          ),
          Positioned.fill(
            child: Padding(
              padding: EdgeInsets.fromLTRB(16, 20 + safe.top, 16, 24 + safe.bottom),
              child: Center(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () {},
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      SizedBox(height: baja ? 44 : 34),
                      _escenario(ancho, ficha, api, nombre),
                      if (!baja) ...[
                        const SizedBox(height: 14),
                        const Opacity(
                          opacity: .8,
                          child: Text(
                            'Mueve la tarjeta con el dedo · tócala para girarla',
                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.ink2),
                          ),
                        ),
                      ],
                      const SizedBox(height: 14),
                      _BotonPildora(
                        icono: _girada ? Icons.person_outline_rounded : Icons.grid_view_rounded,
                        texto: _girada ? 'Ver tarjeta' : 'Ver QR',
                        alto: baja ? 38 : 42,
                        alTocar: _girar,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _escenario(double w, MiFicha? ficha, Api api, String nombre) {
    final h = w * 86 / 54;
    final vigente = ficha?.activo ?? true;
    return SizedBox(
      width: w,
      height: h,
      child: AnimatedBuilder(
        animation: Listenable.merge([_entrada, _resorte]),
        builder: (context, _) {
          final t = _curva.transform(_resorte.value);
          final rx = _enMano ? _rx : _rxDesde * (1 - t);
          final ry = _enMano ? _ry : _ryDesde * (1 - t);
          final giro = _enMano ? _giroDesde : _giroDesde + (_giroHasta - _giroDesde) * t;
          _rxEf = rx;
          _ryEf = ry;
          _giroEf = giro;
          final te = _entradaCurva.transform(_entrada.value);
          final rad = (ry + giro * 180) * math.pi / 180;
          final frente = math.cos(rad) > 0;
          final cara = frente
              ? _Frente(w: w, h: h, ficha: ficha, api: api, nombre: nombre, vigente: vigente, parpadeo: _parpadeo, reducir: _reducir, rx: rx, ry: ry)
              : Transform(
                  alignment: Alignment.center,
                  transform: Matrix4.rotationY(math.pi),
                  child: _Reverso(w: w, h: h, ficha: ficha, vigente: vigente, token: _token, sinConexion: _sinConexion, quedan: _quedan, rx: rx, ry: -ry),
                );
          final entrada = Matrix4.identity()
            ..setEntry(3, 2, .0011)
            ..multiply(Matrix4.translationValues(0, 60 * (1 - te), 0))
            ..multiply(Matrix4.rotationY(-40 * (1 - te) * math.pi / 180))
            ..multiply(Matrix4.diagonal3Values(.7 + .3 * te, .7 + .3 * te, 1));
          final inclinacion = Matrix4.identity()
            ..setEntry(3, 2, .0011)
            ..rotateX(rx * math.pi / 180)
            ..rotateY(rad);
          return Stack(
            clipBehavior: Clip.none,
            children: [
              // La sombra en el piso: se corre al lado contrario y se achica al inclinar.
              Positioned(
                left: w * .12,
                right: w * .12,
                bottom: -26,
                height: 30,
                child: IgnorePointer(
                  child: Transform(
                    alignment: Alignment.center,
                    transform: Matrix4.translationValues(-ry * 1.2, 0, 0)..multiply(Matrix4.diagonal3Values(1 - rx.abs() / 90, 1, 1)),
                    child: const CustomPaint(painter: _SombraPiso()),
                  ),
                ),
              ),
              Positioned.fill(
                child: Opacity(
                  opacity: te.clamp(0, 1).toDouble(),
                  child: Transform(
                    alignment: Alignment.center,
                    transform: entrada,
                    child: MouseRegion(
                      onHover: (e) => _flotar(e, Size(w, h)),
                      onExit: (_) => _salir(),
                      child: Listener(
                        behavior: HitTestBehavior.opaque,
                        onPointerDown: _bajar,
                        onPointerMove: _mover,
                        onPointerUp: (_) => _soltar(),
                        onPointerCancel: (_) => _soltar(),
                        child: Semantics(
                          button: true,
                          label: 'Credencial de $nombre. Toca para ver el código QR',
                          onTap: _girar,
                          child: Transform(alignment: Alignment.center, transform: inclinacion, child: cara),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Una cara de la tarjeta: blanca, radio 22, borde azul finito y sombra larga.
class _Cara extends StatelessWidget {
  const _Cara({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(22),
      border: Border.all(color: const Color(0x1F0B4DB5)),
      boxShadow: const [BoxShadow(color: _sombraSuelo, offset: Offset(0, 30), blurRadius: 60)],
    ),
    child: child,
  );
}

class _Frente extends StatelessWidget {
  const _Frente({
    required this.w,
    required this.h,
    required this.ficha,
    required this.api,
    required this.nombre,
    required this.vigente,
    required this.parpadeo,
    required this.reducir,
    required this.rx,
    required this.ry,
  });
  final double w, h, rx, ry;
  final MiFicha? ficha;
  final Api api;
  final String nombre;
  final bool vigente, reducir;
  final AnimationController parpadeo;

  @override
  Widget build(BuildContext context) {
    final (nombres, apellidos) = ficha?.nombresYApellidos ?? (nombre, '');
    final sucursal = ficha?.sucursal;
    final ci = ficha?.ci;
    final cargo = ficha?.cargo ?? '';
    final codigo = (ficha?.pin ?? '').padLeft(4, '0');
    final foto = ficha?.fotoUrl;
    final tamNombre = _c(16, w * .076, 26);
    final estiloNombre = TextStyle(fontSize: tamNombre, fontWeight: FontWeight.w900, color: _azul, letterSpacing: -tamNombre * .02, height: 1.02);
    final tamEstado = _c(10, w * .04, 13);
    return _Cara(
      child: Stack(
        children: [
          Positioned(
            top: h * .065,
            left: w * .07,
            child: Image.asset(_logo, height: _c(20, w * .10, 34), width: w * .86, fit: BoxFit.contain, alignment: Alignment.centerLeft),
          ),
          Positioned(
            top: h * .19,
            right: w * .07,
            left: w * .18,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(nombres, textAlign: TextAlign.right, style: estiloNombre),
                if (apellidos.isNotEmpty) ...[SizedBox(height: h * .006), Text(apellidos, textAlign: TextAlign.right, style: estiloNombre)],
                if (sucursal != null || ci != null) ...[
                  SizedBox(height: h * .016),
                  Text(
                    [?sucursal, if (ci != null) 'CI $ci'].join('\n'),
                    textAlign: TextAlign.right,
                    style: TextStyle(fontSize: _c(10, w * .042, 13.5), fontWeight: FontWeight.w700, color: AppColors.ink2, height: 1.35),
                  ),
                ],
              ],
            ),
          ),
          // La franja azul del cargo: desde el 40 % hasta el borde derecho.
          Positioned(
            left: w * .40,
            right: 0,
            top: h * .54,
            height: h * .17,
            child: Container(
              color: _azul,
              padding: EdgeInsets.only(left: w * .19, right: w * .06),
              alignment: Alignment.centerRight,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerRight,
                child: Text(
                  _dosLineas(cargo),
                  textAlign: TextAlign.right,
                  style: TextStyle(fontSize: _c(10, w * .043, 15), fontWeight: FontWeight.w800, color: Colors.white, height: 1.25),
                ),
              ),
            ),
          ),
          // La foto: cuadrada, centrada con la franja, con aro blanco.
          Positioned(
            left: w * .05,
            top: h * .625 - w * .26,
            width: w * .52,
            height: w * .52,
            child: Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(22),
                boxShadow: const [
                  BoxShadow(color: Color(0x2E0B4DB5), offset: Offset(0, -6), blurRadius: 20),
                  BoxShadow(color: Colors.white, spreadRadius: 4),
                ],
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(22),
                child: DecoratedBox(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFDCE7FB), Color(0xFFC3D5F5)]),
                  ),
                  child: foto != null
                      ? FotoRed(api: api, ruta: foto, alineacion: const Alignment(0, -.56), alFallar: const _Silueta())
                      : const _Silueta(),
                ),
              ),
            ),
          ),
          Positioned(
            right: w * .07,
            bottom: h * .05,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text('Nº $codigo', style: AppText.num(_c(10, w * .042, 13), FontWeight.w900)),
                const SizedBox(height: 4),
                if (vigente)
                  _Parpadeo(
                    controlador: parpadeo,
                    activo: !reducir,
                    child: Text(
                      'Vigente',
                      style: TextStyle(fontSize: tamEstado, fontWeight: FontWeight.w800, color: AppColors.grnInk, letterSpacing: tamEstado * .04),
                    ),
                  )
                else
                  Text('Suspendida', style: TextStyle(fontSize: tamEstado, fontWeight: FontWeight.w800, color: _rojo, letterSpacing: tamEstado * .04)),
              ],
            ),
          ),
          Positioned.fill(child: IgnorePointer(child: CustomPaint(painter: _Brillo(rx: rx, ry: ry, tornasol: true)))),
        ],
      ),
    );
  }
}

class _Reverso extends StatelessWidget {
  const _Reverso({
    required this.w,
    required this.h,
    required this.ficha,
    required this.vigente,
    required this.token,
    required this.sinConexion,
    required this.quedan,
    required this.rx,
    required this.ry,
  });
  final double w, h, rx, ry;
  final MiFicha? ficha;
  final bool vigente, sinConexion;
  final String? token;
  final int quedan;

  @override
  Widget build(BuildContext context) {
    final interior = w * .84;
    final ladoQr = h < 470 ? math.min(w * .46, h - 250) : math.min(w * .50, h - 320);
    final tamLeyenda = h < 430 ? 10.0 : _c(10, w * .043, 13);
    final tamFranja = _c(7.5, w * .036, 12);
    final celular = ficha?.celular;
    return _Cara(
      child: Stack(
        children: [
          Padding(
            padding: EdgeInsets.fromLTRB(w * .08, w * .06, w * .08, w * .25),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                Image.asset(_logo, width: interior * .76, fit: BoxFit.contain),
                Text.rich(
                  const TextSpan(
                    children: [
                      TextSpan(text: 'La persona portadora de esta credencial es empleado(a) de '),
                      TextSpan(text: 'GEMMATEX TEXBOL S.R.L.', style: TextStyle(fontWeight: FontWeight.w900)),
                      TextSpan(text: '\nEl uso indebido está penado por ley.'),
                    ],
                  ),
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: tamLeyenda, fontWeight: FontWeight.w700, color: _azul, height: 1.45),
                ),
                Container(
                  width: double.infinity,
                  padding: EdgeInsets.symmetric(vertical: h * .022),
                  decoration: const BoxDecoration(border: Border.symmetric(horizontal: BorderSide(color: _lineaSuave))),
                  child: IntrinsicHeight(
                    child: Row(
                      children: [
                        Expanded(child: _Dato(etiqueta: 'CI', valor: ficha?.ci ?? '—', w: w)),
                        const VerticalDivider(width: 1, thickness: 1, color: _lineaSuave),
                        Expanded(child: _Dato(etiqueta: 'Celular', valor: celular == null ? '—' : _celular(celular), w: w)),
                      ],
                    ),
                  ),
                ),
                _CajaQr(lado: ladoQr, token: token, vigente: vigente),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(3),
                          child: SizedBox(
                            width: 60,
                            height: 6,
                            child: ColoredBox(
                              color: AppColors.blueBg,
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: AnimatedContainer(
                                  duration: const Duration(seconds: 1),
                                  curve: Curves.linear,
                                  width: 60 * quedan / _renovarCada,
                                  color: _azul,
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text.rich(
                          TextSpan(
                            children: [
                              const TextSpan(text: 'Se renueva en '),
                              TextSpan(text: '$quedan', style: const TextStyle(fontWeight: FontWeight.w900, fontFeatures: AppText.tabular)),
                              const TextSpan(text: ' s'),
                            ],
                          ),
                          style: TextStyle(fontSize: _c(11, w * .048, 13), fontWeight: FontWeight.w800, color: AppColors.ink2),
                        ),
                      ],
                    ),
                    if (sinConexion) ...[
                      const SizedBox(height: 4),
                      const Text(
                        'Sin conexión · el código puede no ser aceptado',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.oraInk),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: h * .07,
            child: Container(
              color: _azul,
              padding: EdgeInsets.symmetric(vertical: h * .026, horizontal: 6),
              alignment: Alignment.center,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  'CREDENCIAL PERSONAL E INTRANSFERIBLE',
                  maxLines: 1,
                  style: TextStyle(fontSize: tamFranja, fontWeight: FontWeight.w900, color: Colors.white, letterSpacing: tamFranja * .03),
                ),
              ),
            ),
          ),
          Positioned.fill(child: IgnorePointer(child: CustomPaint(painter: _Brillo(rx: rx, ry: ry, tornasol: false)))),
        ],
      ),
    );
  }
}

class _Dato extends StatelessWidget {
  const _Dato({required this.etiqueta, required this.valor, required this.w});
  final String etiqueta, valor;
  final double w;
  @override
  Widget build(BuildContext context) {
    final tamEtiqueta = _c(8, w * .032, 10.5);
    return Column(
      children: [
        Text(
          etiqueta.toUpperCase(),
          style: TextStyle(fontSize: tamEtiqueta, fontWeight: FontWeight.w900, color: AppColors.mute, letterSpacing: tamEtiqueta * .08),
        ),
        const SizedBox(height: 1),
        Text(valor, textAlign: TextAlign.center, style: AppText.num(_c(11, w * .046, 15), FontWeight.w900)),
      ],
    );
  }
}

/// El QR del reverso. Sin codigo todavia: la caja vacia con "Cargando"; con la
/// credencial suspendida no hay QR.
class _CajaQr extends StatelessWidget {
  const _CajaQr({required this.lado, required this.token, required this.vigente});
  final double lado;
  final String? token;
  final bool vigente;
  @override
  Widget build(BuildContext context) {
    final t = token;
    return Container(
      width: lado,
      height: lado,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(22), border: Border.all(color: AppColors.line)),
      child: !vigente
          ? const Center(
              child: Text('Credencial\nsuspendida', textAlign: TextAlign.center, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: _rojo)),
            )
          : t == null
          ? const Center(
              child: Text('Pidiendo\nel código…', textAlign: TextAlign.center, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute)),
            )
          : Semantics(
              label: 'Código QR de la credencial',
              child: QrImageView(
                data: t,
                version: QrVersions.auto,
                padding: EdgeInsets.zero,
                eyeStyle: const QrEyeStyle(eyeShape: QrEyeShape.square, color: AppColors.ink),
                dataModuleStyle: const QrDataModuleStyle(dataModuleShape: QrDataModuleShape.square, color: AppColors.ink),
              ),
            ),
    );
  }
}

/// "Vigente" parpadea: opacidad 1 → 0,25 → 1 en 1,4 s. Con "reducir movimiento", quieto.
class _Parpadeo extends StatelessWidget {
  const _Parpadeo({required this.controlador, required this.activo, required this.child});
  final AnimationController controlador;
  final bool activo;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    if (!activo) return child;
    return FadeTransition(
      opacity: Tween<double>(begin: 1, end: .25).animate(CurvedAnimation(parent: controlador, curve: Curves.easeInOut)),
      child: child,
    );
  }
}

class _BotonCerrar extends StatelessWidget {
  const _BotonCerrar({required this.alTocar});
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: 'Cerrar',
    child: Material(
      color: const Color(0xCCFFFFFF),
      shape: const CircleBorder(),
      elevation: 0,
      shadowColor: Colors.transparent,
      child: InkWell(
        onTap: alTocar,
        customBorder: const CircleBorder(),
        child: Container(
          width: 42,
          height: 42,
          decoration: const BoxDecoration(shape: BoxShape.circle, boxShadow: [BoxShadow(color: Color(0x1F142850), offset: Offset(0, 2), blurRadius: 8)]),
          child: const Icon(Icons.close_rounded, size: 22, color: AppColors.ink),
        ),
      ),
    ),
  );
}

class _BotonPildora extends StatelessWidget {
  const _BotonPildora({required this.icono, required this.texto, required this.alto, required this.alTocar});
  final IconData icono;
  final String texto;
  final double alto;
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: texto,
    child: Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(alto / 2),
        boxShadow: const [BoxShadow(color: Color(0x1F142850), offset: Offset(0, 2), blurRadius: 8)],
      ),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(alto / 2),
        child: InkWell(
          onTap: alTocar,
          borderRadius: BorderRadius.circular(alto / 2),
          child: Container(
            height: alto,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(icono, size: 17, color: AppColors.ink),
                const SizedBox(width: 5),
                Text(texto, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: AppColors.ink)),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

/// El brillo tornasol (rosa → celeste → amarillo al 20 %, color dodge) y el
/// reflejo blanco (soft light): los dos se corren con la inclinacion.
class _Brillo extends CustomPainter {
  const _Brillo({required this.rx, required this.ry, required this.tornasol});
  final double rx, ry;
  final bool tornasol;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    if (tornasol) {
      final px = (50 + ry * 3) / 100;
      final py = (50 - rx * 3) / 100;
      final grande = Rect.fromLTWH(-1.5 * size.width * px, -1.5 * size.height * py, size.width * 2.5, size.height * 2.5);
      canvas.saveLayer(rect, Paint()..blendMode = BlendMode.colorDodge..color = const Color(0x33FFFFFF));
      canvas.drawRect(
        rect,
        Paint()
          ..shader = const LinearGradient(
            begin: Alignment(-.906, -.423),
            end: Alignment(.906, .423),
            colors: [Color(0x00FFFFFF), Color(0x8CFF78C8), Color(0x9978DCFF), Color(0x80FFF078), Color(0x00FFFFFF)],
            stops: [.25, .40, .50, .60, .75],
          ).createShader(grande),
      );
      canvas.restore();
    }
    final gx = (50 + ry * 2.2) / 100;
    final gy = (50 - rx * 2.2) / 100;
    canvas.saveLayer(rect, Paint()..blendMode = BlendMode.softLight);
    canvas.drawRect(
      rect,
      Paint()
        ..shader = RadialGradient(
          center: Alignment(gx * 2 - 1, gy * 2 - 1),
          radius: .9,
          colors: const [Color(0xA6FFFFFF), Color(0x00FFFFFF)],
          stops: const [0, .45],
        ).createShader(rect),
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _Brillo old) => old.rx != rx || old.ry != ry || old.tornasol != tornasol;
}

/// La elipse borrosa bajo la tarjeta.
class _SombraPiso extends CustomPainter {
  const _SombraPiso();
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawOval(Offset.zero & size, Paint()..color = _sombraSuelo..maskFilter = const MaskFilter.blur(BlurStyle.normal, 5));
  }

  @override
  bool shouldRepaint(covariant _SombraPiso old) => false;
}

/// La silueta de persona cuando no hay foto (la del prototipo, 200×260, pegada abajo).
class _Silueta extends StatelessWidget {
  const _Silueta();
  @override
  Widget build(BuildContext context) => const CustomPaint(painter: _SiluetaPainter(), size: Size.infinite);
}

class _SiluetaPainter extends CustomPainter {
  const _SiluetaPainter();
  @override
  void paint(Canvas canvas, Size size) {
    final s = size.height * .9 / 260;
    final x0 = (size.width - 200 * s) / 2;
    final y0 = size.height - 260 * s;
    final p = Path()
      ..moveTo(100, 30)
      ..relativeCubicTo(24, 0, 40, 19, 40, 44)
      ..relativeCubicTo(0, 20, -10, 36, -24, 43)
      ..relativeLineTo(0, 14)
      ..relativeCubicTo(40, 6, 70, 30, 76, 70)
      ..relativeLineTo(4, 59)
      ..lineTo(4, 260)
      ..relativeLineTo(4, -59)
      ..relativeCubicTo(6, -40, 36, -64, 76, -70)
      ..relativeLineTo(0, -14)
      ..relativeCubicTo(-14, -7, -24, -23, -24, -43)
      ..relativeCubicTo(0, -25, 16, -44, 40, -44)
      ..close();
    final m = Matrix4.identity()
      ..multiply(Matrix4.translationValues(x0, y0, 0))
      ..multiply(Matrix4.diagonal3Values(s, s, 1));
    final figura = p.transform(m.storage);
    canvas.drawPath(
      figura,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFFC9DAF8), Color(0xFFA9C2EE)],
        ).createShader(figura.getBounds()),
    );
  }

  @override
  bool shouldRepaint(covariant _SiluetaPainter old) => false;
}
