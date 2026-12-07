import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';

/// Configuracion → Prestamos y anticipos · RR.HH. (brief 7.11, ADR-074):
/// las reglas que se suman al tope del finiquito. Solo con `finanzas.reglas`.
/// Los bloqueos por persona se editan en la web.
class ReglasFinanzasSeccion extends ConsumerStatefulWidget {
  const ReglasFinanzasSeccion({super.key});
  @override
  ConsumerState<ReglasFinanzasSeccion> createState() => _ReglasFinanzasSeccionState();
}

class _ReglasFinanzasSeccionState extends ConsumerState<ReglasFinanzasSeccion> {
  Json? _r;
  Object? _error;
  bool _guardando = false;
  final _c = <String, TextEditingController>{};

  @override
  void initState() {
    super.initState();
    _cargar();
  }

  @override
  void dispose() {
    for (final c in _c.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _cargar() async {
    try {
      final r = await ref.read(apiProvider).get<Json>('/config/finanzas');
      if (!mounted) return;
      setState(() => _r = r);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Json get _ant => mapa(_r?['anticipo']) ?? {};
  Json get _pre => mapa(_r?['prestamo']) ?? {};

  TextEditingController _campo(String clave, dynamic valor) =>
      _c.putIfAbsent(clave, () => TextEditingController(text: valor == null ? '' : '$valor'));

  num? _num(String clave) {
    final t = _c[clave]?.text.trim().replaceAll(',', '.');
    return t == null || t.isEmpty ? null : num.tryParse(t);
  }

  void _poner(String grupo, String clave, dynamic valor) {
    setState(() {
      final g = Map<String, dynamic>.from(mapa(_r![grupo]) ?? {});
      g[clave] = valor;
      _r![grupo] = g;
    });
  }

  Future<void> _guardar() async {
    final r = _r;
    if (r == null) return;
    setState(() => _guardando = true);
    try {
      final cuerpo = {
        'activas': siNo(r['activas']),
        'anticipo': {
          'abierto': siNo(_ant['abierto']),
          'diaDesde': (_num('ant.diaDesde') ?? 1).toInt(),
          'diaHasta': (_num('ant.diaHasta') ?? 31).toInt(),
          'porMes': (_num('ant.porMes') ?? 1).toInt(),
          'antiguedadDias': (_num('ant.antiguedadDias') ?? 90).toInt(),
          'pctSueldo': _num('ant.pctSueldo'),
          'topeBs': _num('ant.topeBs'),
        },
        'prestamo': {
          'abierto': siNo(_pre['abierto']),
          'cuotasMaximas': (_num('pre.cuotasMaximas') ?? 12).toInt(),
          'antiguedadDias': (_num('pre.antiguedadDias') ?? 90).toInt(),
          'cuotaPctSueldo': _num('pre.cuotaPctSueldo'),
          'maxBs': _num('pre.maxBs'),
          'unoActivo': siNo(_pre['unoActivo']),
          'topeIndemnizacion': siNo(_pre['topeIndemnizacion']),
          'sinSancionMeses': _pre['sinSancionMeses'],
        },
        'mensajeBloqueo': _c['mensaje']?.text.trim() ?? '',
        'bloqueados': lista(r['bloqueados']).map((b) => {'empleadoId': entero(b['empleadoId']), 'motivo': texto(b['motivo']) ?? ''}).toList(),
      };
      final g = await ref.read(apiProvider).put<Json>('/config/finanzas', cuerpo);
      if (!mounted) return;
      setState(() => _r = g);
      mostrarToast(context, 'Reglas de préstamos y anticipos guardadas');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) return ErrorConReintento(_error!, alReintentar: _cargar);
    final r = _r;
    if (r == null) return const Esqueleto(alto: 120, margin: EdgeInsets.zero);
    final bloqueados = lista(r['bloqueados']);
    // Con las reglas en el ERP (ADR-117) acá se ven de solo lectura: la API rechaza guardarlas.
    final delErp = siNo(r['delErp']);
    final tarjeta = Container(
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Fila(
            titulo: 'Aplicar estas reglas',
            sub: siNo(r['activas']) ? 'Mandan desde ahora, junto al tope del finiquito' : 'Apagadas: rige solo el tope del finiquito, como siempre',
            trailing: Interruptor(valor: siNo(r['activas']), etiqueta: 'Aplicar estas reglas', alCambiar: (v) => setState(() => r['activas'] = v)),
          ),
          _Fila(
            titulo: 'Recibir solicitudes de anticipo',
            sub: siNo(_ant['abierto']) ? 'Abierto para todo el personal' : 'Bloqueado: nadie puede pedir anticipos',
            trailing: Interruptor(valor: siNo(_ant['abierto']), etiqueta: 'Recibir anticipos', alCambiar: (v) => _poner('anticipo', 'abierto', v)),
          ),
          if (siNo(_ant['abierto']))
            _Grilla(
              campos: [
                _CampoNum('Máximo (% del sueldo)', _campo('ant.pctSueldo', _ant['pctSueldo']), hint: 'Sin límite'),
                _CampoNum('Tope en Bs', _campo('ant.topeBs', _ant['topeBs']), hint: 'Sin tope'),
                _CampoNum('Solicitudes por mes', _campo('ant.porMes', _ant['porMes'] ?? 1)),
                _CampoNum('Antigüedad mínima (días)', _campo('ant.antiguedadDias', _ant['antiguedadDias'] ?? 90)),
                _CampoNum('Pedir desde el día', _campo('ant.diaDesde', _ant['diaDesde'] ?? 1)),
                _CampoNum('Hasta el día', _campo('ant.diaHasta', _ant['diaHasta'] ?? 31)),
              ],
            ),
          _Fila(
            titulo: 'Recibir solicitudes de préstamo',
            sub: siNo(_pre['abierto']) ? 'Abierto para todo el personal' : 'Bloqueado: nadie puede pedir préstamos',
            trailing: Interruptor(valor: siNo(_pre['abierto']), etiqueta: 'Recibir préstamos', alCambiar: (v) => _poner('prestamo', 'abierto', v)),
          ),
          if (siNo(_pre['abierto'])) ...[
            _Grilla(
              campos: [
                _CampoNum('Monto máximo (Bs)', _campo('pre.maxBs', _pre['maxBs']), hint: 'Sin tope'),
                _CampoNum('Cuotas máximas', _campo('pre.cuotasMaximas', _pre['cuotasMaximas'] ?? 12)),
                _CampoNum('Cuota máx. (% del sueldo)', _campo('pre.cuotaPctSueldo', _pre['cuotaPctSueldo']), hint: 'Sin límite'),
                _CampoNum('Antigüedad mínima (días)', _campo('pre.antiguedadDias', _pre['antiguedadDias'] ?? 90)),
              ],
            ),
            _Fila(
              titulo: 'Solo un préstamo activo a la vez',
              sub: 'No se puede pedir otro hasta terminar de pagar',
              trailing: Interruptor(valor: siNo(_pre['unoActivo']), etiqueta: 'Solo un préstamo activo', alCambiar: (v) => _poner('prestamo', 'unoActivo', v)),
            ),
            _Fila(
              titulo: 'Tope: la indemnización',
              sub: 'El menor entre 3 sueldos y la indemnización por tiempo de servicio, no el finiquito entero',
              trailing: Interruptor(valor: siNo(_pre['topeIndemnizacion']), etiqueta: 'Tope: la indemnización', alCambiar: (v) => _poner('prestamo', 'topeIndemnizacion', v)),
            ),
          ],
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
            child: Campo(
              etiqueta: 'Mensaje cuando está bloqueado',
              child: Entrada(controlador: _campo('mensaje', r['mensajeBloqueo']), lineas: 2, hint: 'Lo que ve la persona al elegir un tipo cerrado'),
            ),
          ),
          InkWell(
            onTap: () => mostrarToast(context, bloqueados.isEmpty ? 'Los bloqueos por persona se editan en la web' : 'Bloqueos: ${bloqueados.map((b) => '${texto(b['nombre']) ?? ''} (${texto(b['motivo']) ?? 'sin motivo'})').join(' · ')}. Se editan en la web.'),
            child: _Fila(
              titulo: 'Empleados bloqueados',
              sub: 'Por persona, con su motivo; se editan en la web',
              trailing: Text('${bloqueados.length} ${bloqueados.length == 1 ? 'persona' : 'personas'}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.mute)),
            ),
          ),
          if (!delErp)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Align(alignment: Alignment.centerLeft, child: Boton('Guardar reglas', primario: true, mini: true, cargando: _guardando, alTocar: _guardando ? null : _guardar)),
            ),
        ],
      ),
    );
    if (!delErp) return tarjeta;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Padding(
          padding: EdgeInsets.only(bottom: 10),
          child: Text(
            'Estas reglas se configuran en el ERP (Configuración de Recursos Humanos → Anticipos y préstamos). Acá se ven de solo lectura.',
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute, height: 1.35),
          ),
        ),
        IgnorePointer(child: Opacity(opacity: 0.7, child: tarjeta)),
      ],
    );
  }
}

class _Fila extends StatelessWidget {
  const _Fila({required this.titulo, required this.sub, required this.trailing});
  final String titulo;
  final String sub;
  final Widget trailing;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line))),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              Text(sub, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute, height: 1.3)),
            ],
          ),
        ),
        const SizedBox(width: 10),
        trailing,
      ],
    ),
  );
}

/// `.fgrid`: dos columnas de campos numericos.
class _Grilla extends StatelessWidget {
  const _Grilla({required this.campos});
  final List<Widget> campos;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(14, 4, 14, 12),
    child: Column(
      children: [
        for (var i = 0; i < campos.length; i += 2)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: campos[i]),
                const SizedBox(width: 10),
                Expanded(child: i + 1 < campos.length ? campos[i + 1] : const SizedBox.shrink()),
              ],
            ),
          ),
      ],
    ),
  );
}

class _CampoNum extends StatelessWidget {
  const _CampoNum(this.etiqueta, this.controlador, {this.hint});
  final String etiqueta;
  final TextEditingController controlador;
  final String? hint;
  @override
  Widget build(BuildContext context) => Campo(
    etiqueta: etiqueta,
    child: Entrada(
      controlador: controlador,
      hint: hint,
      teclado: const TextInputType.numberWithOptions(decimal: true),
      formateadores: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
    ),
  );
}
