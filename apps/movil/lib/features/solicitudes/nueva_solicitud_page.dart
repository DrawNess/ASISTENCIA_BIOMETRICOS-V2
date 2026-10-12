import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Nueva solicitud (ADR-063): un permiso (RR.HH. elige el tipo al aprobar),
/// vacaciones (con anticipación y saldo), un anticipo o un préstamo.
class NuevaSolicitudPage extends ConsumerStatefulWidget {
  const NuevaSolicitudPage({super.key, this.que});
  final String? que;
  @override
  ConsumerState<NuevaSolicitudPage> createState() => _NuevaSolicitudPageState();
}

class _NuevaSolicitudPageState extends ConsumerState<NuevaSolicitudPage> {
  late String _que = widget.que ?? 'permiso';
  String? _pista;
  DateTimeRange? _fechas;
  bool _medioDia = false;
  final _motivo = TextEditingController();
  final _monto = TextEditingController();
  int _cuotas = 2;
  bool _enviando = false;
  String? _error;
  PreviaVacacion? _previa;
  bool _calculando = false;
  String? _anticipacionDesde;

  bool get _esDinero => _que == 'anticipo' || _que == 'prestamo';

  @override
  void initState() {
    super.initState();
    _cargarAnticipacion();
  }

  Future<void> _cargarAnticipacion() async {
    try {
      final r = await ref.read(apiProvider).get<Json>('/vacaciones/anticipacion');
      if (mounted) setState(() => _anticipacionDesde = fechaDe(r['desde']));
    } catch (_) {}
  }

  Future<void> _elegirFechas(String hoy) async {
    final base = deIso(hoy);
    final primero = _que == 'vacacion' && _anticipacionDesde != null
        ? deIso(_anticipacionDesde!)
        : base.subtract(const Duration(days: 60));
    final r = await showDateRangePicker(
      context: context,
      firstDate: primero,
      lastDate: base.add(const Duration(days: 400)),
      initialDateRange: _fechas != null && !_fechas!.start.isBefore(primero) ? _fechas : null,
      helpText: _que == 'vacacion' ? 'Días de vacaciones' : 'Días del permiso',
      saveText: 'Listo',
    );
    if (r == null) return;
    setState(() {
      _fechas = r;
      if (r.start != r.end) _medioDia = false;
    });
    await _calcularPrevia();
  }

  Future<void> _calcularPrevia() async {
    if (_que != 'vacacion' || _fechas == null) {
      setState(() => _previa = null);
      return;
    }
    setState(() => _calculando = true);
    try {
      final r = await ref
          .read(apiProvider)
          .get<Json>(
            '/vacaciones/previa',
            query: {
              'tipo': 'vacacion',
              'desde': iso(_fechas!.start),
              'hasta': iso(_fechas!.end),
              'medioDia': _medioDia ? '1' : '0',
            },
          );
      if (mounted) setState(() => _previa = PreviaVacacion.desde(r));
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _calculando = false);
    }
  }

  Future<void> _enviar(MioDinero? dinero) async {
    setState(() {
      _error = null;
      _enviando = true;
    });
    try {
      final api = ref.read(apiProvider);
      if (_esDinero) {
        final monto = double.tryParse(_monto.text.replaceAll(',', '.')) ?? 0;
        if (monto <= 0) throw StateError('Escribe el monto.');
        final r = await api.post<Json>('/adelantos', {
          'monto': monto,
          'motivo': _motivo.text.trim(),
          'cuotas': _que == 'prestamo' ? _cuotas : 1,
        });
        refrescarTodo(ref);
        if (mounted) context.pushReplacement('/solicitudes/adelanto/${entero(r['id'])}');
      } else {
        if (_fechas == null) throw StateError('Elige los días.');
        final r = await api.post<Json>('/permisos', {
          'tipo': _que,
          if (_que == 'permiso' && _pista != null) 'pista': _pista,
          'fechaDesde': iso(_fechas!.start),
          'fechaHasta': iso(_fechas!.end),
          'medioDia': _medioDia,
          'motivo': _motivo.text.trim(),
        });
        refrescarTodo(ref);
        if (mounted) context.pushReplacement('/solicitudes/permiso/${entero(r['id'])}');
      }
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final dinero = ref.watch(mioDineroProvider).value;
    final opciones = <String, String>{
      'permiso': 'Permiso',
      'vacacion': 'Vacaciones',
      if (u?.tiene('adelantos.pedir') ?? false) 'anticipo': 'Anticipo de sueldo',
      if (u?.tiene('prestamos.pedir') ?? false) 'prestamo': 'Préstamo en cuotas',
    };
    final bloqueada = _que == 'vacacion' && (_previa?.bloqueos.isNotEmpty ?? false);
    final listo =
        !_enviando &&
        _motivo.text.trim().length >= 3 &&
        (_esDinero
            ? (dinero?.puede ?? false) && _monto.text.isNotEmpty
            : _fechas != null && !bloqueada && !_calculando);

    return Scaffold(
      appBar: AppBar(title: const Text('Nueva solicitud')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DropdownButtonFormField<String>(
            initialValue: opciones.containsKey(_que) ? _que : 'permiso',
            decoration: const InputDecoration(labelText: '¿Qué necesitas?'),
            items: [for (final e in opciones.entries) DropdownMenuItem(value: e.key, child: Text(e.value))],
            onChanged: (v) => setState(() {
              _que = v ?? 'permiso';
              _error = null;
              _previa = null;
              _fechas = null;
              _medioDia = false;
            }),
          ),
          const SizedBox(height: 16),
          if (_esDinero) ..._dinero(dinero) else ..._dias(hoy),
          const SizedBox(height: 14),
          TextField(
            controller: _motivo,
            maxLines: 3,
            minLines: 2,
            maxLength: 500,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: _esDinero ? '¿Para qué es?' : 'Motivo', alignLabelWithHint: true),
          ),
          if (_error != null) ...[const SizedBox(height: 8), Aviso(_error!, tono: 'mal')],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: listo ? () => _enviar(dinero) : null,
            child: _enviando
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white),
                  )
                : const Text('Enviar'),
          ),
        ],
      ),
    );
  }

  List<Widget> _dias(String hoy) => [
    if (_que == 'permiso') ...[
      const Text('¿De qué se trata? (opcional, orienta a RR.HH.)', style: TextStyle(color: Gx.apagado)),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final p in pistas.entries)
            ChoiceChip(
              label: Text(p.value),
              selected: _pista == p.key,
              onSelected: (s) => setState(() => _pista = s ? p.key : null),
            ),
        ],
      ),
      const SizedBox(height: 8),
      const Aviso('Si es con goce, sin goce, licencia médica o a cuenta de vacación lo decide RR.HH. al aprobar.'),
      const SizedBox(height: 14),
    ],
    if (_que == 'vacacion' && _anticipacionDesde != null) ...[
      Aviso('Las vacaciones se piden con anticipación: puedes salir desde el ${corta(_anticipacionDesde!)}.'),
      const SizedBox(height: 14),
    ],
    OutlinedButton.icon(
      onPressed: () => _elegirFechas(hoy),
      icon: const Icon(Icons.date_range_rounded),
      label: Text(_fechas == null ? 'Elegir los días' : rango(iso(_fechas!.start), iso(_fechas!.end))),
    ),
    if (_fechas != null && _fechas!.start == _fechas!.end)
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: const Text('Medio día'),
        value: _medioDia,
        onChanged: (v) {
          setState(() => _medioDia = v);
          _calcularPrevia();
        },
      ),
    if (_que == 'vacacion' && _calculando)
      const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator()),
    if (_que == 'vacacion' && _previa != null && _previa!.aplica) ...[
      const SizedBox(height: 12),
      Tarjeta(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${dias(_previa!.diasHabiles)} días hábiles',
              style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy, fontSize: 16),
            ),
            const SizedBox(height: 4),
            Text(
              'Tienes ${dias(_previa!.saldoActual)} días${_previa!.enTramite > 0 ? ' (${dias(_previa!.enTramite)} ya pedidos)' : ''}. Te quedarían ${dias(_previa!.saldoDespues)}.',
              style: const TextStyle(color: Gx.apagado),
            ),
          ],
        ),
      ),
      for (final b in _previa!.bloqueos)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Aviso(b, tono: 'mal'),
        ),
      for (final a in _previa!.avisos)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Aviso(a, tono: 'espera'),
        ),
    ],
  ];

  List<Widget> _dinero(MioDinero? d) {
    if (d == null) return [const Cargando()];
    if (!d.puede) return [Aviso(d.motivo ?? 'Ahora no puedes pedir un anticipo ni un préstamo.', tono: 'espera')];
    final monto = double.tryParse(_monto.text.replaceAll(',', '.')) ?? 0;
    final maxCuotas = d.cuotasMaximas < 2 ? 2 : d.cuotasMaximas;
    if (_cuotas > maxCuotas) _cuotas = maxCuotas;
    return [
      Aviso(
        'Puedes pedir hasta ${bs(d.disponible)}. Lo aprueba RR.HH., lo acepta contabilidad y lo paga Tesorería; se descuenta de tu sueldo${_que == 'prestamo' ? ' en cuotas mensuales' : ' del mes'}.',
      ),
      const SizedBox(height: 14),
      TextField(
        controller: _monto,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.,]'))],
        onChanged: (_) => setState(() {}),
        decoration: const InputDecoration(labelText: 'Monto', prefixText: 'Bs '),
      ),
      if (monto > d.disponible)
        const Padding(
          padding: EdgeInsets.only(top: 8),
          child: Aviso('Pasa lo que puedes pedir.', tono: 'mal'),
        ),
      if (_que == 'prestamo') ...[
        const SizedBox(height: 14),
        DropdownButtonFormField<int>(
          initialValue: _cuotas,
          decoration: const InputDecoration(labelText: 'Cuotas mensuales'),
          items: [for (var i = 2; i <= maxCuotas; i++) DropdownMenuItem(value: i, child: Text('$i cuotas'))],
          onChanged: (v) => setState(() => _cuotas = v ?? 2),
        ),
        if (monto > 0)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('Unos ${bs(monto / _cuotas)} por mes.', style: const TextStyle(color: Gx.apagado)),
          ),
      ],
    ];
  }
}
