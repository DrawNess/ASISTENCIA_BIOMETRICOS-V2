import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../app/theme.dart';

/// Las animaciones chicas de la seccion 10 del brief: numeros que suben,
/// la entrada suave de cada seccion y el anillo de progreso de la jornada.
/// Todas respetan "reducir movimiento" del sistema.

/// Un numero que cuenta de 0 al valor en 1,1 s con ease-out cubico, la
/// primera vez que aparece. `formato` escribe el numero (p. ej. "12,5").
class ContadorNumero extends StatelessWidget {
  const ContadorNumero(this.hasta, {super.key, required this.estilo, this.formato, this.sufijo = ''});
  final num hasta;
  final TextStyle estilo;
  final String Function(num)? formato;
  final String sufijo;

  String _texto(num v) => (formato ?? (n) => n.round().toString())(v) + sufijo;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context) || hasta == 0) return Text(_texto(hasta), style: estilo);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: hasta.toDouble()),
      duration: const Duration(milliseconds: 1100),
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => Text(_texto(v), style: estilo),
    );
  }
}

/// La hora de llegada: solo los minutos cuentan (08:00 → 08:52).
class ContadorHora extends StatelessWidget {
  const ContadorHora(this.hhmm, {super.key, required this.estilo});
  final String hhmm;
  final TextStyle estilo;

  @override
  Widget build(BuildContext context) {
    final p = hhmm.split(':');
    final m = p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0;
    if (MediaQuery.disableAnimationsOf(context) || m == 0) return Text(hhmm, style: estilo);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: m.toDouble()),
      duration: const Duration(milliseconds: 1100),
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => Text('${p[0]}:${v.round().toString().padLeft(2, '0')}', style: estilo),
    );
  }
}

/// Entrada suave: la seccion aparece subiendo 8 px con fundido (0,5 s, curva
/// con resorte), escalonada 60 ms por indice hasta 300 ms.
class EntradaSuave extends StatefulWidget {
  const EntradaSuave({super.key, required this.indice, required this.child});
  final int indice;
  final Widget child;
  @override
  State<EntradaSuave> createState() => _EntradaSuaveState();
}

class _EntradaSuaveState extends State<EntradaSuave> {
  bool _visible = false;

  @override
  void initState() {
    super.initState();
    Future.delayed(Duration(milliseconds: (widget.indice * 60).clamp(0, 300)), () {
      if (mounted) setState(() => _visible = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return widget.child;
    return TweenAnimationBuilder<double>(
      tween: Tween(end: _visible ? 1 : 0),
      duration: const Duration(milliseconds: 500),
      curve: AppCurves.spring,
      builder: (_, v, child) => Opacity(
        opacity: v.clamp(0.0, 1.0),
        child: Transform.translate(offset: Offset(0, 8 * (1 - v)), child: child),
      ),
      child: widget.child,
    );
  }
}

/// `.jr svg`: anillo de 20 con trazo 3, azul sobre gris al 12 %.
class AnilloProgreso extends StatelessWidget {
  const AnilloProgreso(this.valor, {super.key, this.tam = 20, this.trazo = 3, this.color = AppColors.blue});
  final double valor;
  final double tam;
  final double trazo;
  final Color color;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: tam,
    height: tam,
    child: CustomPaint(painter: _AnilloPainter(valor.clamp(0.0, 1.0), trazo, color)),
  );
}

class _AnilloPainter extends CustomPainter {
  _AnilloPainter(this.valor, this.trazo, this.color);
  final double valor;
  final double trazo;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final r = (size.shortestSide - trazo) / 2;
    final c = Offset(size.width / 2, size.height / 2);
    canvas.drawCircle(c, r, Paint()..color = AppColors.ink.withValues(alpha: .12)..style = PaintingStyle.stroke..strokeWidth = trazo);
    if (valor > 0) {
      canvas.drawArc(
        Rect.fromCircle(center: c, radius: r),
        -math.pi / 2,
        2 * math.pi * valor,
        false,
        Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = trazo..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _AnilloPainter old) => old.valor != valor || old.color != color;
}
