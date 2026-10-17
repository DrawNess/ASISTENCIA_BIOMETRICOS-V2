import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';

/// Si la hoja de Marcar esta abierta: la gota viaja al centro y el boton pasa a azul.
class EstadoMarcando extends Notifier<bool> {
  @override
  bool build() => false;
  void set(bool v) => state = v;
}

final marcandoProvider = NotifierProvider<EstadoMarcando, bool>(EstadoMarcando.new);

/// Las 5 posiciones de la barra: Inicio, Anuncios, Marcar, Agenda, Registro.
const posicionesNav = [
  (ruta: '/inicio', etiqueta: 'Inicio', icono: Icons.home_outlined),
  (ruta: '/anuncios', etiqueta: 'Anuncios', icono: Icons.campaign_outlined),
  (ruta: '', etiqueta: 'Marcar', icono: Icons.access_time_rounded),
  (ruta: '/agenda', etiqueta: 'Agenda', icono: Icons.calendar_today_outlined),
  (ruta: '/registro', etiqueta: 'Registro', icono: Icons.check_box_outlined),
];

/// La barra inferior "Agua + Marcar" (seccion 6 del brief; `.tabs` del prototipo).
///
/// Contenedor de 88 + safe area. Barra azul de 62 pegada abajo. Una gota de 50
/// que sobresale por arriba (top 4) sigue la posicion activa con curva spring
/// (550 ms); una estela de 34 (top 15) la sigue mas lento (900 ms, ease). El
/// boton Marcar en el centro respira, y al tocarlo la gota viaja al centro,
/// el boton pasa a azul y salen dos ondas.
class AguaNavBar extends ConsumerStatefulWidget {
  const AguaNavBar({super.key, required this.indice, required this.alElegir, required this.alMarcar, this.equipo = false});

  /// 0..4, o -1 si la pantalla no es una pestana (la gota se esconde).
  final int indice;
  final ValueChanged<int> alElegir;
  final VoidCallback alMarcar;

  /// Para RR.HH. el boton central es "Equipo" (icono de personas) y abre el horario de todos.
  final bool equipo;

  @override
  ConsumerState<AguaNavBar> createState() => _AguaNavBarState();
}

class _AguaNavBarState extends ConsumerState<AguaNavBar> with TickerProviderStateMixin {
  late final AnimationController _gota = AnimationController(vsync: this, duration: const Duration(milliseconds: 550));
  late final AnimationController _estela = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));
  late final AnimationController _respira = AnimationController(vsync: this, duration: const Duration(milliseconds: 2600))
    ..repeat();
  late final AnimationController _onda = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));

  double _gotaDesde = 0, _gotaHasta = 0, _estelaDesde = 0, _estelaHasta = 0;
  double _ultimaX = 0;
  double _velocidad = 0;

  int _objetivo(bool marcando) => marcando ? 2 : widget.indice;

  /// x relativa (0..1) de la posicion i: i * 0.2 + 0.1; fuera de pantalla si no hay pestana.
  double _xDe(int i) => i < 0 ? -0.3 : i * .2 + .1;

  @override
  void initState() {
    super.initState();
    final x = _xDe(_objetivo(false));
    _gotaDesde = _gotaHasta = _estelaDesde = _estelaHasta = x;
    _ultimaX = x;
    _gota.value = 1;
    _estela.value = 1;
    _gota.addListener(() {
      final x = _gotaX;
      _velocidad = x - _ultimaX;
      _ultimaX = x;
    });
  }

  @override
  void didUpdateWidget(covariant AguaNavBar old) {
    super.didUpdateWidget(old);
    if (old.indice != widget.indice) _mover(_objetivo(ref.read(marcandoProvider)));
  }

  void _mover(int i) {
    final x = _xDe(i);
    if (x == _gotaHasta) return;
    _gotaDesde = _gotaX;
    _gotaHasta = x;
    _estelaDesde = _estelaX;
    _estelaHasta = x;
    _gota.forward(from: 0);
    _estela.forward(from: 0);
  }

  double get _gotaX => _gotaDesde + (_gotaHasta - _gotaDesde) * AppCurves.spring.transform(_gota.value);
  double get _estelaX => _estelaDesde + (_estelaHasta - _estelaDesde) * AppCurves.ease.transform(_estela.value);

  @override
  void dispose() {
    _gota.dispose();
    _estela.dispose();
    _respira.dispose();
    _onda.dispose();
    super.dispose();
  }

  void _tocarMarcar() {
    _onda.forward(from: 0);
    widget.alMarcar();
  }

  @override
  Widget build(BuildContext context) {
    final marcando = ref.watch(marcandoProvider);
    ref.listen(marcandoProvider, (_, m) => _mover(_objetivo(m)));
    final reducir = MediaQuery.disableAnimationsOf(context);
    final safe = MediaQuery.paddingOf(context).bottom;
    final alto = 88.0 + safe;
    return SizedBox(
      height: alto,
      child: AnimatedBuilder(
        animation: Listenable.merge([_gota, _estela, _respira, _onda]),
        builder: (context, _) {
          final ancho = MediaQuery.sizeOf(context).width;
          return Stack(
            clipBehavior: Clip.none,
            children: [
              // Barra, estela y gota (el "goo")
              Positioned.fill(
                child: CustomPaint(
                  painter: _AguaPainter(
                    gotaX: _gotaX * ancho,
                    estelaX: _estelaX * ancho,
                    estiramiento: reducir ? 0 : (_velocidad * ancho).abs(),
                    safe: safe,
                  ),
                ),
              ),
              // Ondas al tocar Marcar
              if (_onda.isAnimating) ..._ondas(ancho),
              // Celdas
              Positioned(
                left: 0,
                right: 0,
                bottom: safe,
                height: 62,
                child: Row(
                  children: [
                    for (var i = 0; i < 5; i++)
                      Expanded(
                        child: i == 2
                            ? _celdaMarcar(marcando)
                            : _celda(i, activo: !marcando && widget.indice == i, reducir: reducir),
                      ),
                  ],
                ),
              ),
              // Boton Marcar
              Positioned(
                left: ancho / 2 - 25,
                top: 4,
                width: 50,
                height: 50,
                child: _fab(marcando, reducir),
              ),
            ],
          );
        },
      ),
    );
  }

  List<Widget> _ondas(double ancho) {
    final t = _onda.value;
    Widget onda(double retraso) {
      final k = ((t - retraso) / (1.1 / 1.3)).clamp(0.0, 1.0);
      if (t < retraso) return const SizedBox.shrink();
      final e = AppCurves.ease.transform(k);
      return Positioned(
        left: ancho / 2 - 25,
        top: 4,
        child: IgnorePointer(
          child: Transform.scale(
            scale: 1 + 2 * e,
            child: Opacity(
              opacity: .7 * (1 - e),
              child: Container(
                width: 50,
                height: 50,
                decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
              ),
            ),
          ),
        ),
      );
    }

    return [onda(0), onda(.2 / 1.3)];
  }

  Widget _celda(int i, {required bool activo, required bool reducir}) {
    final p = posicionesNav[i];
    return Semantics(
      button: true,
      selected: activo,
      label: p.etiqueta,
      child: InkWell(
        onTap: () => widget.alElegir(i),
        splashColor: Colors.white24,
        highlightColor: Colors.transparent,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            AnimatedContainer(
              duration: reducir ? Duration.zero : const Duration(milliseconds: 450),
              curve: AppCurves.spring,
              transform: Matrix4.identity()
                ..translateByDouble(0, activo ? -23 : 0, 0, 1)
                ..scaleByDouble(activo ? 1.08 : 1, activo ? 1.08 : 1, 1, 1),
              transformAlignment: Alignment.center,
              child: Icon(p.icono, size: 22, color: Colors.white.withValues(alpha: activo ? 1 : .7)),
            ),
            const SizedBox(height: 3),
            Text(
              p.etiqueta,
              style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: Colors.white.withValues(alpha: activo ? 1 : .7)),
            ),
          ],
        ),
      ),
    );
  }

  Widget _celdaMarcar(bool marcando) => Semantics(
    button: true,
    label: widget.equipo ? 'Equipo' : 'Marcar asistencia',
    child: InkWell(
      onTap: _tocarMarcar,
      splashColor: Colors.white24,
      highlightColor: Colors.transparent,
      child: Padding(
        padding: const EdgeInsets.only(bottom: 9),
        child: Align(
          alignment: Alignment.bottomCenter,
          child: Text(
            widget.equipo ? 'Equipo' : 'Marcar',
            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: Colors.white.withValues(alpha: marcando || widget.indice == 2 ? 1 : .75)),
          ),
        ),
      ),
    ),
  );

  Widget _fab(bool marcando, bool reducir) {
    // En Equipo (RR.HH.) el boton queda azul, como cuando se esta marcando.
    final activo = marcando || (widget.equipo && widget.indice == 2);
    final respira = activo || reducir ? 1.0 : 1 + .06 * (.5 - .5 * math.cos(_respira.value * 2 * math.pi));
    return Transform.scale(
      scale: respira,
      child: Semantics(
        button: true,
        label: widget.equipo ? 'Equipo' : 'Marcar asistencia',
        child: Material(
          color: Colors.transparent,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: _tocarMarcar,
            child: AnimatedContainer(
              duration: reducir ? Duration.zero : const Duration(milliseconds: 350),
              curve: AppCurves.ease,
              decoration: BoxDecoration(
                color: activo ? AppColors.blue : Colors.white,
                shape: BoxShape.circle,
                boxShadow: const [
                  BoxShadow(color: AppColors.blue, spreadRadius: 4),
                  BoxShadow(color: Color(0x590B4DB5), blurRadius: 18, offset: Offset(0, 8)),
                ],
              ),
              child: Icon(widget.equipo ? Icons.groups_rounded : Icons.access_time_rounded, size: 24, color: activo ? Colors.white : AppColors.blue),
            ),
          ),
        ),
      ),
    );
  }
}

/// Dibuja la barra azul, la estela y la gota, con un cuello curvo entre la
/// gota y la barra para que se vea liquida. Mientras se mueve, la gota se
/// estira en el sentido del movimiento.
class _AguaPainter extends CustomPainter {
  _AguaPainter({required this.gotaX, required this.estelaX, required this.estiramiento, required this.safe});
  final double gotaX;
  final double estelaX;
  final double estiramiento;
  final double safe;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()..color = AppColors.blue;
    final barraTop = size.height - 62 - safe;
    // Barra
    canvas.drawRect(Rect.fromLTWH(0, barraTop, size.width, 62 + safe), p);
    // Estela (34, top 15)
    canvas.drawCircle(Offset(estelaX, 15 + 17), 17, p);
    _cuello(canvas, estelaX, 17, 15 + 17, barraTop, 6, p);
    // Gota (50, top 4), estirada segun la velocidad
    final ancho = 1 + (estiramiento / 60).clamp(0.0, .6);
    canvas.save();
    canvas.translate(gotaX, 4 + 25);
    canvas.scale(ancho, 1 / math.sqrt(ancho));
    canvas.drawCircle(Offset.zero, 25, p);
    canvas.restore();
    _cuello(canvas, gotaX, 25 * ancho, 4 + 25, barraTop, 12, p);
  }

  /// Un cuello concavo a cada lado entre el circulo y la barra.
  void _cuello(Canvas canvas, double cx, double r, double cy, double barraTop, double k, Paint p) {
    // Donde el circulo cruza la linea de arriba de la barra
    final dy = barraTop - cy;
    if (dy.abs() >= r) return;
    final dx = math.sqrt(r * r - dy * dy);
    final path = Path()
      ..moveTo(cx - dx - k, barraTop)
      ..quadraticBezierTo(cx - dx, barraTop, cx - dx + k * .35, barraTop - k * .9)
      ..lineTo(cx + dx - k * .35, barraTop - k * .9)
      ..quadraticBezierTo(cx + dx, barraTop, cx + dx + k, barraTop)
      ..close();
    canvas.drawPath(path, p);
  }

  @override
  bool shouldRepaint(covariant _AguaPainter old) =>
      old.gotaX != gotaX || old.estelaX != estelaX || old.estiramiento != estiramiento || old.safe != safe;
}
