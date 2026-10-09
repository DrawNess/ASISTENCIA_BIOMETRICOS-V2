import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/shell.dart';
import '../../app/tema.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// La bandeja del jefe y de RR.HH.: permisos por aprobar.
final bandejaPermisosProvider = FutureProvider<List<Permiso>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/permisos/bandeja');
  return lista(r).map(Permiso.desde).toList();
});

/// Anticipos y préstamos por aprobar (RR.HH.).
final bandejaAdelantosProvider = FutureProvider<List<Adelanto>>((ref) async {
  final u = ref.watch(usuarioProvider);
  if (u == null || !(u.tiene('adelantos.aprobar') || u.tiene('adelantos.ver'))) return const [];
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/adelantos', query: {'estado': 'solicitado'});
  return lista(r).map(Adelanto.desde).where((a) => a.empleadoId != u.empleadoId).toList();
});

/// Una fila de "mis solicitudes": un permiso o un adelanto.
class _Item {
  _Item.permiso(Permiso p)
    : creado = p.creado,
      titulo = p.tipoTexto,
      detalle = '${rango(p.desde, p.hasta)}${p.medioDia ? ' (medio día)' : ''}',
      estado = p.estadoTexto,
      tono = _tonoPermiso(p.estado),
      ruta = '/solicitudes/permiso/${p.id}',
      enTramite = p.enTramite,
      icono = p.tipo == 'vacacion' ? Icons.beach_access_outlined : Icons.event_busy_outlined;

  _Item.adelanto(Adelanto a)
    : creado = a.creado,
      titulo = a.tipoTexto,
      detalle = bs(a.monto),
      estado = a.estadoTexto,
      tono = _tonoAdelanto(a.estado),
      ruta = '/solicitudes/adelanto/${a.id}',
      enTramite = a.enTramite,
      icono = Icons.payments_outlined;

  final String creado;
  final String titulo;
  final String detalle;
  final String estado;
  final String tono;
  final String ruta;
  final bool enTramite;
  final IconData icono;
}

String _tonoPermiso(String e) => switch (e) {
  'aprobado' => 'bien',
  'rechazado' => 'mal',
  'cancelado' => 'neutro',
  _ => 'espera',
};

String _tonoAdelanto(String e) => switch (e) {
  'aprobado' || 'pagado' || 'descontado' => 'bien',
  'rechazado' || 'anulado' => 'mal',
  'cancelado' => 'neutro',
  _ => 'espera',
};

class SolicitudesPage extends ConsumerWidget {
  const SolicitudesPage({super.key, this.pestana});
  final String? pestana;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    if (u == null) return const Scaffold(body: Cargando());
    final conBandeja = u.apruebaAlgo;
    final porAprobar = ref.watch(resumenAvisosProvider).value?.bandeja ?? 0;
    final lista = _MisSolicitudes(puedePedir: u.empleadoId != null);
    return DefaultTabController(
      length: conBandeja ? 2 : 1,
      initialIndex: conBandeja && pestana == 'bandeja' ? 1 : 0,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Solicitudes'),
          actions: const [Campana(), SizedBox(width: 4)],
          bottom: conBandeja
              ? TabBar(
                  tabs: [
                    const Tab(text: 'Mías'),
                    Tab(
                      child: Badge(
                        isLabelVisible: porAprobar > 0,
                        label: Text('$porAprobar'),
                        offset: const Offset(14, -4),
                        child: const Text('Por aprobar'),
                      ),
                    ),
                  ],
                )
              : null,
        ),
        floatingActionButton: u.empleadoId == null
            ? null
            : FloatingActionButton.extended(
                onPressed: () => context.push('/solicitudes/nueva'),
                icon: const Icon(Icons.add_rounded),
                label: const Text('Nueva'),
              ),
        body: conBandeja ? TabBarView(children: [lista, const _Bandeja()]) : lista,
      ),
    );
  }
}

class _MisSolicitudes extends ConsumerWidget {
  const _MisSolicitudes({required this.puedePedir});
  final bool puedePedir;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final permisos = ref.watch(misPermisosProvider);
    final dinero = ref.watch(mioDineroProvider);
    if (!puedePedir) {
      return const Vacio('Tu cuenta no está vinculada a una ficha de empleado: no tienes solicitudes propias.');
    }
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(misPermisosProvider);
        ref.invalidate(mioDineroProvider);
      },
      child: permisos.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(misPermisosProvider)),
        data: (ps) {
          final items = [
            ...ps.map(_Item.permiso),
            ...(dinero.value?.adelantos ?? const <Adelanto>[]).map(_Item.adelanto),
          ]..sort((a, b) => b.creado.compareTo(a.creado));
          if (items.isEmpty) {
            return ListView(
              children: const [
                Vacio(
                  'Todavía no pediste nada. Toca "Nueva" para pedir un permiso, vacaciones, un anticipo o un préstamo.',
                ),
              ],
            );
          }
          final enTramite = items.where((i) => i.enTramite).toList();
          final resto = items.where((i) => !i.enTramite).toList();
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
            children: [
              if (enTramite.isNotEmpty) ...[const Seccion('En trámite'), for (final i in enTramite) _Fila(i: i)],
              if (resto.isNotEmpty) ...[const Seccion('Anteriores'), for (final i in resto) _Fila(i: i)],
            ],
          );
        },
      ),
    );
  }
}

class _Fila extends StatelessWidget {
  const _Fila({required this.i});
  final _Item i;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Tarjeta(
      alTocar: () => context.push(i.ruta),
      relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(
        children: [
          Icon(i.icono, color: Gx.primario),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  i.titulo,
                  style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                ),
                Text(i.detalle, style: const TextStyle(color: Gx.apagado, fontSize: 13)),
              ],
            ),
          ),
          Pildora.estado(i.estado, i.tono),
        ],
      ),
    ),
  );
}

class _Bandeja extends ConsumerWidget {
  const _Bandeja();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final permisos = ref.watch(bandejaPermisosProvider);
    final adelantos = ref.watch(bandejaAdelantosProvider).value ?? const <Adelanto>[];
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(bandejaPermisosProvider);
        ref.invalidate(bandejaAdelantosProvider);
        ref.invalidate(resumenAvisosProvider);
      },
      child: permisos.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(bandejaPermisosProvider)),
        data: (ps) {
          if (ps.isEmpty && adelantos.isEmpty) {
            return ListView(children: const [Vacio('No tienes nada por aprobar.', icono: Icons.task_alt_rounded)]);
          }
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
            children: [
              if (ps.isNotEmpty) ...[
                const Seccion('Permisos y vacaciones'),
                for (final p in ps)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Tarjeta(
                      alTocar: () => context.push('/solicitudes/permiso/${p.id}'),
                      relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(
                        children: [
                          Avatar(nombre: p.empleadoNombre, tam: 38),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  p.empleadoNombre,
                                  style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                                ),
                                Text(
                                  '${p.tipoTexto} · ${rango(p.desde, p.hasta)}',
                                  style: const TextStyle(color: Gx.apagado, fontSize: 13),
                                ),
                              ],
                            ),
                          ),
                          Pildora.estado(p.estado == 'aprobado_jefe' ? 'Etapa final' : 'Nueva', 'espera'),
                        ],
                      ),
                    ),
                  ),
              ],
              if (adelantos.isNotEmpty) ...[
                const Seccion('Anticipos y préstamos'),
                for (final a in adelantos)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Tarjeta(
                      alTocar: () => context.push('/solicitudes/adelanto/${a.id}'),
                      relleno: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(
                        children: [
                          Avatar(nombre: a.empleadoNombre, tam: 38),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  a.empleadoNombre,
                                  style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                                ),
                                Text(
                                  '${a.tipoTexto} · ${bs(a.monto)}',
                                  style: const TextStyle(color: Gx.apagado, fontSize: 13),
                                ),
                              ],
                            ),
                          ),
                          if (a.limite != null)
                            Pildora.estado(
                              a.limite == 'dentro' ? 'Dentro del límite' : 'Pasa el límite',
                              a.limite == 'dentro' ? 'bien' : 'mal',
                            ),
                        ],
                      ),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }
}
