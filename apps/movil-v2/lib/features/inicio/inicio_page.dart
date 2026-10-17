import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../anuncios/anuncios_repo.dart';
import '../anuncios/tablon_card.dart';
import '../historias/story_viewer.dart';
import 'linea_tiempo.dart';

/// Inicio (seccion 7.1): el hero "Mi dia", Pendiente de mi, Mi semana,
/// Proximas celebraciones, Mis tareas, Mis vacaciones y Mi equipo hoy,
/// Proximos eventos, Recursos y el Tablon de anuncios.
class InicioPage extends ConsumerStatefulWidget {
  const InicioPage({super.key});
  @override
  ConsumerState<InicioPage> createState() => _InicioPageState();
}

class _InicioPageState extends ConsumerState<InicioPage> {
  Future<void> _refrescar() async {
    refrescarTodo(ref);
    ref.invalidate(celebracionesProvider);
    ref.invalidate(miFichaProvider);
    ref.invalidate(documentosProvider);
    ref.invalidate(feedProvider);
    await Future.wait([ref.read(miDiaProvider.future), ref.read(semanaProvider.future)]).catchError((_) => <Object>[]);
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final avisos = ref.watch(resumenAvisosProvider).value;
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: _refrescar,
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 40),
        children: [
          const _Hero(),
          if (u != null && u.esJefe && (avisos?.bandeja ?? 0) > 0) _Pendiente(n: avisos!.bandeja),
          const _Semana(),
          const _Celebraciones(),
          const _Tareas(),
          const _Par(),
          const _ProximoEvento(),
          const _Recursos(),
          const _Tablon(),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- hero

class _Hero extends ConsumerWidget {
  const _Hero();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final md = ref.watch(miDiaProvider);
    final semana = ref.watch(semanaProvider).value ?? const <DiaAsistencia>[];
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final d = md.value?.dia;
    final r = md.value?.resumen;
    final llegada = md.value?.llegada;
    final retraso = md.value?.retraso ?? 0;
    final entrada = md.value?.entradaEsperada;
    return Semantics(
      button: true,
      label: 'Abrir Mi día',
      child: GestureDetector(
        onTap: md.value == null ? null : () => mostrarHistoriaMiDia(context, ref, md.value!, semana),
        child: Container(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 22),
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [AppColors.blueBg, Color(0xFFF1F5FF), Color(0xFFFFF3E6)],
              stops: [0, .55, 1],
            ),
            borderRadius: BorderRadius.vertical(bottom: Radius.circular(30)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Fila 1
              Row(
                children: [
                  Expanded(child: Etiqueta('${largaMayusculas(hoy)} · Mi día', color: AppColors.ink2)),
                  Enlace('Mis marcas', tam: 12.5, alTocar: () => context.go('/registro/asistencia')),
                ],
              ),
              const SizedBox(height: 14),
              Text(
                md.isLoading
                    ? ' '
                    : llegada != null
                        ? 'Hoy llegaste a las'
                        : md.value?.laborable == true
                            ? 'Hoy todavía no marcaste'
                            : md.value?.vinculado == false
                                ? 'Tu cuenta no tiene ficha'
                                : 'Hoy no tienes turno',
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.ink2),
              ),
              const SizedBox(height: 4),
              // clamp(84px, 26cqw, 104px): el ancho del telefono manda.
              Builder(
                builder: (context) {
                  final t = (MediaQuery.sizeOf(context).width * .26).clamp(84.0, 104.0);
                  return Text(llegada ?? (md.isLoading ? '' : '—'), style: AppText.num(t, FontWeight.w900, height: .88, spacing: -t * .035));
                },
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 10,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (llegada != null)
                    StatusChip(retraso > 0 ? '$retraso min tarde' : 'A tiempo', tono: retraso > 0 ? TonoChip.ora : TonoChip.grn, alto: 28, tam: 13.5),
                  if (entrada != null) Text('Tu entrada: $entrada', style: AppText.num(13.5, FontWeight.w700, color: AppColors.ink2)),
                ],
              ),
              const SizedBox(height: 20),
              // Marcas de hoy
              _MarcasHoy(dia: d),
              const SizedBox(height: 18),
              // Tu turno y linea de tiempo
              if (d != null && d.tramos.isNotEmpty) ...[
                Row(
                  children: [
                    const Text('Tu turno', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.ink2)),
                    const Spacer(),
                    Text(d.turnoTexto ?? '', style: AppText.num(12.5, FontWeight.w800, color: AppColors.ink2)),
                  ],
                ),
                const SizedBox(height: 4),
                LineaTiempo(dia: d, hoy: hoy),
                const SizedBox(height: 18),
              ],
              Row(
                children: [
                  Expanded(
                    child: Tile(
                      titulo: 'Retraso este mes',
                      valor: '${r?.retrasoMinutos ?? 0} min',
                      colorValor: AppColors.oraInk,
                      pie: r == null || r.retrasoCantidad == 0 ? 'ninguno' : 'en ${r.retrasoCantidad} ${r.retrasoCantidad == 1 ? 'día' : 'días'}',
                      alTocar: () => context.go('/registro/asistencia'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Tile(
                      titulo: 'Permisos este mes',
                      valor: '${dias(r?.permisosDias ?? 0)} días',
                      pie: (r?.permisosDias ?? 0) == 0 ? 'ninguno' : 'aprobados',
                      alTocar: () => context.go('/registro/permisos'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// `.hmk`: Entrada · Salida alm. · Regreso · Salida. La entrada tardia en naranja; las pendientes "—" en gris.
class _MarcasHoy extends StatelessWidget {
  const _MarcasHoy({required this.dia});
  final DiaAsistencia? dia;

  @override
  Widget build(BuildContext context) {
    final roles = ['entrada_jornada', 'salida_descanso', 'entrada_descanso', 'salida_jornada'];
    final asig = {for (final a in dia?.asignaciones ?? const <Asignacion>[]) a.rol: a};
    final items = roles.map((r) {
      final a = asig[r];
      final nombre = Asignacion(r, '', null).nombre;
      final tarde = r == 'entrada_jornada' && (dia?.retrasoMin ?? 0) > 0 && a?.marca != null;
      return (nombre: nombre, hora: a?.marca ?? '—', tono: tarde ? AppColors.oraInk : (a?.marca == null ? AppColors.faint : AppColors.ink));
    }).toList();
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 4),
      decoration: BoxDecoration(color: Colors.white.withValues(alpha: .75), borderRadius: BorderRadius.circular(16)),
      child: Row(
        children: [
          for (var i = 0; i < items.length; i++)
            Expanded(
              child: Container(
                decoration: i > 0 ? BoxDecoration(border: Border(left: BorderSide(color: AppColors.ink.withValues(alpha: .08)))) : null,
                child: Column(
                  children: [
                    Text(items[i].nombre, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.mute)),
                    const SizedBox(height: 2),
                    Text(items[i].hora, style: AppText.num(17, FontWeight.w900, color: items[i].tono)),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- pendiente de mi

class _Pendiente extends StatelessWidget {
  const _Pendiente({required this.n});
  final int n;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
    child: Material(
      color: AppColors.oraSoft,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        onTap: () => context.go('/registro/permisos?tab=equipo'),
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(12)),
                child: Text('$n', style: AppText.num(17, FontWeight.w900, color: AppColors.calTarea)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Pendiente de mí', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                    Text('$n ${n == 1 ? 'solicitud espera' : 'solicitudes esperan'} tu aprobación',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.oraInk)),
                  ],
                ),
              ),
              const Text('Revisar', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.blue)),
            ],
          ),
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------- mi semana

class _Semana extends ConsumerWidget {
  const _Semana();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final semana = ref.watch(semanaProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    return Padding(
      padding: const EdgeInsets.only(top: 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionHeader('Mi semana', accion: 'Mis marcas', alTocar: () => context.go('/registro/asistencia')),
          semana.when(
            loading: () => const Esqueleto(alto: 54),
            error: (e, _) => Vacio(describirError(e)),
            data: (dias) => dias.isEmpty
                ? const Vacio('Sin turnos cargados esta semana.')
                : FilaDeslizable(children: [for (final d in dias) TarjetaDiaSemana(dia: d, hoy: hoy)]),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- celebraciones

class _Celebraciones extends ConsumerWidget {
  const _Celebraciones();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cel = ref.watch(celebracionesProvider);
    final vistas = ref.watch(historiasVistasProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final api = ref.watch(apiProvider);
    final lista = cel.value ?? const <ItemAgenda>[];
    if (cel.hasValue && lista.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 36),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionHeader('Próximas celebraciones', accion: 'Ver todas', alTocar: () => context.go('/agenda?cal=cumple')),
          cel.when(
            loading: () => const Esqueleto(alto: 72),
            error: (e, _) => Vacio(describirError(e)),
            data: (items) => FilaDeslizable(
              gap: 10,
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 4),
              children: [
                for (var i = 0; i < items.length; i++)
                  _TarjetaCelebracion(
                    item: items[i],
                    hoy: hoy,
                    api: api,
                    vista: vistas.containsKey('cel:${items[i].id}'),
                    alTocar: () => mostrarHistoriaCelebraciones(context, ref, items, desde: i),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// `.k1.kh`: tarjeta "Horizontal" de 250: circulo de 46 con borde del color (bandera si es feriado), nombre, que se
/// festeja y fecha; punto si no se vio.
class _TarjetaCelebracion extends StatelessWidget {
  const _TarjetaCelebracion({required this.item, required this.hoy, required this.api, required this.vista, required this.alTocar});
  final ItemAgenda item;
  final String hoy;
  final Api api;
  final bool vista;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) {
    final nombre = item.nombre ?? item.titulo;
    final c = colorCelebracion(item);
    final en = item.dia.difference(deIso(hoy)).inDays;
    final feriado = item.tipo == 'feriado';
    final inicial = Text(iniciales(nombre), style: TextStyle(color: c, fontSize: 16, fontWeight: FontWeight.w900));
    return Semantics(
      button: true,
      label: 'Ver ${item.queCelebra.toLowerCase()}: $nombre',
      child: Material(
        color: Color.alphaBlend(c.withValues(alpha: .14), Colors.white),
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: alTocar,
          borderRadius: BorderRadius.circular(16),
          child: Container(
            width: 250,
            padding: const EdgeInsets.all(12),
            child: Stack(
              children: [
                Row(
                  children: [
                    Container(
                      width: 46,
                      height: 46,
                      decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, border: Border.all(color: c, width: 2)),
                      clipBehavior: Clip.antiAlias,
                      alignment: Alignment.center,
                      child: feriado
                          ? Icon(Icons.flag_rounded, color: c, size: 22)
                          : item.fotoUrl != null
                          ? FotoRed(api: api, ruta: item.fotoUrl!, alFallar: inicial)
                          : inicial,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(right: 10),
                            child: Text(nombre, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                          ),
                          const SizedBox(height: 2),
                          Text(item.queCelebra, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
                          const SizedBox(height: 2),
                          Row(
                            children: [
                              Icon(iconoCelebracion(item.tipo), size: 13, color: c),
                              const SizedBox(width: 4),
                              Text(
                                item.tipo == 'bienvenida' && en < 0 ? 'Entró el ${diaMes(iso(item.dia))}' : '${diaMes(iso(item.dia))} · ${enDias(en)}',
                                style: AppText.num(11, FontWeight.w800, color: c),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                if (!vista)
                  Positioned(top: -4, right: -4, child: Container(width: 8, height: 8, decoration: BoxDecoration(color: c, shape: BoxShape.circle))),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- tareas

class _Tareas extends ConsumerWidget {
  const _Tareas();

  Future<void> _nueva(BuildContext context, WidgetRef ref) async {
    final t = await pedirTexto(context, titulo: 'Nueva tarea', hint: '¿Qué tienes que hacer?', boton: 'Crear', lineas: 2);
    if (t == null || t.isEmpty) return;
    try {
      await ref.read(apiProvider).post('/tareas', {'titulo': t});
      ref.invalidate(tareasProvider);
      ref.invalidate(agendaMesProvider);
      if (context.mounted) mostrarToast(context, 'Tarea creada');
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _completar(BuildContext context, WidgetRef ref, Tarea t) async {
    try {
      await ref.read(apiProvider).post('/tareas/${t.id}/completar');
      ref.invalidate(tareasProvider);
      ref.invalidate(agendaMesProvider);
      if (context.mounted) mostrarToast(context, 'Tarea completada');
    } catch (e) {
      if (context.mounted) mostrarToast(context, describirError(e));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tareas = ref.watch(tareasProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    return Padding(
      padding: const EdgeInsets.only(top: 36),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionHeader('Mis tareas', accion: '+ Nueva', alTocar: () => _nueva(context, ref)),
          tareas.when(
            loading: () => const Esqueleto(alto: 96),
            error: (e, _) => Vacio(describirError(e)),
            data: (lista) => lista.isEmpty
                ? const Vacio('No tienes tareas pendientes.')
                : Container(
                    margin: const EdgeInsets.symmetric(horizontal: 16),
                    decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(18)),
                    child: Column(
                      children: [
                        for (final t in lista.take(5)) _FilaTarea(tarea: t, hoy: hoy, alCompletar: () => _completar(context, ref, t)),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _FilaTarea extends StatefulWidget {
  const _FilaTarea({required this.tarea, required this.hoy, required this.alCompletar});
  final Tarea tarea;
  final String hoy;
  final VoidCallback alCompletar;
  @override
  State<_FilaTarea> createState() => _FilaTareaState();
}

class _FilaTareaState extends State<_FilaTarea> {
  bool _hecha = false;

  @override
  Widget build(BuildContext context) {
    final t = widget.tarea;
    final vence = t.fechaLimite;
    final (texto, tono) = vence == null
        ? ('Sin fecha', TonoChip.gry)
        : vence.compareTo(widget.hoy) < 0
            ? ('Vencida', TonoChip.ora)
            : vence == widget.hoy
                ? ('Vence hoy', TonoChip.ora)
                : (cuandoDia(deIso(vence), deIso(widget.hoy)), TonoChip.blu);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        children: [
          Semantics(
            checked: _hecha,
            label: 'Completar: ${t.titulo}',
            child: InkWell(
              onTap: _hecha
                  ? null
                  : () {
                      setState(() => _hecha = true);
                      widget.alCompletar();
                    },
              customBorder: const CircleBorder(),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: _hecha ? AppColors.grn : AppColors.surface,
                  shape: BoxShape.circle,
                  border: Border.all(color: _hecha ? AppColors.grn : const Color(0xFFC9C7CF), width: 2),
                ),
                child: _hecha ? const Icon(Icons.check_rounded, size: 14, color: Colors.white) : null,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              t.titulo,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                height: 1.3,
                decoration: _hecha ? TextDecoration.lineThrough : null,
                color: _hecha ? AppColors.faint : AppColors.ink,
              ),
            ),
          ),
          const SizedBox(width: 12),
          StatusChip(texto, tono: tono, alto: 22, tam: 11),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- vacaciones y equipo

class _Par extends ConsumerWidget {
  const _Par();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vac = ref.watch(vacacionesProvider).value;
    final equipo = ref.watch(equipoHoyProvider).value;
    final u = ref.watch(usuarioProvider);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 36, 16, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: _Pc(
              color: AppColors.grnBg,
              alTocar: () => context.go('/registro/permisos'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Mis vacaciones', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.grnInk)),
                  const SizedBox(height: 5),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(vac == null ? '—' : dias(vac.saldo), style: AppText.num(34, FontWeight.w900, height: 1.05)),
                      const SizedBox(width: 5),
                      const Text('días', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF3D6B40))),
                    ],
                  ),
                  const SizedBox(height: 5),
                  Text(
                    vac == null ? 'saldo' : '${dias(vac.ganados)} ganados · ${dias(vac.usados)} usados',
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: Color(0xFF3D6B40)),
                  ),
                  const SizedBox(height: 6),
                  Boton('Solicitar', primario: true, alto: 34, mini: true, alTocar: () => context.push('/registro/permisos/nueva?tipo=vacacion')),
                ],
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: u != null && u.veEquipo
                ? _Pc(
                    color: AppColors.purBg,
                    alTocar: () => context.go('/registro/permisos?tab=equipo'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Mi equipo hoy', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.purInk)),
                        const SizedBox(height: 5),
                        _Kv('Sin marcar', equipo?.sinMarcar),
                        _Kv('En oficina', equipo?.presentes),
                        _Kv('Con retraso', equipo?.retrasos, color: AppColors.oraInk),
                        _Kv('De permiso', equipo?.conPermiso),
                      ],
                    ),
                  )
                : _Pc(
                    color: AppColors.purBg,
                    alTocar: () => context.go('/registro/asistencia'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Mi asistencia', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.purInk)),
                        const SizedBox(height: 5),
                        Consumer(
                          builder: (_, ref, _) {
                            final r = ref.watch(miDiaProvider).value?.resumen;
                            return Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                _Kv('Días trabajados', r?.diasConMarca),
                                _Kv('Faltas', r?.faltas),
                                _Kv('Con retraso', r?.retrasoCantidad, color: AppColors.oraInk),
                                _Kv('Permisos', r?.permisosDias.round()),
                              ],
                            );
                          },
                        ),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _Pc extends StatelessWidget {
  const _Pc({required this.color, required this.child, this.alTocar});
  final Color color;
  final Widget child;
  final VoidCallback? alTocar;
  @override
  Widget build(BuildContext context) => Material(
    color: color,
    borderRadius: BorderRadius.circular(18),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(18),
      child: Padding(padding: const EdgeInsets.all(14), child: child),
    ),
  );
}

class _Kv extends StatelessWidget {
  const _Kv(this.k, this.v, {this.color});
  final String k;
  final int? v;
  final Color? color;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 2.5),
    child: Row(
      children: [
        Expanded(child: Text(k, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700))),
        Text(v == null ? '—' : '$v', style: AppText.num(12.5, FontWeight.w700, color: color ?? AppColors.ink)),
      ],
    ),
  );
}

// ---------------------------------------------------------------- proximo evento

class _ProximoEvento extends ConsumerWidget {
  const _ProximoEvento();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(resumenAgendaProvider).value;
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final ev = lista(r?['proximosEventos']).firstOrNull;
    if (r != null && ev == null) return const SizedBox.shrink();
    final inicia = texto(ev?['inicia']);
    final d = inicia == null ? null : DateTime.parse(inicia).toLocal();
    final todoElDia = siNo(ev?['todoElDia']);
    final lugar = texto(ev?['lugar']);
    return Padding(
      padding: const EdgeInsets.only(top: 36),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionHeader('Próximos eventos', accion: 'Agenda', alTocar: () => context.go('/agenda')),
          if (ev == null)
            const Esqueleto(alto: 68)
          else
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Material(
                color: AppColors.blueBg,
                borderRadius: BorderRadius.circular(16),
                child: InkWell(
                  onTap: () => context.go('/agenda?dia=${d == null ? '' : iso(d)}'),
                  borderRadius: BorderRadius.circular(16),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    child: Row(
                      children: [
                        MiniCalendario(d ?? DateTime.now()),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(texto(ev['titulo']) ?? '', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, height: 1.3), maxLines: 2, overflow: TextOverflow.ellipsis),
                              Text(
                                [
                                  if (d != null) '${cuandoDia(d, deIso(hoy))}${todoElDia ? '' : ' ${hora(inicia!)}'}',
                                  ?lugar,
                                ].join(' · '),
                                style: const TextStyle(fontSize: 12.5, color: Color(0xFF55586A), height: 1.3),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// `.cal`: la mini hoja de calendario (OCT / 9).
class MiniCalendario extends StatelessWidget {
  const MiniCalendario(this.d, {super.key});
  final DateTime d;
  @override
  Widget build(BuildContext context) => Container(
    width: 44,
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(10)),
    child: Column(
      children: [
        Container(
          width: double.infinity,
          color: AppColors.blue,
          alignment: Alignment.center,
          child: Text(mesCorto(d), style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w900)),
        ),
        Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Text('${d.day}', style: AppText.num(18, FontWeight.w900))),
      ],
    ),
  );
}

// ---------------------------------------------------------------- recursos

class _Recursos extends ConsumerWidget {
  const _Recursos();

  static const _colores = ['yel', 'blu', 'grn', 'pur', 'ora', 'blu'];
  static IconData _icono(Documento d) => switch (d.categoria) {
    'politica' => Icons.menu_book_outlined,
    'formulario' => Icons.description_outlined,
    'manual' => Icons.auto_stories_outlined,
    _ => Icons.insert_drive_file_outlined,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final docs = ref.watch(documentosProvider);
    final lista = docs.value ?? const <Documento>[];
    if (docs.hasValue && lista.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 36),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SectionHeader('Recursos', accion: 'Ver todos', alTocar: () => context.push('/perfil?tab=doc')),
          docs.when(
            loading: () => const Esqueleto(alto: 90),
            error: (e, _) => Vacio(describirError(e)),
            data: (items) => FilaDeslizable(
              gap: 6,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: [
                for (var i = 0; i < items.length; i++)
                  () {
                    final (bg, ink) = AppColors.avatares[_colores[i % _colores.length]]!;
                    return Semantics(
                      button: true,
                      label: 'Abrir ${items[i].titulo}',
                      child: InkWell(
                        onTap: () => context.push('/perfil?tab=doc'),
                        borderRadius: BorderRadius.circular(12),
                        child: SizedBox(
                          width: 74,
                          child: Column(
                            children: [
                              Container(
                                width: 62,
                                height: 62,
                                padding: const EdgeInsets.all(1.5),
                                decoration: const BoxDecoration(shape: BoxShape.circle, color: Color(0xFFD6D9E0)),
                                child: Container(
                                  decoration: BoxDecoration(shape: BoxShape.circle, color: bg, border: Border.all(color: AppColors.surface, width: 3)),
                                  child: Icon(_icono(items[i]), size: 24, color: ink),
                                ),
                              ),
                              const SizedBox(height: 6),
                              SizedBox(
                                height: 30,
                                child: Text(
                                  items[i].titulo,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, height: 1.2),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  }(),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- tablon

class _Tablon extends ConsumerStatefulWidget {
  const _Tablon();
  @override
  ConsumerState<_Tablon> createState() => _TablonState();
}

class _TablonState extends ConsumerState<_Tablon> {
  final _ctrl = PageController(viewportFraction: 1);
  int _pagina = 0;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final noLeidos = ref.watch(anunciosDeProvider('noLeidos'));
    final todos = ref.watch(anunciosDeProvider('todos'));
    final destinos = ref.watch(destinosProvider).value;
    final puedePublicar = destinos != null && (destinos.empresa || destinos.areas.isNotEmpty);
    // No leidos primero, maximo 6 (como la web).
    final vistos = <int>{};
    final anuncios = <Anuncio>[
      for (final a in [...(noLeidos.value ?? const <Anuncio>[]), ...(todos.value ?? const <Anuncio>[])])
        if (vistos.add(a.id)) a,
    ].take(6).toList();
    final cargando = noLeidos.isLoading && todos.isLoading;
    return Padding(
      padding: const EdgeInsets.only(top: 36),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(16, 28, 16, 12),
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: Color(0xFFF4F6FA), width: 8))),
            child: Row(
              children: [
                const Expanded(child: Text('Tablón de anuncios', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: AppColors.blue))),
                Enlace('Ver todos', alTocar: () => context.go('/anuncios')),
                if (puedePublicar) ...[
                  const SizedBox(width: 8),
                  Semantics(
                    button: true,
                    label: 'Publicar',
                    child: Material(
                      color: AppColors.blue,
                      borderRadius: BorderRadius.circular(10),
                      child: InkWell(
                        onTap: () => context.go('/anuncios?id=nuevo'),
                        borderRadius: BorderRadius.circular(10),
                        child: const SizedBox(width: 32, height: 32, child: Icon(Icons.add_rounded, size: 18, color: Colors.white)),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (cargando)
            const Esqueleto(alto: 260)
          else if (anuncios.isEmpty)
            const Vacio('Todavía no hay anuncios.')
          else ...[
            LayoutBuilder(
              builder: (context, c) {
                // Cada tarjeta mide el ancho menos 40, para que asome la siguiente.
                final fraccion = (c.maxWidth - 40) / c.maxWidth;
                return _Carrusel(
                  anuncios: anuncios,
                  fraccion: fraccion,
                  alCambiar: (i) {
                    setState(() => _pagina = i);
                    ref.read(feedProvider.notifier).vistos([anuncios[i].id]);
                  },
                );
              },
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(0, 10, 0, 4),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (var i = 0; i < anuncios.length; i++)
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      margin: const EdgeInsets.symmetric(horizontal: 2.5),
                      width: i == _pagina ? 18 : 6,
                      height: 6,
                      decoration: BoxDecoration(color: i == _pagina ? AppColors.blue : const Color(0xFFC9D3E6), borderRadius: BorderRadius.circular(3)),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _Carrusel extends StatefulWidget {
  const _Carrusel({required this.anuncios, required this.fraccion, required this.alCambiar});
  final List<Anuncio> anuncios;
  final double fraccion;
  final ValueChanged<int> alCambiar;
  @override
  State<_Carrusel> createState() => _CarruselState();
}

class _CarruselState extends State<_Carrusel> {
  late final PageController _c = PageController(viewportFraction: widget.fraccion);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => widget.alCambiar(0));
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Alto fijo para el carrusel: las tarjetas se recortan si son muy largas.
    return SizedBox(
      height: 560,
      child: PageView.builder(
        controller: _c,
        padEnds: false,
        onPageChanged: widget.alCambiar,
        itemCount: widget.anuncios.length,
        itemBuilder: (_, i) => Padding(
          padding: EdgeInsets.only(left: i == 0 ? 16 : 6, right: 6),
          child: Align(alignment: Alignment.topCenter, child: SingleChildScrollView(physics: const NeverScrollableScrollPhysics(), child: TablonCard(anuncio: widget.anuncios[i]))),
        ),
      ),
    );
  }
}
