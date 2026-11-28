import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';

/// `GET /horas-extra/fuera-horario?mes=`: los días de un mes con marcas fuera del horario
/// de la gente a cargo (ADR-132). RR.HH. ve a toda la empresa; el jefe directo, a su gente.
final fueraHorarioProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, mes) async => ref.watch(apiProvider).get<Json>('/horas-extra/fuera-horario', query: {'mes': mes}),
);

/// Las marcas fuera del horario de la gente a cargo (ADR-132): la tarde del sábado, la noche
/// de una feria o un domingo. El jefe directo o RR.HH. deciden si cuentan como horas extra;
/// la persona no ve nada hasta el aviso de fin de mes.
class FueraHorarioPage extends ConsumerStatefulWidget {
  const FueraHorarioPage({super.key});

  @override
  ConsumerState<FueraHorarioPage> createState() => _FueraHorarioPageState();
}

class _FueraHorarioPageState extends ConsumerState<FueraHorarioPage> {
  DateTime _mes = DateTime(DateTime.now().year, DateTime.now().month);

  String get _clave => isoMes(_mes);
  bool get _esEsteMes => _clave == isoMes(DateTime.now());

  void _mover(int delta) => setState(() => _mes = DateTime(_mes.year, _mes.month + delta));

  @override
  Widget build(BuildContext context) {
    final datos = ref.watch(fueraHorarioProvider(_clave));
    return PaginaConBarra(
      titulo: 'Fuera del horario',
      indice: 4,
      child: RefreshIndicator(
        color: AppColors.blue,
        onRefresh: () async => ref.refresh(fueraHorarioProvider(_clave).future),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 120),
          children: [
            Row(
              children: [
                BotonIcono(Icons.chevron_left_rounded, alTocar: () => _mover(-1), etiqueta: 'Mes anterior'),
                Expanded(child: Text(mesTexto(_mes), textAlign: TextAlign.center, style: AppText.tarjeta)),
                BotonIcono(Icons.chevron_right_rounded, alTocar: _esEsteMes ? null : () => _mover(1), etiqueta: 'Mes siguiente'),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Lo que tu gente marcó después de la salida o un día sin horario. Decide si cuenta como horas extra: '
              'lo que cuenta va a la planilla del mes. La persona se entera a fin de mes.',
              style: AppText.secundario,
            ),
            const SizedBox(height: 12),
            ...datos.when(
              loading: () => [const Cargando()],
              error: (e, _) => [ErrorConReintento(e, alReintentar: () => ref.invalidate(fueraHorarioProvider(_clave)))],
              data: (d) {
                final dias = ((d['dias'] as List?) ?? const []).cast<Json>();
                if (dias.isEmpty) return [const Vacio('No hay marcas fuera del horario en este mes.', margin: EdgeInsets.zero)];
                return [for (final x in dias) _Dia(x, alCambiar: () => ref.invalidate(fueraHorarioProvider(_clave)))];
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _Dia extends ConsumerStatefulWidget {
  const _Dia(this.d, {required this.alCambiar});
  final Json d;
  final VoidCallback alCambiar;

  @override
  ConsumerState<_Dia> createState() => _DiaState();
}

class _DiaState extends ConsumerState<_Dia> {
  bool _guardando = false;

  Json get d => widget.d;

  Future<void> _decidir(bool cuenta) async {
    double? horas;
    if (cuenta) {
      final propuesta = (d['horasPropuestas'] as num?)?.toDouble() ?? 0;
      horas = await _pedirHoras(propuesta);
      if (horas == null || !mounted) return;
    }
    setState(() => _guardando = true);
    try {
      await ref.read(apiProvider).post('/horas-extra/fuera-horario', {
        'empleadoId': d['empleadoId'],
        'fecha': d['fecha'],
        'cuenta': cuenta,
        'horas': ?horas,
      });
      widget.alCambiar();
      if (mounted) mostrarToast(context, cuenta ? 'Cuenta como horas extra' : 'No cuenta como horas extra');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  /// Las horas que cuentan, con lo que dan las reglas ya escrito.
  Future<double?> _pedirHoras(double propuesta) {
    final c = TextEditingController(text: propuesta > 0 ? _horasEditables(propuesta) : '');
    return mostrarHoja<double>(
      context,
      titulo: '¿Cuántas horas cuentan?',
      constructor: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            propuesta > 0 ? 'Con las reglas salen ${horasTexto(propuesta)}.' : 'Con las reglas no salen horas: escribe cuántas cuentan.',
            style: AppText.secundario,
          ),
          const SizedBox(height: 12),
          Entrada(
            controlador: c,
            hint: 'Por ejemplo: 4,5',
            teclado: const TextInputType.numberWithOptions(decimal: true),
            formateadores: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
            autofocus: true,
          ),
          const SizedBox(height: 16),
          Boton(
            'Cuenta',
            primario: true,
            alto: 50,
            ancho: double.infinity,
            alTocar: () {
              final h = double.tryParse(c.text.trim().replaceAll(',', '.'));
              if (h == null || h <= 0 || h > 24) {
                mostrarToast(ctx, 'Escribe las horas, entre 0 y 24');
                return;
              }
              Navigator.of(ctx).pop(h);
            },
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final empleado = (d['empleado'] as Json?) ?? const {};
    final marcas = ((d['marcas'] as List?) ?? const []).cast<Json>();
    final tramos = ((d['tramos'] as List?) ?? const []).cast<Json>();
    final decision = d['decision'] as Json?;
    final propuesta = (d['horasPropuestas'] as num?)?.toDouble() ?? 0;
    final factor = (d['factor'] as num?)?.toDouble() ?? 1;
    final horario = d['horario'] as String?;
    return AppCard(
      margin: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${empleado['nombre'] ?? ''}', style: AppText.tarjeta),
          const SizedBox(height: 2),
          Text(
            '${largaMayus(d['fecha'] as String)} · ${horario != null ? 'Horario $horario' : d['tipoTexto'] ?? ''}',
            style: AppText.secundario,
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final m in marcas)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: m['fuera'] == true ? AppColors.oraSoft : AppColors.soft,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (m['origen'] == 'movil') ...[
                        const Icon(Icons.smartphone_rounded, size: 12, color: AppColors.mute),
                        const SizedBox(width: 3),
                      ],
                      Text(
                        (m['hora'] as String).substring(0, 5),
                        style: AppText.num(13, FontWeight.w800, color: m['fuera'] == true ? AppColors.oraInk : AppColors.ink2),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          if (tramos.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Extra: ${tramos.map((t) => '${(t['desde'] as String).substring(0, 5)} a ${(t['hasta'] as String).substring(0, 5)}').join(', ')}',
              style: AppText.cuerpoFuerte,
            ),
          ],
          const SizedBox(height: 4),
          Text(
            propuesta > 0 ? 'Con las reglas: ${horasTexto(propuesta)} · se paga ×${_factor(factor)}' : 'Con las reglas no salen horas',
            style: AppText.secundario,
          ),
          const SizedBox(height: 10),
          if (decision != null) ...[
            Text(
              decision['cuenta'] == true ? 'Cuenta · ${horasTexto((decision['horas'] as num?)?.toDouble() ?? 0)}' : 'No cuenta',
              style: AppText.cuerpoNegro.copyWith(color: decision['cuenta'] == true ? AppColors.grnInk : AppColors.oraInk),
            ),
            Text(
              'Lo decidió ${decision['por'] ?? 'alguien'}${decision['avisadoEn'] != null ? ' · ya se le avisó' : ''}',
              style: AppText.secundarioChico,
            ),
            if (decision['avisadoEn'] == null) ...[
              const SizedBox(height: 8),
              _Botones(guardando: _guardando, alDecidir: _decidir, cambiar: true),
            ],
          ] else
            _Botones(guardando: _guardando, alDecidir: _decidir),
        ],
      ),
    );
  }
}

class _Botones extends StatelessWidget {
  const _Botones({required this.guardando, required this.alDecidir, this.cambiar = false});
  final bool guardando;
  final void Function(bool cuenta) alDecidir;
  final bool cambiar;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        child: Boton(cambiar ? 'Cambiar: cuenta' : 'Cuenta', primario: !cambiar, mini: cambiar, cargando: guardando, alTocar: guardando ? null : () => alDecidir(true)),
      ),
      const SizedBox(width: 8),
      Expanded(
        child: Boton(cambiar ? 'Cambiar: no cuenta' : 'No cuenta', mini: cambiar, alTocar: guardando ? null : () => alDecidir(false)),
      ),
    ],
  );
}

/// "4 h 30 min", "45 min".
String horasTexto(double h) {
  final min = (h * 60).round();
  final hh = min ~/ 60;
  final mm = min % 60;
  if (hh == 0) return '$mm min';
  return mm == 0 ? '$hh h' : '$hh h $mm min';
}

String _horasEditables(double h) => (h == h.roundToDouble() ? h.toStringAsFixed(0) : h.toStringAsFixed(2)).replaceAll('.', ',');

String _factor(double f) => f == f.roundToDouble() ? f.toStringAsFixed(0) : f.toStringAsFixed(2).replaceAll('.', ',');
