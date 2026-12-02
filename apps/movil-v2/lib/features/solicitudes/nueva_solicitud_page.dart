import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/uso.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/range_calendar.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';

/// Nueva solicitud (seccion 7.8): los pasos aparecen de a poco. "¿Que
/// necesitas?" con los tipos; al elegir uno, la lista se cierra y recien
/// entonces aparecen los detalles y el resumen. "Enviar" se habilita con un
/// tipo elegido. Las reglas las dice la API (previa de vacaciones, limite de
/// anticipos, dias con horas de mas); no se muestra el error antes de que la
/// persona toque algo. Las horas extra (ADR-070) se piden por un dia del mes
/// en que se marco de mas; `fecha` lo preelige (desde Asistencia).
class NuevaSolicitudPage extends ConsumerStatefulWidget {
  const NuevaSolicitudPage({super.key, this.tipo, this.fecha});
  final String? tipo;
  final String? fecha;
  @override
  ConsumerState<NuevaSolicitudPage> createState() => _NuevaSolicitudPageState();
}

class _NuevaSolicitudPageState extends ConsumerState<NuevaSolicitudPage> {
  String? _tipo;
  String? _desde;
  String? _hasta;
  /// Lo que dura un dia (ADR-096): 'dias', 'medio' o 'horas' (las vacaciones no van por horas).
  String _duracion = 'dias';
  String _mitad = 'manana';
  TimeOfDay? _sale;
  TimeOfDay? _vuelve;
  /// GET /permisos/horas del dia elegido: su horario y, con las horas, lo que cubren.
  Json? _horario;
  String? _horarioClave;
  Timer? _debounceHorario;
  String? _pista;
  final _motivo = TextEditingController();
  final _monto = TextEditingController(text: '1000');
  final _horas = TextEditingController();
  int _cuotas = 6;
  /// Horas extra: el mes que se mira (YYYY-MM) y el dia elegido.
  String? _mesExtra;
  String? _diaExtra;
  bool _toco = false;
  bool _enviando = false;
  /// Vacaciones con menos anticipacion que la regla, como excepcion que decide el jefe o RR.HH. (2026-11-18).
  bool _urgente = false;
  PreviaVacacion? _previa;
  Timer? _debounce;

  /// Los dias que no se trabajan en los proximos meses (domingos, libres del
  /// horario y feriados), de `GET /permisos/dias-habiles`: el calendario los
  /// pinta en gris y el conteo los resta. Sin respuesta, se resta solo el domingo.
  Set<String>? _noLaborables;

  @override
  void initState() {
    super.initState();
    if (widget.tipo != null) _tipo = widget.tipo;
    if (widget.fecha != null && widget.fecha!.length >= 10) {
      _tipo = 'horas_extra';
      _diaExtra = widget.fecha!.substring(0, 10);
      _mesExtra = _diaExtra!.substring(0, 7);
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _debounceHorario?.cancel();
    _motivo.dispose();
    _monto.dispose();
    _horas.dispose();
    super.dispose();
  }

  bool get _esDias => _tipo == 'permiso' || _tipo == 'vacacion' || _tipo == 'cumpleanos';
  /// Medio dia de cumpleanos (ADR-128): siempre medio dia, un solo dia de su ventana.
  bool get _esCumple => _tipo == 'cumpleanos';
  bool get _esHoras => _tipo == 'horas_extra';
  bool get _unDia => _desde != null && (_hasta == null || _hasta == _desde);
  /// Medio dia y unas horas son de un solo dia (ADR-096) y solo de un permiso:
  /// las vacaciones van siempre por dias completos (2026-11-18).
  bool get _medio => _unDia && ((_duracion == 'medio' && _tipo == 'permiso') || _esCumple);
  bool get _porHoras => _unDia && _duracion == 'horas' && _tipo == 'permiso';

  static String _hhmm(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
  String? get _saleTexto => _sale == null ? null : _hhmm(_sale!);
  String? get _vuelveTexto => _vuelve == null ? null : _hhmm(_vuelve!);

  /// "08:40 a 13:00 y 14:00 a 18:30": el horario del dia elegido.
  String? get _horarioTexto {
    final b = lista(_horario?['bloques']);
    if (b.isEmpty) return null;
    return b.map((x) => '${texto(x['inicio'])} a ${texto(x['fin'])}').join(' y ');
  }

  /// Un dia de hasta 5 horas (el sabado, 08:40 a 13:00) ya es medio dia: el medio dia lo cubre
  /// entero y no se elige la mañana o la tarde (como el motor, 2026-11-20). El horario entero, o null.
  String? get _diaCortoEntero {
    final b = lista(_horario?['bloques']);
    if (b.isEmpty || texto(_horario?['fecha']) != _desde) return null;
    int min(String h) => int.parse(h.substring(0, 2)) * 60 + int.parse(h.substring(3, 5));
    var total = 0;
    for (final x in b) {
      final d = min(texto(x['fin']) ?? '00:00') - min(texto(x['inicio']) ?? '00:00');
      total += d > 0 ? d : d + 1440;
    }
    return total <= 300 ? '${texto(b.first['inicio'])} a ${texto(b.last['fin'])}' : null;
  }

  /// La mitad que se manda: en un dia corto, la mañana (cubre el dia entero).
  String get _mitadEfectiva => _diaCortoEntero != null ? 'manana' : _mitad;

  /// La mañana es el primer bloque y la tarde, del segundo al final (como el motor de la API).
  String? _horasDeMitad(String mitad) {
    final b = lista(_horario?['bloques']);
    if (b.isEmpty) return null;
    if (b.length > 1) return mitad == 'manana' ? '${texto(b.first['inicio'])} a ${texto(b.first['fin'])}' : '${texto(b[1]['inicio'])} a ${texto(b.last['fin'])}';
    final ini = texto(b.first['inicio']) ?? '00:00';
    final fin = texto(b.first['fin']) ?? '00:00';
    int min(String h) => int.parse(h.substring(0, 2)) * 60 + int.parse(h.substring(3, 5));
    var f = min(fin);
    if (f <= min(ini)) f += 1440;
    final m = ((min(ini) + f) / 2).round() % 1440;
    final medio = '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
    return mitad == 'manana' ? '$ini a $medio' : '$medio a $fin';
  }

  /// Los minutos de su horario que cubren las horas elegidas, si la API ya respondio por esas horas.
  int? get _minutosHoras {
    if (!_porHoras || _saleTexto == null || _vuelveTexto == null) return null;
    if (_horarioClave != '$_desde|$_saleTexto|$_vuelveTexto') return null;
    final m = _horario?['minutos'];
    return m == null ? null : entero(m);
  }

  /// Pide el horario del dia (y lo que cubren las horas) cuando hace falta: medio dia o unas horas.
  void _pedirHorario() {
    _debounceHorario?.cancel();
    if (!_unDia || _duracion == 'dias') return;
    final fecha = _desde!;
    final horas = _porHoras && _saleTexto != null && _vuelveTexto != null && _saleTexto!.compareTo(_vuelveTexto!) < 0;
    final clave = horas ? '$fecha|$_saleTexto|$_vuelveTexto' : '$fecha||';
    if (_horarioClave == clave) return;
    _debounceHorario = Timer(const Duration(milliseconds: 250), () async {
      try {
        final r = await ref.read(apiProvider).get<Json>('/permisos/horas', query: {
          'fecha': fecha,
          if (horas) 'desde': _saleTexto!,
          if (horas) 'hasta': _vuelveTexto!,
        });
        if (mounted && fecha == _desde) {
          setState(() {
            _horario = r;
            _horarioClave = clave;
          });
        }
      } catch (_) {}
    });
  }

  Future<void> _elegirHora(bool sale) async {
    final actual = sale ? _sale : _vuelve;
    final h = await showTimePicker(context: context, initialTime: actual ?? (sale ? const TimeOfDay(hour: 16, minute: 0) : const TimeOfDay(hour: 18, minute: 30)));
    if (h == null || !mounted) return;
    setState(() {
      if (sale) {
        _sale = h;
      } else {
        _vuelve = h;
      }
      _toco = true;
    });
    _pedirHorario();
  }

  void _elegirTipo(String? t) {
    setState(() {
      _tipo = t;
      _desde = null;
      _hasta = null;
      _duracion = 'dias';
      _sale = null;
      _vuelve = null;
      _horario = null;
      _horarioClave = null;
      _previa = null;
      _toco = false;
      _diaExtra = null;
      _horas.text = '';
      if (t == 'anticipo') _monto.text = '1000';
      if (t == 'prestamo') _monto.text = '5000';
      if (t == 'horas_extra') _mesExtra ??= (ref.read(hoyProvider).value ?? iso(DateTime.now())).substring(0, 7);
    });
    if ((t == 'permiso' || t == 'vacacion' || t == 'cumpleanos') && _noLaborables == null) _cargarNoLaborables();
  }

  /// El primer dia elegible por los dias pasados (2026-12-02): hoy sin el permiso; con el, el de
  /// la regla; sin limite, un año atras. El medio dia de cumpleanos tiene su propia ventana.
  String? _minimoPasado(({bool puede, String? desde, String hoy})? p, String hoy) {
    if (_esCumple || p == null || !p.puede) return null;
    if (p.desde != null) return p.desde;
    final h = deIso(hoy);
    return iso(DateTime(h.year - 1, h.month, h.day));
  }

  /// Una vez por pantalla: los dias que no se trabajan desde el primer dia elegible hasta donde llega el calendario.
  Future<void> _cargarNoLaborables() async {
    final hoy = ref.read(hoyProvider).value ?? iso(DateTime.now());
    final h = deIso(hoy);
    final hasta = iso(DateTime(h.year, h.month + 5, 0));
    var desde = hoy;
    try {
      final p = await ref.read(_pasadosProvider.future);
      final m = _minimoPasado(p, hoy);
      if (m != null && m.compareTo(hoy) < 0) desde = m;
    } catch (_) {}
    try {
      final r = await ref.read(apiProvider).get<Json>('/permisos/dias-habiles', query: {'desde': desde, 'hasta': hasta});
      if (mounted) setState(() => _noLaborables = textos(r['noLaborables']).toSet());
    } catch (_) {}
  }

  /// Horas extra: elegir un dia propone todo lo que se puede pedir de el.
  void _elegirDiaExtra(DiaHoraExtra d) {
    setState(() {
      _diaExtra = d.fecha;
      _horas.text = _horasTexto(d.horasPedibles);
      _toco = false;
    });
  }

  void _moverMesExtra(int delta) {
    final m = deIso('${_mesExtra ?? isoMes(DateTime.now())}-01');
    setState(() {
      _mesExtra = isoMes(DateTime(m.year, m.month + delta));
      _diaExtra = null;
      _horas.text = '';
    });
  }

  /// 1.25 → "1,25"; 2 → "2" (para la casilla de horas).
  static String _horasTexto(double h) => h == h.roundToDouble() ? h.toInt().toString() : h.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '').replaceAll('.', ',');

  double get _horasNum => double.tryParse(_horas.text.replaceAll(',', '.')) ?? 0;

  void _fechas(String? a, String? b) {
    setState(() {
      _desde = a;
      _hasta = b;
      if (b != null && b != a) _duracion = 'dias';
      _toco = true;
      _previa = null;
    });
    if (_tipo == 'vacacion' && a != null) _pedirPrevia();
    _pedirHorario();
  }

  void _pedirPrevia() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      final a = _desde;
      if (a == null) return;
      try {
        final r = await ref.read(apiProvider).get<Json>('/vacaciones/previa', query: {
          'tipo': 'vacacion',
          'desde': a,
          'hasta': _hasta ?? a,
          'medioDia': _medio ? '1' : '0',
          if (_esExcepcion) 'excepcion': '1',
        });
        if (mounted && a == _desde) setState(() => _previa = PreviaVacacion.desde(r));
      } catch (_) {}
    });
  }

  double get _montoNum => double.tryParse(_monto.text.replaceAll('.', '').replaceAll(',', '.')) ?? 0;

  /// El resumen y, si algo no cumple, el error (solo despues de tocar).
  ({List<(String, String)> filas, String? error, bool ok}) _calcular(MioDinero? dinero, Vacaciones? vac, MesHorasExtra? extra) {
    final filas = <(String, String)>[];
    String? error;
    if (_esHoras) {
      final d = extra?.dias.where((x) => x.fecha == _diaExtra).firstOrNull;
      if (d == null) return (filas: [('Día', 'Sin elegir')], error: null, ok: false);
      final h = _horasNum;
      filas.add(('Día', '${diaCorto(d.fecha)} · ${d.tipoTexto}'));
      filas.add(('Marcaste de más', horasTexto(d.horasMarcadas)));
      filas.add(('Pides', h > 0 ? '${horasTexto(h)} · ${d.factorTexto}' : '—'));
      if (d.montoEstimado != null && h > 0 && d.horasPedibles > 0) filas.add(('Pago aproximado', bs(d.montoEstimado! * h / d.horasPedibles)));
      if (h <= 0) {
        error = 'Escribe cuántas horas pides.';
      } else if (h > d.horasPedibles + 1e-9) {
        error = 'Ese día puedes pedir hasta ${horasTexto(d.horasPedibles)}.';
      }
      if (_motivo.text.trim().length < 3 && _toco) error ??= 'Cuenta qué hiciste en esas horas.';
      return (filas: filas, error: error, ok: error == null);
    }
    if (_esDias) {
      if (_desde == null) return (filas: [('Fechas', 'Sin elegir')], error: null, ok: false);
      final hasta = _hasta ?? _desde!;
      // Unas horas (ADR-096): las de su horario que cubren; la API dice lo mismo al enviar.
      if (_porHoras) {
        final s = _saleTexto;
        final v = _vuelveTexto;
        final m = _minutosHoras;
        filas.add(('Fecha', '${diaCorto(_desde!)} · ${s != null && v != null ? 'de $s a $v' : 'unas horas'}'));
        filas.add(('Tiempo', m != null && m > 0 ? horasTexto(m / 60) : '—'));
        filas.add(('Tipo de goce', 'Lo define RR.HH.'));
        final bloques = lista(_horario?['bloques']);
        if (s == null || v == null) {
          error = 'Elige a qué hora sales y a qué hora vuelves.';
        } else if (s.compareTo(v) >= 0) {
          error = 'La hora de vuelta tiene que ser después de la de salida.';
        } else if (_horarioClave == '$_desde|$s|$v' && bloques.isEmpty) {
          error = texto(_horario?['feriado']) != null ? 'Ese día es feriado: no hace falta permiso.' : 'Ese día no trabajas según tu horario.';
        } else if (m == null) {
          return (filas: filas, error: null, ok: false);
        } else if (m == 0) {
          error = 'Esas horas quedan fuera de tu horario de ese día (${_horarioTexto ?? ''}).';
        } else if (m >= entero(_horario?['total'])) {
          error = 'Esas horas cubren todo tu horario de ese día: elige Día completo.';
        } else if (m > 8 * 60) {
          error = 'Son más de 8 horas: elige Medio día o Día completo.';
        }
        if (_motivo.text.trim().length < 3 && _toco) error ??= 'Cuéntale a tu jefe el motivo.';
        return (filas: filas, error: error, ok: error == null);
      }
      final n = _medio ? 0.5 : habiles(_desde!, hasta, noLaborables: _noLaborables).toDouble();
      final mitad = _mitadEfectiva == 'manana' ? 'por la mañana' : 'por la tarde';
      filas.add(('Fechas', _medio ? '${diaCorto(_desde!)} · medio día $mitad' : (_desde == hasta ? diaCorto(_desde!) : '${diaCorto(_desde!)} – ${diaCorto(hasta)}')));
      filas.add(('Días hábiles', dias(_previa?.aplica == true ? _previa!.diasHabiles : n)));
      if (_tipo == 'vacacion') {
        if (_previa != null && _previa!.aplica) {
          // Sin permiso para ver su saldo (ADR-106) la previa no trae los numeros.
          if (_previa!.saldoDespues != null) filas.add(('Saldo después', '${dias(_previa!.saldoDespues!)} días'));
          if (_previa!.bloqueos.isNotEmpty) error = _previa!.bloqueos.join(' ');
        } else if (vac != null && vac.activosVisible) {
          filas.add(('Saldo después', '${dias(vac.saldo - n)} días'));
        }
        if (n <= 0) error = 'Elige al menos un día hábil.';
      } else if (_esCumple) {
        filas.add(('Tipo', 'Con goce, no usa tus vacaciones'));
        if (n <= 0) error = 'Elige un día que trabajes.';
      } else {
        filas.add(('Tipo de goce', 'Lo define RR.HH.'));
        if (n <= 0) error = 'Elige al menos un día hábil.';
        if (_motivo.text.trim().length < 3 && _toco) error ??= 'Cuéntale a tu jefe el motivo.';
      }
    } else if (_tipo == 'anticipo') {
      final m = _montoNum;
      final max = dinero?.maximo(prestamo: false);
      if (m <= 0) {
        error = 'Escribe el monto que necesitas.';
      } else if (max != null && m > max) {
        error = 'Puedes pedir hasta ${bs(max)}.';
      }
      filas.add(('Monto', bs(m)));
      filas.add(('Se descuenta', 'Completo en la planilla del mes en que se pague'));
      if (max != null) filas.add(('Puedes pedir hasta', bs(max)));
    } else if (_tipo == 'prestamo') {
      final m = _montoNum;
      final max = dinero?.maximo(prestamo: true);
      final cuotaMax = dinero?.elegibilidad?.conReglas == true ? dinero!.elegibilidad!.prestamo.cuotaMaxBs : null;
      if (m <= 0) {
        error = 'Escribe el monto del préstamo.';
      } else if (max != null && m > max) {
        error = 'Puedes pedir hasta ${bs(max)}.';
      } else if (cuotaMax != null && m / _cuotas > cuotaMax) {
        error = 'La cuota no puede pasar ${bs(cuotaMax)} al mes. Sube el número de cuotas.';
      }
      filas.add(('Monto', bs(m)));
      filas.add(('Cuota mensual', '${bs(m / _cuotas)} × $_cuotas'));
      filas.add(('Descuentos', 'Desde la planilla del mes en que se pague'));
    }
    if (dinero != null && !_esDias && _tipo != null && !dinero.puede && dinero.motivo != null) error = dinero.motivo;
    return (filas: filas, error: error, ok: error == null);
  }

  Future<void> _enviar(MioDinero? dinero, Vacaciones? vac, MesHorasExtra? extra) async {
    final r = _calcular(dinero, vac, extra);
    if (!r.ok) {
      setState(() => _toco = true);
      mostrarToast(context, r.error ?? 'Revisa los datos');
      return;
    }
    setState(() => _enviando = true);
    try {
      final api = ref.read(apiProvider);
      int id;
      if (_esHoras) {
        final j = await api.post<Json>('/horas-extra', {'fecha': _diaExtra, 'horas': _horasNum, 'motivo': _motivo.text.trim()});
        id = entero(j['id']);
      } else if (_esDias) {
        final j = await api.post<Json>('/permisos', {
          'tipo': _tipo,
          if (_tipo == 'permiso' && _pista != null) 'pista': _pista,
          'fechaDesde': _desde,
          'fechaHasta': _hasta ?? _desde,
          'medioDia': _medio,
          // Lo que dura (ADR-096): la mitad del medio dia, o las horas.
          if (_medio) 'mitad': _mitadEfectiva,
          if (_porHoras) 'horaDesde': _saleTexto,
          if (_porHoras) 'horaHasta': _vuelveTexto,
          'motivo': _motivo.text.trim().isEmpty ? (_tipo == 'vacacion' ? 'Vacaciones' : _esCumple ? 'Mi medio día de cumpleaños' : _motivo.text.trim()) : _motivo.text.trim(),
          if (_esExcepcion) 'excepcionAnticipacion': true,
        });
        id = entero(j['id']);
      } else {
        final j = await api.post<Json>('/adelantos', {
          'monto': _montoNum,
          'motivo': _motivo.text.trim().isEmpty ? (_tipo == 'prestamo' ? 'Préstamo' : 'Anticipo de sueldo') : _motivo.text.trim(),
          'cuotas': _tipo == 'prestamo' ? _cuotas : 1,
        });
        id = entero(j['id']);
      }
      refrescarTodo(ref);
      if (!mounted) return;
      ref.read(usoProvider).accion('solicitud.enviar', detalle: _tipo);
      final cadena = ref.read(cadenaProvider).value;
      final aQuien = !_esDias
          ? 'a RR.HH.'
          : cadena != null && cadena.vistoBueno.isNotEmpty
          ? 'a ${nombreCorto(cadena.vistoBueno.first)} para el visto bueno'
          : cadena != null && cadena.jefes.isNotEmpty
          ? 'a tu jefe'
          : 'a RR.HH.';
      // Un anticipo o préstamo sigue con su carta firmada (ADR-102): su página la tiene para descargar y subir.
      final dinero = !_esDias && !_esHoras;
      mostrarToast(
        context,
        dinero
            ? 'Solicitud Nº ${id.toString().padLeft(6, '0')} enviada. Ahora descarga tu carta, fírmala y súbela.'
            : '${_esHoras ? 'Pedido' : 'Solicitud'} Nº ${id.toString().padLeft(6, '0')} ${_esHoras ? 'enviado' : 'enviada'} $aQuien',
      );
      context.go('/registro/permisos');
      if (dinero) context.push('/registro/adelanto/$id');
      // Un permiso o una vacación abre su página: a quién le llegó y qué sigue (ADR-109).
      if (_esDias) context.push('/registro/permiso/$id?enviada=1');
    } catch (e) {
      if (mounted) {
        setState(() => _toco = true);
        mostrarToast(context, describirError(e));
      }
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final dinero = ref.watch(mioDineroProvider).value;
    final vac = ref.watch(vacacionesProvider).value;
    final cadena = ref.watch(cadenaProvider).value;
    final anticipacion = ref.watch(_anticipacionProvider).value;
    final cumple = ref.watch(_cumpleProvider).value;
    final extra = _esHoras && _mesExtra != null ? ref.watch(diasHorasExtraProvider(_mesExtra!)) : null;
    final tipos = <_Tipo>[
      _Tipo('permiso', 'Permiso', 'RR.HH. decide si es con goce, sin goce o licencia médica', Icons.work_outline_rounded, TonoChip.blu),
      _Tipo(
        'vacacion',
        'Vacaciones',
        vac != null && !vac.activosVisible
            ? 'Con ${_plazo(anticipacion)} de anticipación · el saldo lo informa RR.HH.'
            : 'Tu saldo: ${vac == null ? '—' : dias(vac.saldo)} días · con ${_plazo(anticipacion)} de anticipación',
        Icons.wb_sunny_outlined,
        TonoChip.blu,
      ),
      _Tipo('anticipo', 'Anticipo', 'Una parte del sueldo · se descuenta entero', Icons.account_balance_wallet_outlined, TonoChip.grn, bloqueo: _bloqueoDinero(u, dinero, prestamo: false)),
      _Tipo('prestamo', 'Préstamo', 'En cuotas · se descuenta en cuotas mensuales', Icons.payments_outlined, TonoChip.ora, bloqueo: _bloqueoDinero(u, dinero, prestamo: true)),
      // Medio dia de cumpleanos (ADR-128): solo con la ventana abierta y si no lo pidio todavia.
      if (cumple != null && cumple.abierta && !cumple.pedido && cumple.hasta != null)
        _Tipo('cumpleanos', 'Medio día de cumpleaños', 'La mañana o la tarde de un día, hasta el ${diaCorto(cumple.hasta!)}', Icons.cake_outlined, TonoChip.pur),
      if (u == null || u.tiene('horas_extra.pedir')) _Tipo('horas_extra', 'Horas extra', 'Un día que marcaste de más · RR.HH. aprueba y lo paga la boleta', Icons.more_time_rounded, TonoChip.pur),
    ];
    final bloqueados = tipos.where((t) => t.bloqueo != null).toList();
    final elegido = tipos.where((t) => t.k == _tipo).firstOrNull;
    final r = _tipo == null ? null : _calcular(dinero, vac, extra?.value);
    final aQuien = _esDias && cadena != null && cadena.jefes.isNotEmpty ? cadena.jefes.first : null;
    final vistoBueno = _esDias && cadena != null && cadena.vistoBueno.isNotEmpty ? cadena.vistoBueno.first : null;
    final rrhh = cadena != null && cadena.rrhh.isNotEmpty ? cadena.rrhh.first : 'RR.HH.';
    var paso = 1;
    return PaginaConBarra(
      titulo: 'Nueva solicitud',
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 84 + 24),
        children: [
          // Paso 1: ¿Que necesitas?
          _Paso(n: paso++, titulo: '¿Qué necesitas?'),
          if (elegido != null)
            _Elegido(tipo: elegido, alCambiar: () => _elegirTipo(null))
          else
            Container(
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
              clipBehavior: Clip.antiAlias,
              child: Column(
                children: [
                  for (var i = 0; i < tipos.length; i++)
                    Container(
                      decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null),
                      child: _FilaTipo(tipo: tipos[i], alTocar: tipos[i].bloqueo == null ? () => _elegirTipo(tipos[i].k) : null),
                    ),
                ],
              ),
            ),
          // Debajo de la lista, por que esta bloqueado cada tipo (7.8).
          if (elegido == null)
            for (final t in bloqueados)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: '${t.t}: ', style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink2)),
                      TextSpan(text: t.bloqueo),
                    ],
                  ),
                  style: AppText.secundario.copyWith(fontSize: 12.5, fontWeight: FontWeight.w600, height: 1.4),
                ),
              ),
          if (elegido == null)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: Text('Elige un tipo y te pediremos solo lo necesario.', style: AppText.secundario.copyWith(fontSize: 13, fontWeight: FontWeight.w600)),
            ),
          if (elegido != null) ...[
            _Aparece(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _Paso(n: paso++, titulo: _esHoras || _esCumple ? '¿Qué día?' : (_esDias ? '¿Qué días?' : '¿Cuánto necesitas?')),
                  if (_esHoras) ..._camposHoras(hoy, extra) else if (_esDias) ..._camposDias(hoy, vac, anticipacion?.desde) else ..._camposDinero(dinero),
                ],
              ),
            ),
            _Aparece(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _Paso(n: paso++, titulo: 'Resumen'),
                  Container(
                    decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
                    clipBehavior: Clip.antiAlias,
                    child: Column(
                      children: [
                        for (var i = 0; i < r!.filas.length; i++)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                            decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(r.filas[i].$1, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.mute)),
                                const SizedBox(width: 12),
                                Expanded(child: Text(r.filas[i].$2, textAlign: TextAlign.right, style: AppText.num(14, FontWeight.w900))),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (r.error != null && _toco) ...[const SizedBox(height: 10), CajaError(r.error!)],
                  if (_previa != null && _previa!.avisos.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    CajaInfo(_previa!.avisos.join(' '), icono: Icons.info_outline_rounded),
                  ],
                  const SizedBox(height: 12),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Padding(padding: EdgeInsets.only(top: 2), child: Icon(Icons.groups_outlined, size: 16, color: AppColors.blue)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text.rich(
                          TextSpan(
                            children: [
                              const TextSpan(text: 'Se envía a '),
                              if (vistoBueno != null) ...[
                                TextSpan(text: nombreCorto(vistoBueno), style: const TextStyle(fontWeight: FontWeight.w900)),
                                TextSpan(text: aQuien != null ? ' (visto bueno de tu sede), luego a ' : ' (visto bueno de tu sede) y luego a '),
                              ],
                              if (aQuien != null) ...[
                                TextSpan(text: nombreCorto(aQuien), style: const TextStyle(fontWeight: FontWeight.w900)),
                                const TextSpan(text: ' (jefe inmediato) y luego a '),
                              ],
                              TextSpan(text: _esDias || _esHoras ? 'RR.HH.' : (dinero != null ? 'RR.HH. y Tesorería' : rrhh), style: const TextStyle(fontWeight: FontWeight.w900)),
                              TextSpan(
                                text: _esHoras
                                    ? '. Si lo aprueba, se paga en tu boleta del mes.'
                                    : dinero != null
                                    // La carta firmada (ADR-102): el segundo paso, antes de que RR.HH. lo apruebe.
                                    ? '. Después de enviarla, descargas tu carta, la firmas y la subes en PDF: recién ahí RR.HH. la aprueba.'
                                    : '. Te avisaremos cada respuesta.',
                              ),
                            ],
                          ),
                          style: const TextStyle(fontSize: 13, height: 1.45, color: AppColors.ink2),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
          // Botones
          Padding(
            padding: const EdgeInsets.fromLTRB(0, 22, 0, 8),
            child: Row(
              children: [
                Boton('Cancelar', alto: 50, alTocar: () => context.canPop() ? context.pop() : context.go('/registro/permisos')),
                const SizedBox(width: 10),
                Expanded(
                  child: Boton(
                    'Enviar solicitud',
                    primario: true,
                    alto: 50,
                    ancho: double.infinity,
                    cargando: _enviando,
                    alTocar: elegido == null || _enviando ? null : () => _enviar(dinero, vac, extra?.value),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Las fechas elegidas empiezan antes de la anticipacion y se marco «Es urgente».
  bool get _esExcepcion {
    final minimo = ref.read(_anticipacionProvider).value?.desde;
    final d = _desde;
    return _tipo == 'vacacion' && _urgente && minimo != null && d != null && d.compareTo(minimo) < 0;
  }

  List<Widget> _camposDias(String hoy, Vacaciones? vac, String? minimoVacacion) {
    final esVac = _tipo == 'vacacion';
    final pasados = ref.watch(_pasadosProvider).value;
    final minimoPasado = _minimoPasado(pasados, hoy);
    final cumple = ref.read(_cumpleProvider).value;
    final plazo = _plazo(ref.read(_anticipacionProvider).value);
    return [
      if (esVac)
        CajaInfo(
          '',
          icono: Icons.wb_sunny_outlined,
          rico: TextSpan(
            children: [
              // Sin permiso para ver su saldo (ADR-106) no se dice cuantos hay.
              if (vac != null && !vac.activosVisible)
                const TextSpan(text: 'Cuántos días te quedan lo informa RR.HH. Las vacaciones se piden con ')
              else ...[
                const TextSpan(text: 'Tu saldo es '),
                TextSpan(text: '${vac == null ? '—' : dias(vac.saldo)} días', style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
                const TextSpan(text: '. Las vacaciones se piden con '),
              ],
              TextSpan(text: '$plazo de anticipación', style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
              TextSpan(text: minimoVacacion != null ? ', para planificar: lo más pronto es el ${diaCorto(minimoVacacion)}.' : '.'),
            ],
          ),
        )
      else if (_esCumple)
        CajaInfo(
          '',
          icono: Icons.cake_outlined,
          rico: TextSpan(
            children: [
              const TextSpan(text: 'Tu medio día de cumpleaños: la '),
              const TextSpan(text: 'mañana o la tarde', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
              TextSpan(text: ' de un día que trabajes, hasta el ${cumple?.hasta == null ? '—' : diaCorto(cumple!.hasta!)}. Es con goce y no usa tus vacaciones.'),
            ],
          ),
        )
      else
        const CajaInfo(
          '',
          icono: Icons.work_outline_rounded,
          rico: TextSpan(
            children: [
              TextSpan(text: 'RR.HH. revisará y decidirá si el permiso es '),
              TextSpan(text: 'con goce, sin goce', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
              TextSpan(text: ' o '),
              TextSpan(text: 'licencia médica', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
              TextSpan(text: '.'),
            ],
          ),
        ),
      const SizedBox(height: 14),
      RangeCalendar(
        hoy: hoy,
        desde: _desde,
        hasta: _hasta,
        medioDia: _medio,
        resumen: _porHoras && _minutosHoras != null && _minutosHoras! > 0 ? horasTexto(_minutosHoras! / 60) : null,
        minimo: esVac && !_urgente ? minimoVacacion : minimoPasado,
        maximo: _esCumple ? cumple?.hasta : null,
        unSoloDia: _esCumple,
        noLaborables: _noLaborables,
        alCambiar: _fechas,
      ),
      // Los dias que ya pasaron (2026-12-02): hasta donde deja la regla, o RR.HH. los registra.
      if (!_esCumple && pasados != null && (!esVac || _urgente)) ...[
        const SizedBox(height: 8),
        Text(
          !pasados.puede
              ? 'Los días que ya pasaron no se piden aquí: RR.HH. los registra por ti.'
              : pasados.desde == null
                  ? 'Puedes pedir también días que ya pasaron.'
                  : pasados.desde!.compareTo(hoy) < 0
                      ? 'Puedes pedir días que ya pasaron hasta el ${diaCorto(pasados.desde!)}. Más atrás, los registra RR.HH.'
                      : 'Los días que ya pasaron no se piden aquí: RR.HH. los registra por ti.',
          style: AppText.pie.copyWith(fontWeight: FontWeight.w600),
        ),
      ],
      // Urgente (2026-11-18): antes de la anticipacion solo como excepcion, que decide el jefe o RR.HH.
      if (esVac && minimoVacacion != null) ...[
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: Text(
                _urgente ? 'Es urgente: tu jefe o RR.HH. decide. Cuenta en el motivo por qué.' : 'Es urgente: pedirla antes, como excepción',
                style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: AppColors.ink),
              ),
            ),
            const SizedBox(width: 10),
            Interruptor(
              valor: _urgente,
              etiqueta: 'Es urgente: pedirla antes, como excepción',
              alCambiar: (v) {
                setState(() {
                  _urgente = v;
                  final d = _desde;
                  if (!v && d != null && d.compareTo(minimoVacacion) < 0) {
                    _desde = null;
                    _hasta = null;
                    _previa = null;
                  }
                });
                if (_desde != null) _pedirPrevia();
              },
            ),
          ],
        ),
      ],
      const SizedBox(height: 14),
      // Lo que dura un dia (ADR-096): el dia completo, medio dia (la mañana o la tarde) o unas horas.
      // Las vacaciones van siempre por dias completos (2026-11-18).
      if (esVac) ...[
        if (_desde != null) Text('Las vacaciones se toman por días completos.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600)),
      ] else if (_unDia) ...[
        // El de cumpleanos (ADR-128) es siempre medio dia: solo se elige la mitad.
        if (!_esCumple)
        Campo(
          etiqueta: '¿Cuánto tiempo?',
          child: Segmentado(
            opciones: const ['Día completo', 'Medio día', 'Unas horas'],
            indice: const ['dias', 'medio', 'horas'].indexOf(_duracion),
            alElegir: (i) {
              setState(() {
                _duracion = const ['dias', 'medio', 'horas'][i];
                _toco = true;
              });
              _pedirHorario();
            },
          ),
        ),
        if (_medio && _diaCortoEntero != null) ...[
          const SizedBox(height: 10),
          Text('Ese día tu horario ya es de medio día: el permiso lo cubre entero, ${_diaCortoEntero!}.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600)),
        ] else if (_medio) ...[
          const SizedBox(height: 10),
          Segmentado(
            opciones: const ['Por la mañana', 'Por la tarde'],
            indice: _mitad == 'manana' ? 0 : 1,
            alElegir: (i) => setState(() => _mitad = i == 0 ? 'manana' : 'tarde'),
          ),
          if (_horasDeMitad(_mitad) != null) ...[
            const SizedBox(height: 6),
            Text('${_mitad == 'manana' ? 'La mañana' : 'La tarde'} de tu horario: ${_horasDeMitad(_mitad)}.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600)),
          ],
        ] else if (_porHoras) ...[
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: Campo(etiqueta: 'Sale a las', child: Boton(_saleTexto ?? 'Elegir', ancho: double.infinity, alTocar: () => _elegirHora(true)))),
              const SizedBox(width: 10),
              Expanded(child: Campo(etiqueta: 'Vuelve a las', child: Boton(_vuelveTexto ?? 'Elegir', ancho: double.infinity, alTocar: () => _elegirHora(false)))),
            ],
          ),
          if (_minutosHoras != null && _minutosHoras! > 0) ...[
            const SizedBox(height: 6),
            Text('Son ${horasTexto(_minutosHoras! / 60)} de tu horario, sin el almuerzo.', style: AppText.pie.copyWith(fontWeight: FontWeight.w700, color: AppColors.ink2)),
          ],
          if (_horarioTexto != null) ...[
            const SizedBox(height: 4),
            Text('Tu horario ese día: $_horarioTexto.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600)),
          ],
        ],
      ] else if (_desde != null)
        Text('Para pedir medio día o unas horas, elige un solo día.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600)),
      if (!esVac && !_esCumple) ...[
        const SizedBox(height: 14),
        Campo(
          etiqueta: 'Motivo (ayuda a RR.HH.)',
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final p in pistas.entries) ChipElegible(p.value, elegida: _pista == p.key, alTocar: () => setState(() => _pista = _pista == p.key ? null : p.key)),
            ],
          ),
        ),
      ],
      const SizedBox(height: 14),
      Campo(
        etiqueta: 'Motivo',
        child: Entrada(controlador: _motivo, lineas: 3, hint: esVac || _esCumple ? 'Opcional' : 'Cuéntale a tu jefe el motivo', alCambiar: (_) => setState(() => _toco = true)),
      ),
      if (!esVac && !_esCumple) ...[
        const SizedBox(height: 8),
        Text('Si es por salud, RR.HH. te puede pedir el certificado médico para registrarlo como licencia.', style: AppText.pie.copyWith(fontWeight: FontWeight.w600, height: 1.4)),
      ],
    ];
  }

  /// Horas extra: el mes con flechas, los dias con horas de mas (solo se eligen los pedibles), las horas y el motivo.
  List<Widget> _camposHoras(String hoy, AsyncValue<MesHorasExtra>? extra) {
    final mes = deIso('${_mesExtra ?? hoy.substring(0, 7)}-01');
    final esActual = _mesExtra == hoy.substring(0, 7);
    final datos = extra?.value;
    final elegido = datos?.dias.where((d) => d.fecha == _diaExtra).firstOrNull;
    return [
      const CajaInfo(
        '',
        icono: Icons.more_time_rounded,
        rico: TextSpan(
          children: [
            TextSpan(text: 'Solo los días en que '),
            TextSpan(text: 'marcaste de más', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
            TextSpan(text: '. RR.HH. aprueba y se paga en la boleta del mes, '),
            TextSpan(text: 'al doble', style: TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
            TextSpan(text: ' (domingos y feriados con su recargo).'),
          ],
        ),
      ),
      const SizedBox(height: 6),
      Row(
        children: [
          Expanded(child: Text(mesTexto(mes), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900))),
          BotonIcono(Icons.chevron_left_rounded, etiqueta: 'Mes anterior', tam: 26, alTocar: () => _moverMesExtra(-1)),
          Opacity(
            opacity: esActual ? .35 : 1,
            child: BotonIcono(Icons.chevron_right_rounded, etiqueta: 'Mes siguiente', tam: 26, alTocar: esActual ? null : () => _moverMesExtra(1)),
          ),
        ],
      ),
      if (extra == null || extra.isLoading)
        const Esqueleto(alto: 120, margin: EdgeInsets.zero)
      else if (extra.hasError)
        ErrorConReintento(extra.error!, alReintentar: () => ref.invalidate(diasHorasExtraProvider(_mesExtra!)))
      else if (datos!.dias.isEmpty)
        Vacio('Este mes no tienes días con horas de más (menos de ${datos.minimoMin} minutos no cuentan).', margin: EdgeInsets.zero)
      else
        Container(
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (var i = 0; i < datos.dias.length; i++)
                Container(
                  decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null),
                  child: _FilaDiaExtra(dia: datos.dias[i], elegido: _diaExtra == datos.dias[i].fecha, alTocar: datos.dias[i].puedePedir ? () => _elegirDiaExtra(datos.dias[i]) : null),
                ),
            ],
          ),
        ),
      if (elegido != null) ...[
        const SizedBox(height: 14),
        Campo(
          etiqueta: 'Horas a pedir (de ${horasTexto(elegido.horasPedibles)} que puedes pedir ese día)',
          child: Entrada(
            controlador: _horas,
            grande: true,
            teclado: const TextInputType.numberWithOptions(decimal: true),
            formateadores: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
            alCambiar: (_) => setState(() => _toco = true),
          ),
        ),
        const SizedBox(height: 14),
        Campo(
          etiqueta: 'Motivo',
          child: Entrada(controlador: _motivo, lineas: 2, hint: 'Qué hiciste en esas horas', alCambiar: (_) => setState(() => _toco = true)),
        ),
      ],
      if (datos != null) ...[
        const SizedBox(height: 8),
        Text(
          'Reglas: ${datos.topeDiaHoras > 0 ? 'hasta ${horasTexto(datos.topeDiaHoras)} por día${datos.topeAplicaFestivos ? '' : ' (sin tope en domingos y feriados)'}' : 'sin tope por día'}, '
          'menos de ${datos.minimoMin} min no cuentan, se redondea a ${datos.redondeoMin} min y se puede pedir hasta ${datos.plazoDias} días después.',
          style: AppText.pie.copyWith(fontWeight: FontWeight.w600, height: 1.4),
        ),
      ],
    ];
  }

  List<Widget> _camposDinero(MioDinero? dinero) {
    final prestamo = _tipo == 'prestamo';
    final maximo = dinero?.maximo(prestamo: prestamo);
    final cuotas = [2, 3, 4, 6, 10, 12, 18, 24].where((c) => c <= (dinero?.cuotasMaximas ?? 12)).toList();
    // Con las reglas de RR.HH. (ADR-074): los dias del mes y la cuota maxima tambien se dicen.
    final el = dinero?.elegibilidad?.conReglas == true ? dinero!.elegibilidad! : null;
    const fuerte = TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink);
    return [
      CajaInfo(
        '',
        icono: prestamo ? Icons.payments_outlined : Icons.account_balance_wallet_outlined,
        rico: TextSpan(
          children: prestamo
              ? [
                  const TextSpan(text: 'Se descuenta en '),
                  const TextSpan(text: 'cuotas mensuales', style: fuerte),
                  const TextSpan(text: ' de tu sueldo. '),
                  if (maximo != null) ...[
                    const TextSpan(text: 'Máximo '),
                    TextSpan(text: bs(maximo), style: fuerte),
                    TextSpan(text: ' y hasta ${dinero!.cuotasMaximas} cuotas'),
                    if (el?.prestamo.cuotaMaxBs != null) ...[const TextSpan(text: ', con cuotas de hasta '), TextSpan(text: bs(el!.prestamo.cuotaMaxBs!), style: fuerte), const TextSpan(text: ' al mes')],
                    const TextSpan(text: '.'),
                  ],
                ]
              : [
                  const TextSpan(text: 'Es una parte de tu sueldo del mes. Se '),
                  const TextSpan(text: 'descuenta entero', style: fuerte),
                  const TextSpan(text: ' en la próxima planilla. '),
                  if (maximo != null) ...[
                    const TextSpan(text: 'Máximo '),
                    TextSpan(text: bs(maximo), style: fuerte),
                    const TextSpan(text: '.'),
                  ],
                  if (el != null && (el.anticipo.diaDesde > 1 || el.anticipo.diaHasta < 31))
                    TextSpan(text: ' Puedes pedirlo del ${el.anticipo.diaDesde} al ${el.anticipo.diaHasta} de cada mes.'),
                ],
        ),
      ),
      const SizedBox(height: 14),
      Campo(
        etiqueta: 'Monto (Bs)',
        child: Entrada(
          controlador: _monto,
          grande: true,
          teclado: const TextInputType.numberWithOptions(decimal: true),
          formateadores: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
          alCambiar: (_) => setState(() => _toco = true),
        ),
      ),
      const SizedBox(height: 14),
      if (!prestamo)
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final m in const [500, 1000, 1500, 2000])
              ChipElegible(bs(m), elegida: _montoNum == m, alTocar: () => setState(() {
                _monto.text = '$m';
                _toco = true;
              })),
          ],
        )
      else
        Campo(
          etiqueta: 'Número de cuotas',
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final c in cuotas) ChipElegible('$c', elegida: _cuotas == c, alTocar: () => setState(() => _cuotas = c)),
            ],
          ),
        ),
      const SizedBox(height: 14),
      Campo(etiqueta: 'Motivo', child: Entrada(controlador: _motivo, lineas: 2, hint: 'Opcional')),
    ];
  }
}

/// Un dia con horas de mas: fecha, cuanto se marco, cuanto se puede pedir (o por que no) y las horas a la derecha.
class _FilaDiaExtra extends StatelessWidget {
  const _FilaDiaExtra({required this.dia, required this.elegido, required this.alTocar});
  final DiaHoraExtra dia;
  final bool elegido;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final d = deIso(dia.fecha);
    final s = dia.solicitud;
    final detalle = dia.puedePedir
        ? 'Puedes pedir ${horasTexto(dia.horasPedibles)}, ${dia.factorTexto}${dia.montoEstimado != null ? ' · aprox. ${bs(dia.montoEstimado!)}' : ''}'
        : s != null
            ? '${dia.motivoNo ?? 'Ya pedido'}: ${horasTexto(s.horas)}${s.aprobada ? ' aprobadas' : ''}'
            : (dia.motivoNo ?? 'No se puede pedir');
    return Semantics(
      button: alTocar != null,
      selected: elegido,
      label: '${diaCorto(dia.fecha)}, ${dia.tipoTexto}',
      child: InkWell(
        onTap: alTocar,
        child: Opacity(
          opacity: alTocar == null ? .55 : 1,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            color: elegido ? AppColors.blueBg : null,
            child: Row(
              children: [
                SizedBox(
                  width: 52,
                  child: Column(
                    children: [
                      Text(dowCorto(d), style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
                      Text('${d.day}', style: AppText.num(20, FontWeight.w900, height: 1.1)),
                      Text(dia.tipoTexto.replaceFirst('Día ', ''), style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Marcaste ${horasTexto(dia.horasMarcadas)} de más', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                      Text(detalle, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.mute, height: 1.3)),
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                Text(dia.puedePedir ? horasTexto(dia.horasPedibles) : '—', style: AppText.num(14, FontWeight.w900, color: elegido ? AppColors.blue : AppColors.ink)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Lo mas pronto que se puede salir de vacaciones (GET /vacaciones/anticipacion).
/// El medio dia de cumpleanos (ADR-128): GET /permisos/cumpleanos.
final _cumpleProvider = FutureProvider.autoDispose<({bool abierta, bool pedido, String? desde, String? hasta})>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/permisos/cumpleanos');
  return (abierta: r['abierta'] == true, pedido: r['pedido'] != null, desde: fechaDe(r['desde']), hasta: fechaDe(r['hasta']));
});

/// Los dias que ya pasaron (2026-12-02): sin el permiso «Pedir permisos de dias pasados», desde
/// hoy; con el, hasta los dias habiles atras que eligio RR.HH. (`desde` null = sin limite).
final _pasadosProvider = FutureProvider<({bool puede, String? desde, String hoy})>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/permisos/pasados');
  return (puede: r['puede'] == true, desde: fechaDe(r['desde']), hoy: fechaDe(r['hoy']) ?? iso(DateTime.now()));
});

final _anticipacionProvider = FutureProvider<({int dias, bool corridos, String? desde})>((ref) async {
  final r = await ref.watch(apiProvider).get<Json>('/vacaciones/anticipacion');
  return (dias: entero(r['dias'] ?? r['diasHabiles']), corridos: r['corridos'] == true, desde: fechaDe(r['desde']));
});

/// "una semana", "7 días" o "3 días hábiles" (2026-11-18: la regla es una semana corrida).
String _plazo(({int dias, bool corridos, String? desde})? a) {
  if (a == null) return 'una semana';
  if (!a.corridos) return '${a.dias} días hábiles';
  return a.dias == 7 ? 'una semana' : '${a.dias} días';
}

class _Tipo {
  _Tipo(this.k, this.t, this.d, this.icono, this.tono, {this.bloqueo});
  final String k;
  final String t;
  final String d;
  final IconData icono;
  final TonoChip tono;

  /// Por que no se puede elegir (RR.HH. lo bloqueo o la persona no cumple), o null.
  final String? bloqueo;
}

/// Anticipos y prestamos (7.8): bloqueado si RR.HH. apago el permiso o si
/// la persona no entra en las reglas que ya dice `/adelantos/mio`.
String? _bloqueoDinero(Usuario? u, MioDinero? d, {required bool prestamo}) {
  final tipo = prestamo ? 'préstamos' : 'anticipos';
  if (u != null && !u.tiene(prestamo ? 'prestamos.pedir' : 'adelantos.pedir')) return 'RR.HH. no está recibiendo solicitudes de $tipo por ahora.';
  if (d == null) return null;
  if (prestamo && d.cuotasMaximas <= 1) return 'Todavía no tienes habilitado pedir préstamos en cuotas.';
  if (!prestamo && d.soloPrestamos) return 'Solo puedes pedir préstamos en cuotas.';
  // Las reglas de RR.HH. (ADR-074) mandan cuando estan prendidas.
  final el = d.elegibilidad;
  if (el != null && el.conReglas) {
    final t = prestamo ? el.prestamo : el.anticipo;
    return t.permitido ? null : (t.motivo ?? 'Por ahora no puedes pedir.');
  }
  return d.porQueNo;
}

/// `.nvst h3`: numero en circulo azul claro + titulo 16 w900.
class _Paso extends StatelessWidget {
  const _Paso({required this.n, required this.titulo});
  final int n;
  final String titulo;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(0, 26, 0, 12),
    child: Row(
      children: [
        Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: const BoxDecoration(color: AppColors.blueBg, shape: BoxShape.circle),
          child: Text('$n', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: AppColors.blue)),
        ),
        const SizedBox(width: 10),
        Text(titulo, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
      ],
    ),
  );
}

/// Una fila de tipo. Bloqueado: al 60 %, sin tocar y con la etiqueta "Bloqueado" (`.lockb`).
class _FilaTipo extends StatelessWidget {
  const _FilaTipo({required this.tipo, required this.alTocar});
  final _Tipo tipo;
  final VoidCallback? alTocar;
  @override
  Widget build(BuildContext context) {
    final (bg, ink) = StatusChip.colores(tipo.tono);
    final bloqueado = tipo.bloqueo != null;
    return Semantics(
      button: !bloqueado,
      label: bloqueado ? '${tipo.t}, bloqueado: ${tipo.bloqueo}' : tipo.t,
      child: Opacity(
        opacity: bloqueado ? .6 : 1,
        child: InkWell(
          onTap: alTocar,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            child: Row(
              children: [
                Container(width: 38, height: 38, decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)), child: Icon(tipo.icono, size: 20, color: ink)),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(tipo.t, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
                      Text(tipo.d, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.mute, height: 1.3)),
                    ],
                  ),
                ),
                if (bloqueado)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(color: AppColors.oraBg, borderRadius: BorderRadius.circular(999)),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.lock_rounded, size: 12, color: AppColors.oraInk),
                        SizedBox(width: 4),
                        Text('Bloqueado', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900, color: AppColors.oraInk)),
                      ],
                    ),
                  )
                else
                  const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// `.nvpick`: franja azul clara con el tipo elegido y "Cambiar" (animacion pop).
class _Elegido extends StatelessWidget {
  const _Elegido({required this.tipo, required this.alCambiar});
  final _Tipo tipo;
  final VoidCallback alCambiar;
  @override
  Widget build(BuildContext context) {
    final (_, ink) = StatusChip.colores(tipo.tono);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: .97, end: 1),
      duration: const Duration(milliseconds: 300),
      curve: AppCurves.spring,
      // La curva spring rebota por encima de 1: la opacidad se recorta a 0..1.
      builder: (_, s, child) => Transform.scale(scale: s, child: Opacity(opacity: ((s - .97) / .03 * .4 + .6).clamp(0.0, 1.0), child: child)),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: AppColors.blueBg, borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFBFD4FB))),
        child: Row(
          children: [
            Container(width: 38, height: 38, decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(10)), child: Icon(tipo.icono, size: 20, color: ink)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(tipo.t, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.blue)),
                  Text(tipo.d, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.ink2, height: 1.3)),
                ],
              ),
            ),
            Enlace('Cambiar', tam: 13.5, alTocar: alCambiar),
          ],
        ),
      ),
    );
  }
}

/// `.nvin`: fade + subir 8 px, 350 ms.
class _Aparece extends StatelessWidget {
  const _Aparece({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final reducir = MediaQuery.disableAnimationsOf(context);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: reducir ? 1 : 0, end: 1),
      duration: const Duration(milliseconds: 350),
      curve: AppCurves.ease,
      builder: (_, v, child) => Opacity(opacity: v, child: Transform.translate(offset: Offset(0, 8 * (1 - v)), child: child)),
      child: child,
    );
  }
}
