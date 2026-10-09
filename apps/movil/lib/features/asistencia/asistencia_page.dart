import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Mi asistencia, mes por mes: lo que marqué cada día y cómo quedó.
class AsistenciaPage extends ConsumerStatefulWidget {
  const AsistenciaPage({super.key});
  @override
  ConsumerState<AsistenciaPage> createState() => _AsistenciaPageState();
}

class _AsistenciaPageState extends ConsumerState<AsistenciaPage> {
  String? _mes;

  @override
  Widget build(BuildContext context) {
    final hoy = ref.watch(hoyProvider).value;
    final u = ref.watch(usuarioProvider);
    if (hoy == null || u == null) return const Scaffold(body: Cargando());
    final mes = _mes ?? hoy.substring(0, 7);
    final esActual = mes == hoy.substring(0, 7);
    final datos = ref.watch(asistenciaMesProvider(mes));
    final fuera = u.tiene('marcas.fuera')
        ? ref.watch(misMarcasFueraProvider(mes)).value ?? const <MarcaFuera>[]
        : const <MarcaFuera>[];

    void mover(int delta) {
      final d = deIso('$mes-01');
      setState(() => _mes = isoMes(DateTime(d.year, d.month + delta, 1)));
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Mis fichajes')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(asistenciaMesProvider(mes));
          ref.invalidate(misMarcasFueraProvider(mes));
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            Row(
              children: [
                IconButton(onPressed: () => mover(-1), icon: const Icon(Icons.chevron_left_rounded)),
                Expanded(
                  child: Text(
                    mesTexto(deIso('$mes-01')),
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Gx.navy),
                  ),
                ),
                IconButton(onPressed: esActual ? null : () => mover(1), icon: const Icon(Icons.chevron_right_rounded)),
              ],
            ),
            ...datos.when(
              loading: () => [const Cargando()],
              error: (e, _) => [ErrorConReintento(e, alReintentar: () => ref.invalidate(asistenciaMesProvider(mes)))],
              data: (m) {
                if (!m.vinculado) return [const Vacio('Tu cuenta no está vinculada a una ficha de empleado.')];
                final dias = m.dias.where((d) => d.fecha.compareTo(hoy) <= 0).toList().reversed.toList();
                return [
                  if (m.resumen != null) _Resumen(r: m.resumen!),
                  if (fuera.isNotEmpty) ...[
                    const Seccion('Marcas desde el celular'),
                    for (final f in fuera)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _MarcaFueraFila(m: f),
                      ),
                  ],
                  const Seccion('Día por día'),
                  if (dias.isEmpty) const Vacio('Todavía no hay días en este mes.'),
                  for (final d in dias) _DiaFila(d: d, alTocar: () => _verDia(d)),
                ];
              },
            ),
          ],
        ),
      ),
    );
  }

  void _verDia(DiaAsistencia d) => abrirDia(context, d);
}

/// El detalle de un día (lo esperado, lo marcado y de dónde salió cada marca), en una hoja.
void abrirDia(BuildContext context, DiaAsistencia d) {
  showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _DiaDetalle(d: d),
  );
}

class _Resumen extends StatelessWidget {
  const _Resumen({required this.r});
  final ResumenAsistencia r;

  @override
  Widget build(BuildContext context) {
    Widget dato(String n, String t, [Color c = Gx.navy]) => Expanded(
      child: Column(
        children: [
          Text(
            n,
            style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: c),
          ),
          Text(
            t,
            textAlign: TextAlign.center,
            style: const TextStyle(color: Gx.apagado, fontSize: 12),
          ),
        ],
      ),
    );
    return Tarjeta(
      child: Row(
        children: [
          dato('${r.diasConMarca}', 'días\nmarcados'),
          dato('${r.faltas}', 'faltas', r.faltas > 0 ? Gx.peligro : Gx.navy),
          dato(
            '${r.retrasoCantidad}',
            'retrasos\n(${r.retrasoMinutos} min)',
            r.retrasoCantidad > 0 ? Gx.aviso : Gx.navy,
          ),
          dato(dias(r.horasTrabajadas), 'horas\ntrabajadas'),
        ],
      ),
    );
  }
}

(String, String) _estado(DiaAsistencia d) {
  if (d.permiso) return (tiposPermiso[d.permisoTipo] ?? 'Permiso', 'info');
  if (d.feriado != null) return ('Feriado', 'neutro');
  if (!d.laborable) return (d.marcas.isEmpty ? 'Descanso' : 'Descanso trabajado', 'neutro');
  if (d.falta) return ('Falta', 'mal');
  if (d.revisar) return ('Para revisar', 'espera');
  if (d.retrasoMin > 0) return ('${d.retrasoMin} min tarde', 'espera');
  return ('Completo', 'bien');
}

class _DiaFila extends StatelessWidget {
  const _DiaFila({required this.d, required this.alTocar});
  final DiaAsistencia d;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) {
    final (t, tono) = _estado(d);
    final dia = deIso(d.fecha);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Tarjeta(
        alTocar: alTocar,
        relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Row(
          children: [
            SizedBox(
              width: 44,
              child: Column(
                children: [
                  Text(diaSemanaCorto(d.fecha), style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                  Text(
                    '${dia.day}',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Gx.navy),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                d.marcas.isEmpty ? 'Sin marcas' : d.marcas.join('   '),
                style: TextStyle(
                  color: d.marcas.isEmpty ? Gx.apagado : Gx.tinta,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ),
            Pildora.estado(t, tono),
          ],
        ),
      ),
    );
  }
}

/// El detalle de un día: lo esperado, lo marcado y de dónde salió cada marca.
class _DiaDetalle extends ConsumerWidget {
  const _DiaDetalle({required this.d});
  final DiaAsistencia d;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final marcas = ref.watch(_marcasDelDiaProvider(d.fecha));
    final (t, tono) = _estado(d);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    larga(d.fecha),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Gx.navy),
                  ),
                ),
                Pildora.estado(t, tono),
              ],
            ),
            if (d.turno != null) Text(d.turno!, style: const TextStyle(color: Gx.apagado)),
            const SizedBox(height: 14),
            for (final a in d.asignaciones)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Expanded(child: Text(a.nombre)),
                    Text('esperado ${a.esperado}', style: const TextStyle(color: Gx.apagado)),
                    const SizedBox(width: 12),
                    SizedBox(
                      width: 56,
                      child: Text(
                        a.marca ?? '--',
                        textAlign: TextAlign.end,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            if (d.horasEsperadas > 0) ...[
              const Divider(height: 20),
              Text(
                'Trabajaste ${dias(d.horasTrabajadas)} h de ${dias(d.horasEsperadas)} h${d.extrasHoras > 0 ? ' (+${dias(d.extrasHoras)} h extra)' : ''}.',
              ),
            ],
            const SizedBox(height: 14),
            const Text(
              'Marcas del día',
              style: TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
            ),
            const SizedBox(height: 6),
            marcas.when(
              loading: () => const LinearProgressIndicator(),
              error: (e, _) => Text(describirError(e)),
              data: (ms) => ms.isEmpty
                  ? const Text('No hay marcas este día.', style: TextStyle(color: Gx.apagado))
                  : Column(
                      children: [
                        for (final m in ms)
                          ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(
                              m.origen == 'movil'
                                  ? Icons.phone_android_rounded
                                  : (m.origen == 'manual' ? Icons.edit_note_rounded : Icons.fingerprint_rounded),
                              color: Gx.primario,
                            ),
                            title: Text(
                              m.hora.length >= 5 ? m.hora.substring(0, 5) : m.hora,
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            subtitle: Text([m.deDonde, if (m.motivo != null) m.motivo!].join(' · ')),
                          ),
                      ],
                    ),
            ),
            if (d.permisoId != null) ...[
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () {
                  Navigator.pop(context);
                  context.push('/solicitudes/permiso/${d.permisoId}');
                },
                child: const Text('Ver el permiso'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

final _marcasDelDiaProvider = FutureProvider.family<List<MarcaDelDia>, String>((ref, fecha) async {
  final r = await ref.watch(apiProvider).get<Json>('/mi-asistencia/dia', query: {'fecha': fecha});
  return lista(r['marcas']).map(MarcaDelDia.desde).toList();
});

class _MarcaFueraFila extends StatelessWidget {
  const _MarcaFueraFila({required this.m});
  final MarcaFuera m;

  @override
  Widget build(BuildContext context) {
    final tono = switch (m.estado) {
      'aceptada' => 'bien',
      'rechazada' => 'mal',
      _ => 'espera',
    };
    return Tarjeta(
      relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      alTocar: m.mapa.isEmpty ? null : () => launchUrl(Uri.parse(m.mapa), mode: LaunchMode.externalApplication),
      child: Row(
        children: [
          FotoApi(
            m.foto,
            ancho: 44,
            alto: 44,
            radio: 22,
            alternativa: const CircleAvatar(radius: 22, child: Icon(Icons.phone_android_rounded)),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${diaMes(m.fecha)}, ${m.hora}', style: const TextStyle(fontWeight: FontWeight.w700)),
                Text(
                  m.estado == 'rechazada' && m.motivoRechazo != null
                      ? 'Rechazada: ${m.motivoRechazo}'
                      : 'Precisión ${m.precisionM} m${m.alertas.isNotEmpty ? ' · ${m.alertas.length} alerta(s)' : ''}',
                  style: const TextStyle(color: Gx.apagado, fontSize: 12),
                ),
              ],
            ),
          ),
          Pildora.estado(m.estadoTexto, tono),
        ],
      ),
    );
  }
}
