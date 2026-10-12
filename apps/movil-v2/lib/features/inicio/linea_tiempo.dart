import 'package:flutter/material.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/utils/fechas.dart';

/// `.tl`: la linea de tiempo de 06 a 20 h. Barra gris de 10, tramos del turno
/// en amarillo, punto blanco con borde naranja en la llegada y linea azul en "ahora".
class LineaTiempo extends StatelessWidget {
  const LineaTiempo({super.key, required this.dia, required this.hoy});
  final DiaAsistencia dia;
  final String hoy;

  static const _desde = 6 * 60;
  static const _hasta = 20 * 60;

  double _x(int min) => ((min - _desde) / (_hasta - _desde)).clamp(0.0, 1.0);

  @override
  Widget build(BuildContext context) {
    final ahora = DateTime.now();
    final esHoy = dia.fecha == hoy;
    final minAhora = ahora.hour * 60 + ahora.minute;
    final llegada = dia.llegada;
    return Semantics(
      label: 'Turno ${dia.turnoTexto ?? ''}${llegada != null ? '; llegaste $llegada' : ''}',
      child: SizedBox(
        height: 44,
        child: LayoutBuilder(
          builder: (context, c) {
            final w = c.maxWidth;
            return Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned(
                  left: 0,
                  right: 0,
                  top: 16,
                  height: 10,
                  child: DecoratedBox(decoration: BoxDecoration(color: AppColors.ink.withValues(alpha: .08), borderRadius: BorderRadius.circular(5))),
                ),
                for (final t in dia.tramos)
                  Positioned(
                    left: _x(t.$1) * w,
                    width: (_x(t.$2) - _x(t.$1)) * w,
                    top: 16,
                    height: 10,
                    child: DecoratedBox(decoration: BoxDecoration(color: AppColors.yel, borderRadius: BorderRadius.circular(5))),
                  ),
                if (llegada != null)
                  Positioned(
                    left: _x(minutosDe(llegada)) * w - 8,
                    top: 13,
                    child: Container(
                      width: 16,
                      height: 16,
                      decoration: BoxDecoration(color: AppColors.surface, shape: BoxShape.circle, border: Border.all(color: AppColors.ora, width: 3)),
                    ),
                  ),
                if (esHoy && minAhora >= _desde && minAhora <= _hasta)
                  Positioned(left: _x(minAhora) * w - 1, top: 8, child: Container(width: 2, height: 26, color: AppColors.blue)),
                Positioned(
                  left: 0,
                  right: 0,
                  top: 32,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      for (final h in ['06', '09', '12', '15', '18', '20'])
                        Text(h, style: AppText.num(11, FontWeight.w700, color: AppColors.mute)),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
