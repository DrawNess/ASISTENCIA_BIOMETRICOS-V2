import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../equipo/equipo_page.dart';
import 'asistencia_tab.dart';
import 'permisos_tab.dart';

/// Registro (secciones 7.6 y 7.7): arriba el selector Asistencia | Permisos y,
/// para un jefe, "Mi equipo" (7.13). RR.HH. tiene el equipo en el boton central.
class RegistroPage extends ConsumerWidget {
  const RegistroPage({super.key, required this.pestana, this.abrirDia, this.subpestana});
  final int pestana;
  final String? abrirDia;
  final String? subpestana;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    final conEquipo = u != null && u.veEquipo && !u.veTodaLaEmpresa;
    const rutas = ['/registro/asistencia', '/registro/permisos', '/registro/equipo'];
    return Column(
      children: [
        Segmentado(
          margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          opciones: ['Asistencia', 'Permisos', if (conEquipo) 'Mi equipo'],
          indice: pestana.clamp(0, conEquipo ? 2 : 1),
          alElegir: (i) => context.go(rutas[i]),
        ),
        Expanded(
          child: switch (pestana) {
            0 => AsistenciaTab(abrirDia: abrirDia),
            1 => PermisosTab(subpestana: subpestana),
            _ => const EquipoPage(embebida: true),
          },
        ),
      ],
    );
  }
}

/// Aprobar o rechazar desde la bandeja (lo usan Permisos y las notificaciones).
class Aprobaciones {
  Aprobaciones(this.ref);
  final WidgetRef ref;

  Future<bool> aprobarPermiso(BuildContext context, Permiso p) async {
    // Esperando el visto bueno de la sede (ADR-097): se da el visto bueno, no se aprueba.
    if (p.esperaVistoBueno) {
      try {
        await ref.read(apiProvider).post('/permisos/${p.id}/visto-bueno');
        ref.read(usoProvider).accion('solicitud.visto_bueno', detalle: 'permiso');
        refrescarTodo(ref);
        if (context.mounted) mostrarToast(context, 'Diste el visto bueno a ${nombreCorto(p.empleadoNombre)}');
        return true;
      } catch (e) {
        if (context.mounted) mostrarToast(context, describirError(e));
        return false;
      }
    }
    final u = ref.read(usuarioProvider);
    String? calificacion;
    // La aprobacion final de RR.HH. califica un permiso (no una vacacion).
    if (u != null && u.tiene('permisos.gestionar') && p.esAprobacionFinal && !p.esVacacion) {
      calificacion = await mostrarHoja<String>(
        context,
        titulo: 'Califica el permiso',
        constructor: (ctx) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('RR.HH. decide cómo queda el permiso de ${p.empleadoNombre}.', style: AppText.secundario),
            const SizedBox(height: 12),
            for (final e in [
              ('permiso_goce', 'Con goce de haber'),
              ('permiso_sin_goce', 'Sin goce de haber'),
              ('licencia_medica', 'Licencia médica'),
              // Un permiso por horas no va a cuenta de vacación (ADR-096).
              if (!p.porHoras) ('a_cuenta_vacacion', 'A cuenta de vacación'),
              ('otro', 'Otro'),
            ])
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Boton(e.$2, ancho: double.infinity, alTocar: () => Navigator.of(ctx).pop(e.$1)),
              ),
          ],
        ),
      );
      if (calificacion == null) return false;
    }
    try {
      await ref.read(apiProvider).post('/permisos/${p.id}/aprobar', {'calificacion': ?calificacion});
      ref.read(usoProvider).accion('solicitud.aprobar', detalle: 'permiso');
      refrescarTodo(ref);
      if (context.mounted) mostrarToast(context, 'Aprobaste el permiso de ${nombreCorto(p.empleadoNombre)}');
      return true;
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
      return false;
    }
  }

  Future<bool> rechazarPermiso(BuildContext context, Permiso p) async {
    final motivo = await pedirTexto(context, titulo: 'Rechazar', hint: 'Cuéntale por qué', boton: 'Rechazar', explicacion: 'La persona va a leer el motivo.');
    if (motivo == null) return false;
    try {
      await ref.read(apiProvider).post('/permisos/${p.id}/rechazar', {'motivo': motivo});
      ref.read(usoProvider).accion('solicitud.rechazar', detalle: 'permiso');
      refrescarTodo(ref);
      if (context.mounted) mostrarToast(context, 'Rechazaste el permiso de ${nombreCorto(p.empleadoNombre)}');
      return true;
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
      return false;
    }
  }

  Future<bool> aprobarAdelanto(BuildContext context, Adelanto a) async {
    try {
      await ref.read(apiProvider).post('/adelantos/${a.id}/aprobar');
      ref.read(usoProvider).accion('solicitud.aprobar', detalle: 'adelanto');
      refrescarTodo(ref);
      if (context.mounted) mostrarToast(context, 'Aprobaste el ${a.tipoTexto.toLowerCase()} de ${nombreCorto(a.empleadoNombre)}');
      return true;
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
      return false;
    }
  }

  Future<bool> rechazarAdelanto(BuildContext context, Adelanto a) async {
    final motivo = await pedirTexto(context, titulo: 'Rechazar', hint: 'Cuéntale por qué', boton: 'Rechazar', explicacion: 'La persona va a leer el motivo.');
    if (motivo == null) return false;
    try {
      await ref.read(apiProvider).post('/adelantos/${a.id}/rechazar', {'motivo': motivo});
      ref.read(usoProvider).accion('solicitud.rechazar', detalle: 'adelanto');
      refrescarTodo(ref);
      if (context.mounted) mostrarToast(context, 'Rechazaste el ${a.tipoTexto.toLowerCase()} de ${nombreCorto(a.empleadoNombre)}');
      return true;
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
      return false;
    }
  }
}

/// Cabecera de mes con flechas (`.agh`): "Octubre 2026", anterior y siguiente.
/// Una flecha apagada no va: hacia adelante, mas alla de hoy; hacia atras,
/// los meses que la persona no puede ver (ADR-076).
class CabeceraMes extends StatelessWidget {
  const CabeceraMes({super.key, required this.mes, required this.alMover, required this.hayMasAdelante, this.hayMasAtras = true, this.extra});
  final DateTime mes;
  final void Function(int delta) alMover;
  final bool hayMasAdelante;
  final bool hayMasAtras;
  final Widget? extra;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 10, 8, 6),
    child: Row(
      children: [
        Expanded(child: Text(mesTexto(mes), style: AppText.pantalla)),
        ?extra,
        Opacity(
          opacity: hayMasAtras ? 1 : .35,
          child: BotonIcono(Icons.chevron_left_rounded, etiqueta: 'Mes anterior', tam: 26, alTocar: hayMasAtras ? () => alMover(-1) : null),
        ),
        Opacity(
          opacity: hayMasAdelante ? 1 : .35,
          child: BotonIcono(Icons.chevron_right_rounded, etiqueta: 'Mes siguiente', tam: 26, alTocar: hayMasAdelante ? () => alMover(1) : null),
        ),
      ],
    ),
  );
}
