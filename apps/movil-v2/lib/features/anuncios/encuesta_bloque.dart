import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import 'anuncios_repo.dart';

const _morado = Color(0xFF4A3796);

/// La encuesta de un anuncio (ADR-075), la misma pieza en el muro y en el
/// tablon del Inicio (igual que `app-encuesta` en la web): las opciones son
/// barras redondeadas con el circulo a la izquierda (sin pildoras, 2026-10-19);
/// al tocar una, cada opcion se llena de izquierda a derecha con su porcentaje
/// y la mia queda marcada (se puede cambiar hasta el cierre).
class EncuestaBloque extends ConsumerStatefulWidget {
  const EncuestaBloque({super.key, required this.anuncio, this.compacto = false});
  final Anuncio anuncio;
  /// En el tablon del Inicio: mas chica.
  final bool compacto;

  @override
  ConsumerState<EncuestaBloque> createState() => _EncuestaBloqueState();
}

class _EncuestaBloqueState extends ConsumerState<EncuestaBloque> {
  bool _votando = false;
  /// Lo que devolvio el voto (el anuncio del padre puede seguir con la vieja).
  Encuesta? _local;

  Encuesta get _e => _local ?? widget.anuncio.encuesta!;

  @override
  void didUpdateWidget(covariant EncuestaBloque old) {
    super.didUpdateWidget(old);
    if (old.anuncio.encuesta != widget.anuncio.encuesta) _local = null;
  }

  Future<void> _votar(int opcionId) async {
    if (_votando || _e.cerrada || _e.miVoto == opcionId) return;
    setState(() => _votando = true);
    try {
      final nueva = await ref.read(feedProvider.notifier).votar(widget.anuncio, opcionId);
      if (mounted) setState(() => _local = nueva);
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _votando = false);
    }
  }

  String _cierre(Encuesta e) {
    if (e.cierra == null) return '';
    if (e.cerrada) return 'cerrada';
    final d = DateTime.parse(e.cierra!).toLocal();
    return 'cierra el ${diasSemana[d.weekday - 1]} ${d.day}';
  }

  int? _lider(Encuesta e) {
    if (e.total == 0) return null;
    return e.opciones.reduce((m, o) => o.votos > m.votos ? o : m).id;
  }

  @override
  Widget build(BuildContext context) {
    final e = _e;
    final c = widget.compacto;
    final lider = _lider(e);
    final mio = e.opciones.where((o) => o.id == e.miVoto).firstOrNull;
    final cierre = _cierre(e);
    final pie = TextStyle(fontSize: c ? 11 : 12, fontWeight: FontWeight.w700, color: AppColors.mute);
    return Container(
      padding: EdgeInsets.fromLTRB(c ? 10 : 14, c ? 10 : 14, c ? 10 : 14, c ? 8 : 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(c ? 12 : 14),
        border: Border.all(color: const Color(0xFFE2E6EE)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.bar_chart_rounded, size: c ? 12 : 14, color: _morado),
              const SizedBox(width: 4),
              Text('ENCUESTA', style: TextStyle(fontSize: c ? 9.5 : 11, fontWeight: FontWeight.w800, letterSpacing: .8, color: _morado)),
              const Spacer(),
              if (cierre.isNotEmpty) Text(cierre, style: pie),
            ],
          ),
          SizedBox(height: c ? 6 : 10),
          for (final o in e.opciones)
            Padding(
              padding: EdgeInsets.only(bottom: c ? 6 : 8),
              child: _Opcion(
                opcion: o,
                conResultados: e.conResultados,
                mia: e.miVoto == o.id,
                lider: lider == o.id,
                compacta: c,
                alTocar: e.cerrada || _votando || e.miVoto == o.id ? null : () => _votar(o.id),
              ),
            ),
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: '${e.total} ${e.total == 1 ? 'voto' : 'votos'}'),
                if (!e.conResultados)
                  const TextSpan(text: ' · elige una opción')
                else if (mio != null) ...[
                  const TextSpan(text: ' · votaste '),
                  TextSpan(text: mio.texto, style: const TextStyle(color: AppColors.ink)),
                ],
              ],
            ),
            style: pie,
          ),
        ],
      ),
    );
  }
}

/// Una opcion: barra redondeada para votar o, con resultados, la que se llena y el %.
class _Opcion extends StatelessWidget {
  const _Opcion({required this.opcion, required this.conResultados, required this.mia, required this.lider, required this.compacta, required this.alTocar});
  final OpcionEncuesta opcion;
  final bool conResultados;
  final bool mia;
  final bool lider;
  final bool compacta;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final alto = compacta ? 36.0 : 44.0;
    final tam = compacta ? 13.0 : 14.0;
    final tinta = mia ? AppColors.blue : AppColors.ink;
    final relleno = mia
        ? const [Color(0x4D0B4DB5), Color(0x4D1D8A9C), Color(0x573FA34D)]
        : lider
        ? const [Color(0x290B4DB5), Color(0x383FA34D)]
        : const [Color(0x1A0B4DB5), Color(0x243FA34D)];
    return Semantics(
      button: alTocar != null,
      selected: mia,
      label: conResultados ? '${opcion.texto}: ${opcion.porcentaje}%${mia ? ', tu voto' : ''}' : 'Votar: ${opcion.texto}',
      child: Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(compacta ? 10 : 12), side: BorderSide(color: mia ? AppColors.blue : const Color(0xFFD9DEE8), width: 1.5)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: alTocar,
          child: SizedBox(
            height: alto,
            // expand: la fila con el circulo y el texto ocupa todo el alto y queda centrada
            // (sin esto se apilaba arriba y la opcion se veia con un hueco abajo, 2026-10-20)
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (conResultados)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TweenAnimationBuilder<double>(
                      tween: Tween(begin: 0, end: opcion.porcentaje / 100),
                      duration: const Duration(milliseconds: 550),
                      curve: AppCurves.ease,
                      builder: (_, v, _) => FractionallySizedBox(
                        widthFactor: v.clamp(0.0, 1.0),
                        child: DecoratedBox(
                          decoration: BoxDecoration(gradient: LinearGradient(colors: relleno)),
                          child: const SizedBox.expand(),
                        ),
                      ),
                    ),
                  ),
                Padding(
                  padding: EdgeInsets.symmetric(horizontal: compacta ? 12 : 16),
                  child: Row(
                    children: [
                      if (!conResultados) ...[
                        Icon(Icons.circle_outlined, size: tam + 3, color: const Color(0xFFC3CAD6)),
                        const SizedBox(width: 10),
                      ],
                      Expanded(
                        child: Text(opcion.texto, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: tam, fontWeight: FontWeight.w700, color: tinta)),
                      ),
                      if (mia) ...[
                        Icon(Icons.check_circle_rounded, size: tam + 3, color: AppColors.blue),
                        const SizedBox(width: 8),
                      ],
                      if (conResultados) Text('${opcion.porcentaje}%', style: AppText.num(tam, FontWeight.w900, color: tinta)),
                    ],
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
