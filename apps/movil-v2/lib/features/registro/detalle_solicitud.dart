import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import 'permisos_tab.dart' show Pasos;
import 'registro_page.dart';

/// El detalle de una solicitud por aprobar (ADR-085): quien pide, que pide,
/// cuantos dias habiles, el motivo entero, por donde va y el hilo de mensajes,
/// con Rechazar y Aprobar al pie. Antes la tarjeta de "Por aprobar" solo tenia
/// los dos botones y el jefe decidia a ciegas.
///
/// Devuelve true si desde la hoja se aprobo o rechazo (la tarjeta se va).
Future<bool?> verDetallePermiso(BuildContext context, WidgetRef ref, Permiso p) {
  return mostrarHoja<bool>(
    context,
    titulo: p.tipoTexto,
    constructor: (ctx) => _DetallePermiso(inicial: p, ap: Aprobaciones(ref), api: ref.read(apiProvider)),
  );
}

class _DetallePermiso extends StatefulWidget {
  const _DetallePermiso({required this.inicial, required this.ap, required this.api});
  final Permiso inicial;
  final Aprobaciones ap;
  final Api api;

  @override
  State<_DetallePermiso> createState() => _DetallePermisoState();
}

class _DetallePermisoState extends State<_DetallePermiso> {
  late Permiso _p = widget.inicial;
  String? _area;
  String? _sucursal;
  bool _cargando = true;
  bool _ocupado = false;

  @override
  void initState() {
    super.initState();
    _cargar();
  }

  /// `GET /permisos/:id`: lo mismo que la bandeja mas el hilo, el area y quien aprobo.
  Future<void> _cargar() async {
    try {
      final j = await widget.api.get<Json>('/permisos/${widget.inicial.id}');
      if (!mounted) return;
      setState(() {
        _p = Permiso.desde(j);
        _area = texto(mapa(j['area'])?['nombre']);
        _sucursal = texto(mapa(mapa(j['empleado'])?['sucursal'])?['nombre']);
        _cargando = false;
      });
    } catch (_) {
      if (mounted) setState(() => _cargando = false);
    }
  }

  Future<void> _hacer(Future<bool> Function() f) async {
    setState(() => _ocupado = true);
    final ok = await f();
    if (!mounted) return;
    setState(() => _ocupado = false);
    if (ok) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final p = _p;
    final donde = [?_area, ?_sucursal].join(' · ');
    final pista = p.pista != null ? pistas[p.pista!] : null;
    // Medio dia con su mitad o unas horas (ADR-096).
    final fechas = p.cuandoTexto;
    final habiles = p.dias;
    final cuanto = p.porHoras ? horasTexto((p.minutos ?? 0) / 60) : '${dias(habiles)} ${habiles == 1 ? 'día' : 'días'}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        // Quien pide
        Row(
          children: [
            InitialsAvatar(p.empleadoNombre, tam: 46, fotoUrl: p.empleadoFoto, api: widget.api),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.empleadoNombre, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w900), maxLines: 2, overflow: TextOverflow.ellipsis),
                  if (donde.isNotEmpty) Text(donde, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
                ],
              ),
            ),
            StatusChip(cuanto, tono: TonoChip.yel),
          ],
        ),
        const SizedBox(height: 14),
        // Que pide
        _Fila('Pide', pista != null ? '${p.tipoTexto} · $pista' : p.tipoTexto),
        _Fila('Fechas', fechas),
        if (p.porHoras)
          _Fila('Tiempo', '$cuanto de su horario')
        else
          _Fila('Días hábiles', p.medioDia ? 'Medio día' : '${dias(habiles)} ${habiles == 1 ? 'día hábil' : 'días hábiles'}'),
        if (p.creado.length >= 10) _Fila('Enviada', diaCorto(p.creado.substring(0, 10))),
        const SizedBox(height: 12),
        Pasos(etiquetas: p.etapas, hechos: p.paso),
        if (p.esperaVistoBueno) ...[
          const SizedBox(height: 8),
          Text(
            'Espera el visto bueno${p.vistoBuenoVia != null ? ' (${p.vistoBuenoVia})' : ''} antes de llegar a su jefe.',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
          ),
        ] else if (p.vistoBuenoPor != null && p.aprobadoJefePor == null) ...[
          const SizedBox(height: 8),
          Text(
            'Visto bueno de ${p.vistoBuenoPor}${p.vistoBuenoEn != null && p.vistoBuenoEn!.length >= 10 ? ' el ${diaCorto(p.vistoBuenoEn!.substring(0, 10))}' : ''}.',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
          ),
        ],
        if (p.aprobadoJefePor != null) ...[
          const SizedBox(height: 8),
          Text(
            // Lo que falta de RR.HH. (ADR-100): confirmarla, la hoja firmada, o registrarla.
            'Aprobada por ${p.aprobadoJefePor}${p.aprobadoJefeEn != null && p.aprobadoJefeEn!.length >= 10 ? ' el ${diaCorto(p.aprobadoJefeEn!.substring(0, 10))}' : ''}. '
            '${p.estado == 'aprobado' ? 'RR.HH. la registró.' : !p.confirmado ? 'Falta que RR.HH. la confirme.' : p.hojaEnviada == null ? 'RR.HH. la confirmó: falta la hoja firmada.' : 'Llegó la hoja firmada: RR.HH. la registra.'}',
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
          ),
        ],
        const SizedBox(height: 14),
        // El motivo, entero
        const Text('Motivo', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
        const SizedBox(height: 4),
        Text(p.motivo.isEmpty ? 'Sin motivo.' : p.motivo, style: const TextStyle(fontSize: 14, height: 1.4, color: AppColors.ink)),
        // Vacacion con menos de la anticipacion de la regla (2026-11-18): la decide el jefe o RR.HH.
        if (p.excepcionAnticipacion) ...[
          const SizedBox(height: 10),
          CajaInfo(
            'Pedida como excepción: con ${p.diasDeAnticipacion} ${p.diasDeAnticipacion == 1 ? 'día' : 'días'} de anticipación, menos de lo que pide la regla. Quien la aprueba autoriza la excepción.',
            icono: Icons.priority_high_rounded,
          ),
        ],
        // El hilo
        if (_cargando) ...[const SizedBox(height: 12), const Esqueleto(alto: 40, margin: EdgeInsets.zero)],
        if (p.mensajes.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('Mensajes', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
          for (final m in p.mensajes) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(12)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${m.de}${m.creado.length >= 10 ? ' · ${diaCorto(m.creado.substring(0, 10))}' : ''}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.ink2),
                  ),
                  const SizedBox(height: 2),
                  Text(m.cuerpo, style: const TextStyle(fontSize: 13.5, height: 1.35, color: AppColors.ink)),
                ],
              ),
            ),
          ],
        ],
        const SizedBox(height: 18),
        Row(
          children: [
            Expanded(child: Boton('Rechazar', alTocar: _ocupado ? null : () => _hacer(() => widget.ap.rechazarPermiso(context, p)))),
            const SizedBox(width: 10),
            Expanded(child: Boton(p.esperaVistoBueno ? 'Dar visto bueno' : 'Aprobar', primario: true, cargando: _ocupado, alTocar: _ocupado ? null : () => _hacer(() => widget.ap.aprobarPermiso(context, p)))),
          ],
        ),
      ],
    );
  }
}

/// Etiqueta a la izquierda, valor a la derecha, como el resumen de Nueva solicitud.
class _Fila extends StatelessWidget {
  const _Fila(this.etiqueta, this.valor);
  final String etiqueta;
  final String valor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(width: 96, child: Text(etiqueta, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.mute))),
        Expanded(child: Text(valor, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppColors.ink))),
      ],
    ),
  );
}
