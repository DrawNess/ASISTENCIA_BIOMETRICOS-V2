import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/shell.dart';
import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import '../marcar/celular_card.dart';

final _anunciosNuevosProvider = FutureProvider<List<Anuncio>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/anuncios', query: {'filtro': 'noLeidos', 'limite': 3});
  return lista(r).map(Anuncio.desde).toList();
});

class InicioPage extends ConsumerWidget {
  const InicioPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    if (u == null) return const Scaffold(body: Cargando());
    final hoy = ref.watch(hoyProvider).value;
    return Scaffold(
      appBar: AppBar(title: Text('Hola, ${u.primerNombre}'), actions: const [Campana(), SizedBox(width: 4)]),
      body: RefreshIndicator(
        onRefresh: () async {
          refrescarTodo(ref);
          ref.invalidate(resumenAgendaProvider);
          ref.invalidate(_anunciosNuevosProvider);
          await ref.read(sesionProvider.notifier).refrescar();
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            if (hoy != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 4, 4, 12),
                child: Text(_capital(larga(hoy)), style: const TextStyle(color: Gx.apagado)),
              ),
            if (u.tiene('marcas.fuera') && u.empleadoId != null) const CelularCard(),
            if (u.empleadoId != null && hoy != null) ...[const SizedBox(height: 12), _MiDia(hoy: hoy)],
            if (u.apruebaAlgo) const _PorAprobar(),
            if (u.empleadoId != null) const _MisCosas(),
            const _Proximo(),
            const _AnunciosNuevos(),
          ],
        ),
      ),
    );
  }
}

String _capital(String s) => s.isEmpty ? s : '${s[0].toUpperCase()}${s.substring(1)}';

/// Mi día: lo que espera el horario y lo que marqué.
class _MiDia extends ConsumerWidget {
  const _MiDia({required this.hoy});
  final String hoy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mes = ref.watch(asistenciaMesProvider(hoy.substring(0, 7)));
    return Tarjeta(
      alTocar: () => context.go('/asistencia'),
      child: mes.when(
        loading: () => const SizedBox(height: 60, child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
        error: (e, _) => Text(describirError(e), style: const TextStyle(color: Gx.apagado)),
        data: (m) {
          final dia = m.dias.where((d) => d.fecha == hoy).firstOrNull;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.schedule_rounded, color: Gx.primario, size: 20),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: Text(
                      'Mi día',
                      style: TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
                    ),
                  ),
                  if (dia?.turno != null) Text(dia!.turno!, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                ],
              ),
              const SizedBox(height: 10),
              if (dia == null || (!dia.laborable && dia.marcas.isEmpty))
                Text(
                  dia?.feriado != null ? 'Feriado: ${dia!.feriado}' : 'Hoy no tienes jornada.',
                  style: const TextStyle(color: Gx.apagado),
                )
              else if (dia.permiso)
                Text(
                  'Tienes ${tiposPermiso[dia.permisoTipo] ?? 'un permiso'} aprobado.',
                  style: const TextStyle(color: Gx.tinta),
                )
              else ...[
                for (final a in dia.asignaciones)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 3),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text('${a.nombre} ${a.esperado}', style: const TextStyle(color: Gx.tinta)),
                        ),
                        a.marca != null
                            ? Pildora.estado('Marcaste ${a.marca}', 'bien')
                            : Pildora.estado('Sin marcar', 'neutro'),
                      ],
                    ),
                  ),
                if (dia.retrasoMin > 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text('${dia.retrasoMin} min de retraso', style: const TextStyle(color: Gx.aviso)),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }
}

/// Lo que espera de mí: permisos por aprobar y marcas de afuera por revisar.
class _PorAprobar extends ConsumerWidget {
  const _PorAprobar();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(resumenAvisosProvider).value;
    final u = ref.watch(usuarioProvider)!;
    if (r == null || (r.bandeja == 0 && r.marcasPorRevisar == 0)) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Seccion('Te esperan'),
        if (r.bandeja > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Tarjeta(
              alTocar: () => context.go('/solicitudes?ver=bandeja'),
              child: _Fila(
                icono: Icons.assignment_turned_in_outlined,
                titulo: r.bandeja == 1 ? '1 solicitud por aprobar' : '${r.bandeja} solicitudes por aprobar',
                detalle: 'Permisos y vacaciones de tu gente',
              ),
            ),
          ),
        if (r.marcasPorRevisar > 0 && u.revisaMarcasFuera)
          Tarjeta(
            alTocar: () => context.push('/mas/equipo'),
            child: _Fila(
              icono: Icons.location_on_outlined,
              titulo: r.marcasPorRevisar == 1
                  ? '1 marca de afuera por revisar'
                  : '${r.marcasPorRevisar} marcas de afuera por revisar',
              detalle: 'Hechas desde el celular, con foto y ubicación',
            ),
          ),
      ],
    );
  }
}

/// Mis vacaciones y lo que tengo en trámite.
class _MisCosas extends ConsumerWidget {
  const _MisCosas();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vac = ref.watch(vacacionesProvider).value;
    final permisos = ref.watch(misPermisosProvider).value ?? const <Permiso>[];
    final dinero = ref.watch(mioDineroProvider).value;
    final enTramite =
        permisos.where((p) => p.enTramite).length + (dinero?.adelantos.where((a) => a.enTramite).length ?? 0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Seccion('Lo mío'),
        Row(
          children: [
            Expanded(
              child: Tarjeta(
                alTocar: () => context.push('/mas/vacaciones'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Vacaciones', style: TextStyle(color: Gx.apagado, fontSize: 13)),
                    const SizedBox(height: 6),
                    Text(
                      vac != null && vac.vinculado ? dias(vac.saldo) : '-',
                      style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Gx.navy),
                    ),
                    Text(
                      vac != null && vac.vinculado ? 'días disponibles' : 'sin datos',
                      style: const TextStyle(color: Gx.apagado, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Tarjeta(
                alTocar: () => context.go('/solicitudes'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Solicitudes', style: TextStyle(color: Gx.apagado, fontSize: 13)),
                    const SizedBox(height: 6),
                    Text(
                      '$enTramite',
                      style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: Gx.navy),
                    ),
                    Text(
                      enTramite == 1 ? 'en trámite' : 'en trámite',
                      style: const TextStyle(color: Gx.apagado, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: () => context.push('/solicitudes/nueva'),
          icon: const Icon(Icons.add_rounded),
          label: const Text('Nueva solicitud'),
        ),
      ],
    );
  }
}

class _Proximo extends ConsumerWidget {
  const _Proximo();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(resumenAgendaProvider).value;
    final eventos = lista(r?['proximosEventos']);
    if (eventos.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Seccion(
          'Próximo en tu agenda',
          accion: TextButton(onPressed: () => context.go('/agenda'), child: const Text('Ver todo')),
        ),
        Tarjeta(
          relleno: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              for (final e in eventos)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.event_outlined, color: Gx.primario),
                  title: Text(texto(e['titulo']) ?? ''),
                  subtitle: Text(_cuando(e)),
                  onTap: () => context.push('/agenda/evento/${entero(e['id'])}'),
                ),
            ],
          ),
        ),
      ],
    );
  }

  String _cuando(Json e) {
    final inicia = texto(e['inicia']);
    if (inicia == null) return '';
    final d = DateTime.parse(inicia).toLocal();
    final f = iso(d);
    return siNo(e['todoElDia'])
        ? diaMes(f)
        : '${diaMes(f)}, ${hora(inicia)}${texto(e['lugar']) != null ? ' · ${texto(e['lugar'])}' : ''}';
  }
}

class _AnunciosNuevos extends ConsumerWidget {
  const _AnunciosNuevos();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final a = ref.watch(_anunciosNuevosProvider).value ?? const <Anuncio>[];
    if (a.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Seccion(
          'Anuncios sin leer',
          accion: TextButton(onPressed: () => context.push('/mas/anuncios'), child: const Text('Ver todos')),
        ),
        Tarjeta(
          relleno: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              for (final x in a)
                ListTile(
                  dense: true,
                  leading: Avatar(nombre: x.autor, foto: x.autorFoto, tam: 34),
                  title: Text(x.titulo, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text('${x.autor} · ${hace(x.creado)}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  onTap: () => context.push('/mas/anuncios/${x.id}'),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Fila extends StatelessWidget {
  const _Fila({required this.icono, required this.titulo, required this.detalle});
  final IconData icono;
  final String titulo;
  final String detalle;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: Gx.activo, borderRadius: BorderRadius.circular(12)),
        child: Icon(icono, color: Gx.primario),
      ),
      const SizedBox(width: 12),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              titulo,
              style: const TextStyle(fontWeight: FontWeight.w700, color: Gx.navy),
            ),
            Text(detalle, style: const TextStyle(color: Gx.apagado, fontSize: 13)),
          ],
        ),
      ),
      const Icon(Icons.chevron_right_rounded, color: Gx.apagado),
    ],
  );
}
