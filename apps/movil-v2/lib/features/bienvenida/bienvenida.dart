import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:local_auth/local_auth.dart';

import '../../app/theme.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';

/// La puerta de entrada (brief 7.0a y 7.0). Con la sesión guardada, al abrir
/// la app (o al volver después de 5 minutos en segundo plano) se pide la
/// huella, si la preferencia está prendida; después viene el saludo del día
/// y recién la app. Al entrar con la contraseña va directo al saludo.
///
/// Mientras la tapa está puesta, la app de abajo no anima (TickerMode): así
/// el Inicio aparece con su entrada suave y sus números que suben recién
/// cuando se ve.
class PuertaDeEntrada extends ConsumerStatefulWidget {
  const PuertaDeEntrada({super.key, required this.child});
  final Widget child;
  @override
  ConsumerState<PuertaDeEntrada> createState() => _PuertaDeEntradaState();
}

enum _Etapa { bloqueo, saludo, lista }

/// Cuánto puede estar la app en segundo plano sin volver a pedir la huella.
const _enSegundoPlano = Duration(minutes: 5);

/// Se prende después del primer ingreso con contraseña: el cascarón pregunta
/// "¿Quieres entrar con tu huella la próxima vez?" (ver [preguntarHuella]).
final preguntarHuellaProvider = NotifierProvider<_Bandera, bool>(_Bandera.new);

class _Bandera extends Notifier<bool> {
  @override
  bool build() => false;
  void set(bool v) => state = v;
}

class _PuertaDeEntradaState extends ConsumerState<PuertaDeEntrada> {
  _Etapa? _etapa;
  DateTime? _pausadoEn;
  bool _recienEntro = false;
  late final AppLifecycleListener _ciclo;

  @override
  void initState() {
    super.initState();
    _ciclo = AppLifecycleListener(
      onHide: () => _pausadoEn ??= DateTime.now(),
      onPause: () => _pausadoEn ??= DateTime.now(),
      onResume: _alVolver,
    );
  }

  @override
  void dispose() {
    _ciclo.dispose();
    super.dispose();
  }

  void _alVolver() {
    final en = _pausadoEn;
    _pausadoEn = null;
    if (en == null || DateTime.now().difference(en) < _enSegundoPlano) return;
    final s = ref.read(sesionProvider);
    final p = ref.read(preferenciasProvider);
    if (s.conectado && p.huellaAlEntrar && _etapa == _Etapa.lista) setState(() => _etapa = _Etapa.bloqueo);
  }

  Future<void> _usarClave() async {
    setState(() => _etapa = _Etapa.lista);
    await ref.read(sesionProvider.notifier).salir();
  }

  void _terminarSaludo() {
    setState(() => _etapa = _Etapa.lista);
    if (_recienEntro) {
      _recienEntro = false;
      if (!ref.read(preferenciasProvider).huellaPreguntada) ref.read(preguntarHuellaProvider.notifier).set(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final prefs = ref.watch(preferenciasProvider);
    final sesion = ref.watch(sesionProvider);
    ref.listen(sesionProvider.select((s) => (iniciando: s.iniciando, conectado: s.conectado)), (prev, next) {
      if (prev == null) return;
      // Entró con la contraseña: el saludo, sin pedir la huella.
      if (!prev.iniciando && !prev.conectado && next.conectado) {
        _recienEntro = true;
        setState(() => _etapa = _Etapa.saludo);
      }
      // Cerró sesión (o venció): el inicio de sesión va sin tapa.
      if (prev.conectado && !next.conectado) setState(() => _etapa = _Etapa.lista);
    });
    if (_etapa == null) {
      if (!prefs.cargadas || sesion.iniciando) {
        return const Material(
          color: AppColors.surface,
          child: Center(child: Image(image: AssetImage('assets/img/logo_gemmatex.png'), height: 38)),
        );
      }
      _etapa = !sesion.conectado ? _Etapa.lista : (prefs.huellaAlEntrar ? _Etapa.bloqueo : _Etapa.saludo);
    }
    final etapa = _etapa!;
    return Stack(
      fit: StackFit.expand,
      children: [
        TickerMode(enabled: etapa == _Etapa.lista, child: widget.child),
        if (etapa == _Etapa.bloqueo)
          PantallaDesbloqueo(alDesbloquear: () => setState(() => _etapa = _Etapa.saludo), alUsarClave: _usarClave),
        if (etapa == _Etapa.saludo) PantallaSaludo(alTerminar: _terminarSaludo),
      ],
    );
  }
}

/// Después del primer ingreso: "¿Quieres entrar con tu huella la próxima vez?".
/// Solo si el celular tiene huella, rostro, PIN o patrón.
Future<void> preguntarHuella(BuildContext context, WidgetRef ref) async {
  final prefs = ref.read(preferenciasProvider.notifier);
  var puede = false;
  try {
    puede = await LocalAuthentication().isDeviceSupported();
  } catch (_) {}
  if (!puede) {
    await prefs.fijar(huellaPreguntada: true, huellaAlEntrar: false);
    return;
  }
  if (!context.mounted) return;
  final si = await mostrarHoja<bool>(
    context,
    titulo: 'Entrar con tu huella',
    constructor: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Row(
          children: [
            Icon(Icons.fingerprint_rounded, size: 40, color: AppColors.blue),
            SizedBox(width: 12),
            Expanded(
              child: Text(
                'La próxima vez la app se abre con tu huella o tu rostro, sin escribir la contraseña. Si el celular no tiene huella, usa su PIN o patrón.',
                style: TextStyle(fontSize: 14, height: 1.45, color: AppColors.ink2),
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Boton('Sí, usar mi huella', primario: true, alto: 50, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(true)),
        const SizedBox(height: 8),
        Boton('Ahora no', alto: 44, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(false)),
      ],
    ),
  );
  await prefs.fijar(huellaPreguntada: true, huellaAlEntrar: si ?? true);
}

// ---------------------------------------------------------------- desbloqueo

/// `.lockx` (7.0a): fondo blanco → sky, logo arriba, avatar de 76, nombre y
/// código, botón redondo de 88 con un aro que late, y "Usar contraseña" abajo.
/// Al abrirse lanza solo el diálogo de huella (o PIN / patrón del celular).
class PantallaDesbloqueo extends ConsumerStatefulWidget {
  const PantallaDesbloqueo({super.key, required this.alDesbloquear, required this.alUsarClave});
  final VoidCallback alDesbloquear;
  final VoidCallback alUsarClave;
  @override
  ConsumerState<PantallaDesbloqueo> createState() => _PantallaDesbloqueoState();
}

class _PantallaDesbloqueoState extends ConsumerState<PantallaDesbloqueo> with SingleTickerProviderStateMixin {
  late final AnimationController _aro = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800))..repeat();
  bool _ok = false;
  bool _pidiendo = false;
  bool _saliendo = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _pedir());
  }

  @override
  void dispose() {
    _aro.dispose();
    super.dispose();
  }

  Future<void> _pedir() async {
    if (_pidiendo || _ok) return;
    _pidiendo = true;
    try {
      final auth = LocalAuthentication();
      if (!await auth.isDeviceSupported()) {
        _listo();
        return;
      }
      final ok = await auth.authenticate(
        localizedReason: 'Entra a Gemmatex Asistencia',
        options: const AuthenticationOptions(biometricOnly: false, stickyAuth: true),
      );
      if (ok) _listo();
    } catch (_) {
      // El celular no pudo (sin pantalla de bloqueo, emulador...): deja pasar.
      _listo();
    } finally {
      _pidiendo = false;
    }
  }

  /// El botón se vuelve verde con ✓ y "Listo" (550 ms), se desvanece (300 ms) y sigue el saludo.
  void _listo() {
    if (!mounted || _ok) return;
    setState(() => _ok = true);
    final reducir = MediaQuery.disableAnimationsOf(context);
    Future.delayed(Duration(milliseconds: reducir ? 150 : 550), () {
      if (!mounted) return;
      setState(() => _saliendo = true);
      Future.delayed(Duration(milliseconds: reducir ? 100 : 300), () {
        if (mounted) widget.alDesbloquear();
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final ficha = ref.watch(miFichaProvider).value;
    final api = ref.watch(apiProvider);
    final nombre = ficha?.nombre ?? u?.nombre ?? '';
    final codigo = ficha?.pin.padLeft(4, '0');
    final ancho = MediaQuery.sizeOf(context).width;
    final reducir = MediaQuery.disableAnimationsOf(context);
    return AnimatedOpacity(
      opacity: _saliendo ? 0 : 1,
      duration: Duration(milliseconds: reducir ? 100 : 300),
      child: Material(
        color: Colors.transparent,
        child: Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Colors.white, Color(0xFFF4F8FF), AppColors.sky],
              stops: [0, .6, 1],
            ),
          ),
          child: SafeArea(
            child: Stack(
              children: [
                Positioned(
                  top: 56,
                  left: 0,
                  right: 0,
                  child: Center(child: Image.asset('assets/img/logo_gemmatex.png', height: 36, fit: BoxFit.contain)),
                ),
                Center(
                  child: Transform.translate(
                    offset: Offset(0, -ancho * .06),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        InitialsAvatar(nombre, tam: 76, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
                        const SizedBox(height: 10),
                        Text(nombre, textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
                        const SizedBox(height: 4),
                        Text(codigo != null ? 'Código $codigo' : ' ', style: AppText.num(13, FontWeight.w700, color: AppColors.mute)),
                        const SizedBox(height: 40),
                        _BotonHuella(ok: _ok, aro: _aro, reducir: reducir, alTocar: _pedir),
                        const SizedBox(height: 14),
                        Text(
                          _ok ? 'Listo' : 'Toca para entrar con tu huella',
                          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppColors.ink2),
                        ),
                      ],
                    ),
                  ),
                ),
                Positioned(
                  bottom: 40,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: TextButton(
                      onPressed: _ok ? null : widget.alUsarClave,
                      child: const Text('Usar contraseña', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: AppColors.blue)),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// `.lk-fp`: círculo de 88 en `blueBg` con la huella de 40; el aro late 1,8 s
/// (escala 0,9 → 1,25 y se apaga). Al aceptar: verde con ✓.
class _BotonHuella extends StatelessWidget {
  const _BotonHuella({required this.ok, required this.aro, required this.reducir, required this.alTocar});
  final bool ok;
  final Animation<double> aro;
  final bool reducir;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: 104,
    height: 104,
    child: Stack(
      alignment: Alignment.center,
      children: [
        if (!ok && !reducir)
          AnimatedBuilder(
            animation: aro,
            builder: (_, _) {
              final t = Curves.easeOut.transform(aro.value);
              return Transform.scale(
                scale: .9 + .35 * t,
                child: Opacity(
                  opacity: 1 - t,
                  child: Container(
                    width: 104,
                    height: 104,
                    decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: AppColors.blue.withValues(alpha: .25), width: 2)),
                  ),
                ),
              );
            },
          ),
        Semantics(
          button: true,
          label: ok ? 'Listo' : 'Desbloquear con huella',
          child: Material(
            color: Colors.transparent,
            shape: const CircleBorder(),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: ok ? null : alTocar,
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 300),
                width: 88,
                height: 88,
                decoration: BoxDecoration(color: ok ? AppColors.grn : AppColors.blueBg, shape: BoxShape.circle),
                child: Icon(ok ? Icons.check_rounded : Icons.fingerprint_rounded, size: 40, color: ok ? Colors.white : AppColors.blue),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

// ---------------------------------------------------------------- saludo

/// `.splash.sp-final` (7.0): logo arriba, fecha, reloj grande, "Buenas tardes,
/// Nombre" y la frase con lo importante del día; abajo, tres olas de agua.
/// Entra "de un salto" (950 ms), se queda 3,8 s y sale con un "pum" (400 ms);
/// tocar en cualquier parte adelanta la salida.
class PantallaSaludo extends ConsumerStatefulWidget {
  const PantallaSaludo({super.key, required this.alTerminar});
  final VoidCallback alTerminar;
  @override
  ConsumerState<PantallaSaludo> createState() => _PantallaSaludoState();
}

class _PantallaSaludoState extends ConsumerState<PantallaSaludo> with TickerProviderStateMixin {
  late final AnimationController _entrada = AnimationController(vsync: this, duration: const Duration(milliseconds: 950));
  late final AnimationController _agua = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200));
  late final AnimationController _logo = AnimationController(vsync: this, duration: const Duration(milliseconds: 500));
  late final AnimationController _toca = AnimationController(vsync: this, duration: const Duration(milliseconds: 400));
  late final AnimationController _salida = AnimationController(vsync: this, duration: const Duration(milliseconds: 450));
  late final AnimationController _olas = AnimationController(vsync: this, duration: const Duration(seconds: 63))..repeat();
  final _timers = <Timer>[];
  DateTime _ahora = DateTime.now();
  bool _saliendo = false;
  bool _arranco = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_arranco) return;
    _arranco = true;
    final reducir = MediaQuery.disableAnimationsOf(context);
    if (reducir) {
      _entrada.duration = const Duration(milliseconds: 250);
      _salida.duration = const Duration(milliseconds: 300);
      _entrada.forward();
      _logo.forward();
      _toca.forward();
      _olas.stop();
    } else {
      _timers.add(Timer(const Duration(milliseconds: 100), () {
        _entrada.forward();
        _agua.forward();
      }));
      _timers.add(Timer(const Duration(milliseconds: 150), _logo.forward));
      _timers.add(Timer(const Duration(milliseconds: 1200), _toca.forward));
    }
    _timers.add(Timer(Duration(milliseconds: reducir ? 1800 : 3800), _salir));
    _timers.add(Timer.periodic(const Duration(seconds: 1), (_) => setState(() => _ahora = DateTime.now())));
  }

  @override
  void dispose() {
    for (final t in _timers) {
      t.cancel();
    }
    for (final c in [_entrada, _agua, _logo, _toca, _salida, _olas]) {
      c.dispose();
    }
    super.dispose();
  }

  void _salir() {
    if (_saliendo) return;
    _saliendo = true;
    _salida.forward().whenComplete(() {
      if (mounted) widget.alTerminar();
    });
  }

  /// `spJump`: 0 % abajo 90 px y escala 0,55; 50 % arriba 22 px y 1,07; 72 % abajo 6 px
  /// y 0,97; 88 % arriba 3 px y 1,01; 100 % en su sitio. Devuelve (dy, escala, opacidad).
  static (double, double, double) _salto(double t) {
    const k = [(0.0, 90.0, .55, 0.0), (.5, -22.0, 1.07, 1.0), (.72, 6.0, .97, 1.0), (.88, -3.0, 1.01, 1.0), (1.0, 0.0, 1.0, 1.0)];
    const curva = Cubic(.3, 1.35, .5, 1);
    for (var i = 1; i < k.length; i++) {
      if (t <= k[i].$1) {
        final e = curva.transform(((t - k[i - 1].$1) / (k[i].$1 - k[i - 1].$1)).clamp(0.0, 1.0));
        double l(double a, double b) => a + (b - a) * e;
        return (l(k[i - 1].$2, k[i].$2), l(k[i - 1].$3, k[i].$3), l(k[i - 1].$4, k[i].$4).clamp(0.0, 1.0));
      }
    }
    return (0, 1, 1);
  }

  /// `spPop`: crece a 1,16 (35 %) y se encoge a 0,15 mientras se desvanece. Devuelve (escala, opacidad).
  static (double, double) _pum(double t) {
    final e = const Cubic(.5, 0, .7, .3).transform(t);
    if (e < .35) return (1 + .16 * (e / .35), 1);
    final k = (e - .35) / .65;
    return (1.16 - 1.01 * k, 1 - k);
  }

  List<InlineSpan> _frase(MiDia? md, int bandeja) {
    TextSpan b(String t) => TextSpan(text: t, style: const TextStyle(color: AppColors.blue, fontWeight: FontWeight.w900));
    if (md == null) return const [];
    if (!md.vinculado) return const [TextSpan(text: 'Tu cuenta todavía no tiene ficha de empleado.')];
    final aprobar = bandeja > 0 ? [const TextSpan(text: 'Tienes '), b('$bandeja ${bandeja == 1 ? 'solicitud' : 'solicitudes'}'), const TextSpan(text: ' por aprobar')] : <InlineSpan>[];
    if (!md.laborable) {
      return [const TextSpan(text: 'Hoy no tienes turno.'), if (aprobar.isNotEmpty) ...[const TextSpan(text: ' '), ...aprobar, const TextSpan(text: '.')]];
    }
    final llegada = md.llegada;
    final entrada = md.entradaEsperada;
    final salida = md.salidaEsperada;
    return [
      if (llegada != null) ...[const TextSpan(text: 'Llegaste a las '), b(llegada), const TextSpan(text: '. ')]
      else if (entrada != null) ...[const TextSpan(text: 'Tu entrada es a las '), b(entrada), const TextSpan(text: '. ')],
      if (aprobar.isNotEmpty) ...[
        ...aprobar,
        if (salida != null) ...[const TextSpan(text: ' y tu salida es a las '), b(salida)],
        const TextSpan(text: '.'),
      ] else if (salida != null) ...[const TextSpan(text: 'Tu salida es a las '), b(salida), const TextSpan(text: '.')],
    ];
  }

  @override
  Widget build(BuildContext context) {
    final reducir = MediaQuery.disableAnimationsOf(context);
    final tam = MediaQuery.sizeOf(context);
    final safe = MediaQuery.paddingOf(context);
    final tablet = tam.width >= 600;
    final u = ref.watch(usuarioProvider);
    final md = ref.watch(miDiaProvider).value;
    final hoy = ref.watch(hoyProvider).value ?? iso(_ahora);
    final bandeja = ref.watch(resumenAvisosProvider).value?.bandeja ?? 0;
    final hm = '${_ahora.hour.toString().padLeft(2, '0')}:${_ahora.minute.toString().padLeft(2, '0')}';
    final saludo = _ahora.hour < 12 ? 'Buenos días' : (_ahora.hour < 19 ? 'Buenas tardes' : 'Buenas noches');
    final frase = _frase(md, bandeja);
    final altoAgua = tam.height * (tablet ? .24 : .19);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _salir,
      child: AnimatedBuilder(
        animation: Listenable.merge([_entrada, _agua, _logo, _toca, _salida, _olas]),
        builder: (context, _) {
          final s = _salida.value;
          // spOut: el fondo aguanta hasta el 40 % y se apaga.
          final fondo = s < .4 ? 1.0 : 1 - (s - .4) / .6;
          double dy = 0, escala = 1, opacidad = _entrada.value;
          if (!reducir) {
            (dy, escala, opacidad) = _salto(_entrada.value);
            if (s > 0) {
              final (e2, o2) = _pum((s * 450 / 400).clamp(0.0, 1.0));
              escala = e2;
              opacidad = o2;
            }
          }
          final sube = const Cubic(.2, .8, .2, 1).transform(_agua.value);
          final aguaDy = reducir ? 0.0 : altoAgua * (1 - sube) + altoAgua * Curves.easeIn.transform(s);
          return Opacity(
            opacity: fondo.clamp(0.0, 1.0),
            child: Material(
              color: Colors.transparent,
              child: Container(
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [Colors.white, Color(0xFFF6F9FF), AppColors.sky],
                    stops: [0, .6, 1],
                  ),
                ),
                child: Stack(
                  children: [
                    if (!reducir)
                      Positioned(
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: altoAgua,
                        child: Transform.translate(
                          offset: Offset(0, aguaDy),
                          child: CustomPaint(painter: _OlasPainter(segundos: _olas.value * 63)),
                        ),
                      ),
                    Positioned(
                      top: 56 + safe.top,
                      left: 0,
                      right: 0,
                      child: Opacity(
                        opacity: _logo.value,
                        child: Center(child: Image.asset('assets/img/logo_gemmatex.png', height: 38, fit: BoxFit.contain)),
                      ),
                    ),
                    Center(
                      child: Transform.translate(
                        offset: Offset(0, -tam.width * .18 + dy),
                        child: Transform.scale(
                          scale: escala,
                          child: Opacity(
                            opacity: opacidad.clamp(0.0, 1.0),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 28),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(largaMayus(hoy), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.blue)),
                                  const SizedBox(height: 6),
                                  Text(hm, style: AppText.num(tablet ? 128 : 96, FontWeight.w300, height: 1, spacing: -(tablet ? 128 : 96) * .03)),
                                  const SizedBox(height: 12),
                                  Text.rich(
                                    TextSpan(
                                      children: [
                                        TextSpan(text: '$saludo, '),
                                        TextSpan(text: u?.primerNombre ?? '', style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
                                      ],
                                    ),
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600, color: AppColors.ink2),
                                  ),
                                  if (frase.isNotEmpty) ...[
                                    const SizedBox(height: 18),
                                    ConstrainedBox(
                                      constraints: BoxConstraints(maxWidth: tablet ? 420 : 300),
                                      child: Text.rich(
                                        TextSpan(children: frase),
                                        textAlign: TextAlign.center,
                                        style: TextStyle(fontSize: tablet ? 18 : 15.5, height: 1.5, fontWeight: FontWeight.w600, color: AppColors.ink2),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    Positioned(
                      bottom: 26 + safe.bottom,
                      left: 0,
                      right: 0,
                      child: Opacity(
                        opacity: (_toca.value * .9).clamp(0.0, 1.0),
                        child: Text(
                          'Toca para continuar',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: reducir ? AppColors.blue : Colors.white),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// `.sp-olas`: tres olas senoidales, una encima de otra. La de atrás
/// (#BFD4FB al 70 %, 24 px más arriba) avanza en 9 s; la del medio
/// (#2F6FDB al 55 %, 12 px más arriba) en 7 s al revés; la del frente (azul)
/// en 5 s. Cada una sube y baja 7 px para que se vea como agua.
class _OlasPainter extends CustomPainter {
  _OlasPainter({required this.segundos});
  final double segundos;

  static const _olas = [
    (color: Color(0xFFBFD4FB), alfa: .7, base: 26.0, amp: 18.0, lambda: .5, periodo: 9.0, sentido: -1.0, arriba: 24.0, bob: 4.2),
    (color: Color(0xFF2F6FDB), alfa: .55, base: 30.0, amp: 20.0, lambda: 1.0, periodo: 7.0, sentido: 1.0, arriba: 12.0, bob: 3.6),
    (color: AppColors.blue, alfa: 1.0, base: 34.0, amp: 18.0, lambda: 1.0, periodo: 5.0, sentido: -1.0, arriba: 0.0, bob: 3.0),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    for (final o in _olas) {
      final lambda = size.width * o.lambda;
      final bob = 3.5 * (1 - math.cos(math.pi * segundos / o.bob));
      final base = size.height * o.base / 100 - o.arriba + bob;
      final amp = size.height * o.amp / 100 / 2;
      final fase = o.sentido * segundos / o.periodo;
      final path = Path()..moveTo(0, size.height);
      for (var x = 0.0; x <= size.width + 4; x += 4) {
        path.lineTo(x, base + amp * math.sin(2 * math.pi * (x / lambda + fase)));
      }
      path
        ..lineTo(size.width, size.height)
        ..close();
      canvas.drawPath(path, Paint()..color = o.color.withValues(alpha: o.alfa));
    }
  }

  @override
  bool shouldRepaint(covariant _OlasPainter old) => old.segundos != segundos;
}
