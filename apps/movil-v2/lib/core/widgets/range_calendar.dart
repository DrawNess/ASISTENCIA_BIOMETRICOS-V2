import 'package:flutter/material.dart';

import '../../app/theme.dart';
import '../utils/fechas.dart';
import 'widgets.dart';

/// `RangeCalendar` (seccion 7.9): resumen arriba, mes con flechas (de hoy
/// hasta 3 meses adelante), dias de 38 con inicio y fin azules y franja
/// `blueBg` entre medio. Primer toque: inicio; segundo: fin (si es anterior,
/// pasa a ser el inicio); tercero: reinicia. Lo usan las solicitudes (dias
/// habiles, sin fines de semana) y el evento de un anuncio (`permitirFinde`,
/// dias corridos).
class RangeCalendar extends StatefulWidget {
  const RangeCalendar({
    super.key,
    required this.hoy,
    required this.desde,
    required this.hasta,
    required this.alCambiar,
    this.minimo,
    this.maximo,
    this.unSoloDia = false,
    this.medioDia = false,
    this.mesesAdelante = 3,
    this.permitirFinde = false,
    this.cuentaHabiles = true,
    this.noLaborables,
    this.resumen,
  });

  /// YYYY-MM-DD en la zona de la empresa.
  final String hoy;
  final String? desde;
  final String? hasta;

  /// El primer dia elegible (vacaciones: la anticipacion; un permiso de dias pasados,
  /// hasta donde deja la regla, 2026-12-02); si no, hoy. Si es de un mes anterior, las
  /// flechas dejan ir hasta ese mes.
  final String? minimo;
  /// El ultimo dia elegible (medio dia de cumpleanos: hasta 30 dias despues, ADR-128).
  final String? maximo;
  /// Cada toque elige ese dia solo, sin rango.
  final bool unSoloDia;
  final bool medioDia;
  final int mesesAdelante;
  /// Los sabados y domingos tambien se eligen (un evento puede caer en finde).
  final bool permitirFinde;
  /// El resumen cuenta dias habiles (solicitudes) o dias corridos (evento).
  final bool cuentaHabiles;

  /// Los dias que no se trabajan segun la API (domingos, libres del horario y
  /// feriados). Sin ellos, solo el domingo: la empresa trabaja de lunes a sabado.
  final Set<String>? noLaborables;
  /// Lo que se dice en vez de los dias (un permiso por horas: "2 h 30 min", ADR-096).
  final String? resumen;
  final void Function(String? desde, String? hasta) alCambiar;

  @override
  State<RangeCalendar> createState() => _RangeCalendarState();
}

class _RangeCalendarState extends State<RangeCalendar> {
  int _cm = 0;

  /// Cuantos meses atras se puede ir: hasta el mes del primer dia elegible, si es anterior a hoy.
  int _mesesAtras() {
    final m = widget.minimo;
    if (m == null || m.compareTo(widget.hoy) >= 0) return 0;
    final a = deIso(m);
    final h = deIso(widget.hoy);
    return (h.year - a.year) * 12 + (h.month - a.month);
  }

  void _tocar(String ds) {
    final a = widget.desde;
    final b = widget.hasta;
    if (widget.unSoloDia) {
      widget.alCambiar(a == ds && b == null ? null : ds, null);
      return;
    }
    if (a == null || b != null) {
      widget.alCambiar(ds, null);
    } else if (ds.compareTo(a) < 0) {
      widget.alCambiar(ds, null);
    } else {
      widget.alCambiar(a, ds == a ? null : ds);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hoyD = deIso(widget.hoy);
    final base = DateTime(hoyD.year, hoyD.month + _cm, 1);
    final minMes = _mesesAtras();
    final n = DateTime(base.year, base.month + 1, 0).day;
    final offset = base.weekday - 1;
    final minD = widget.minimo ?? widget.hoy;
    final a = widget.desde;
    final b = widget.hasta ?? widget.desde;
    final h = a == null ? -1 : habiles(a, b!, noLaborables: widget.noLaborables);
    final corridos = a == null ? 0 : deIso(b!).difference(deIso(a)).inDays + 1;
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 12, 10, 10),
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
      child: Column(
        children: [
          // Resumen
          Container(
            margin: const EdgeInsets.fromLTRB(4, 0, 4, 6),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(color: a == null ? AppColors.soft : AppColors.blueBg, borderRadius: BorderRadius.circular(12)),
            child: a == null
                ? const Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(text: 'Toca el '),
                        TextSpan(text: 'primer', style: TextStyle(fontWeight: FontWeight.w900)),
                        TextSpan(text: ' y el '),
                        TextSpan(text: 'último', style: TextStyle(fontWeight: FontWeight.w900)),
                        TextSpan(text: ' día'),
                      ],
                    ),
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppColors.ink2),
                  )
                : Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      Text(diaCorto(a), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: AppColors.blue)),
                      if (b != a) ...[
                        const Text('→', style: TextStyle(fontSize: 14)),
                        Text(diaCorto(b!), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: AppColors.blue)),
                      ],
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(999)),
                        child: Text(
                          widget.resumen ??
                          (widget.medioDia
                              ? 'medio día'
                              : widget.cuentaHabiles
                                  ? '$h ${h == 1 ? 'día hábil' : 'días hábiles'}'
                                  : '$corridos ${corridos == 1 ? 'día' : 'días'}'),
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.ink2),
                        ),
                      ),
                      Enlace('Borrar', tam: 12.5, alTocar: () => widget.alCambiar(null, null)),
                    ],
                  ),
          ),
          // Mes con flechas
          Padding(
            padding: const EdgeInsets.fromLTRB(2, 2, 2, 4),
            child: Row(
              children: [
                Opacity(
                  opacity: _cm <= -minMes ? .3 : 1,
                  child: BotonIcono(Icons.chevron_left_rounded, etiqueta: 'Mes anterior', tam: 22, alTocar: _cm <= -minMes ? null : () => setState(() => _cm--)),
                ),
                Expanded(child: Text(mesTexto(base), textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900))),
                Opacity(
                  opacity: _cm >= widget.mesesAdelante ? .3 : 1,
                  child: BotonIcono(Icons.chevron_right_rounded, etiqueta: 'Mes siguiente', tam: 22, alTocar: _cm >= widget.mesesAdelante ? null : () => setState(() => _cm++)),
                ),
              ],
            ),
          ),
          GridView.count(
            crossAxisCount: 7,
            mainAxisSpacing: 4,
            childAspectRatio: 1 / (42 / 44),
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final l in 'LMMJVSD'.split(''))
                Center(child: Text(l, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.mute))),
              for (var i = 0; i < offset; i++) const SizedBox.shrink(),
              for (var d = 1; d <= n; d++)
                () {
                  final fecha = DateTime(base.year, base.month, d);
                  final ds = iso(fecha);
                  final we = widget.noLaborables?.contains(ds) ?? esDomingo(fecha);
                  final dis = (we && !widget.permitirFinde) || ds.compareTo(minD) < 0 || (widget.maximo != null && ds.compareTo(widget.maximo!) > 0);
                  final esA = ds == a;
                  final esB = a != null && ds == b;
                  final enRango = a != null && b != null && ds.compareTo(a) > 0 && ds.compareTo(b) < 0;
                  final uno = esA && esB;
                  return Semantics(
                    button: !dis,
                    selected: esA || esB,
                    label: '$d',
                    child: GestureDetector(
                      onTap: dis ? null : () => _tocar(ds),
                      behavior: HitTestBehavior.opaque,
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          // Franja del rango
                          if (enRango || (esA && !uno && b != null) || (esB && !uno))
                            Positioned(
                              top: 2,
                              bottom: 2,
                              left: esA && !uno ? null : 0,
                              right: esB && !uno ? null : 0,
                              width: (esA || esB) && !uno ? null : null,
                              child: FractionallySizedBox(
                                widthFactor: (esA || esB) && !uno ? .5 : 1,
                                alignment: esA && !uno ? Alignment.centerRight : Alignment.centerLeft,
                                child: const ColoredBox(color: AppColors.blueBg),
                              ),
                            ),
                          Container(
                            width: 38,
                            height: 38,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: esA || esB ? AppColors.blue : null,
                              shape: BoxShape.circle,
                              border: ds == widget.hoy && !(esA || esB) ? Border.all(color: const Color(0xFFBFD4FB), width: 1.5) : null,
                            ),
                            child: Text(
                              '$d',
                              style: AppText.num(
                                14.5,
                                dis ? FontWeight.w700 : FontWeight.w800,
                                color: esA || esB
                                    ? Colors.white
                                    : dis
                                        ? (enRango && we ? const Color(0xFF9AA8C8) : const Color(0xFFC3C5CC))
                                        : AppColors.ink,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }(),
            ],
          ),
        ],
      ),
    );
  }
}
