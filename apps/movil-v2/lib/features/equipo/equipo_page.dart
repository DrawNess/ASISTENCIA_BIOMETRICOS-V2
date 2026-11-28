import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../marcar/marcar_sheet.dart';
import '../registro/fuera_horario_page.dart';
import '../shell/shell_page.dart';

/// Equipo / Mi equipo (brief 7.13): la asistencia de la gente a cargo. RR.HH.
/// la abre desde el boton central ("Horario de todos", toda la empresa); un
/// jefe, desde la pestana "Mi equipo" de Registro (solo su gente). Tres
/// vistas: En vivo (hoy, con la barra del dia), Por dia (las marcas de cada
/// persona) y Semana (la llegada de cada dia). Al tocar a alguien, su hoja.
class EquipoPage extends ConsumerStatefulWidget {
  const EquipoPage({super.key, this.embebida = false});

  /// Dentro de Registro (jefe): sin cabecera propia ni "Mi asistencia".
  final bool embebida;
  @override
  ConsumerState<EquipoPage> createState() => _EquipoPageState();
}

const _filtros = [('todos', 'Todos'), ('pres', 'Marcaron'), ('tarde', 'Tarde'), ('sin', 'Sin marcar'), ('aus', 'Ausentes')];

TonoChip tonoDe(String t) => switch (t) {
  'ora' => TonoChip.ora,
  'red' => TonoChip.red,
  'pur' => TonoChip.pur,
  'gry' => TonoChip.gry,
  _ => TonoChip.grn,
};

class _EquipoPageState extends ConsumerState<EquipoPage> {
  int _vista = 0;
  String? _dia;
  String _filtro = 'todos';
  String _q = '';

  bool _pasa(PersonaEquipo p) {
    final q = _q.trim().toLowerCase();
    if (q.isNotEmpty && !p.nombre.toLowerCase().contains(q) && !(p.cargo ?? '').toLowerCase().contains(q)) return false;
    return switch (_filtro) {
      'pres' => p.marco,
      'tarde' => p.minutosRetraso > 0,
      'sin' => p.estado == 'sinMarcar',
      'aus' => p.ausente,
      _ => true,
    };
  }

  Future<void> _hoja(PersonaEquipo p, AsistenciaEquipo a) {
    return mostrarHoja<void>(
      context,
      titulo: p.nombre,
      constructor: (ctx) => _HojaPersona(
        p: p,
        dia: a.fecha,
        hoy: a.hoy,
        ahora: minutosDe(a.ahora),
        alRecordar: () async {
          try {
            await ref.read(apiProvider).post('/equipo/${p.empleadoId}/recordatorio');
            if (ctx.mounted) Navigator.of(ctx).pop();
            if (mounted) mostrarToast(context, 'Recordatorio enviado a ${p.nombre.split(' ').first}');
          } catch (e) {
            if (ctx.mounted) mostrarToast(ctx, describirError(e));
          }
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final u = ref.watch(usuarioProvider);
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final todaLaEmpresa = u?.veTodaLaEmpresa ?? false;
    final dia = _vista == 1 ? (_dia ?? hoy) : hoy;
    final asistencia = _vista == 2 ? null : ref.watch(equipoAsistenciaProvider(dia));
    final semana = _vista == 2 ? ref.watch(equipoSemanaProvider(_dia ?? hoy)) : null;
    final etiqueta = asistencia?.value?.etiqueta ?? semana?.value?.etiqueta;
    final cuerpo = ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 84 + 24),
      children: [
        if (!widget.embebida && todaLaEmpresa) const _MiAsistencia(),
        const _FueraDelHorario(),
        _Cabecera(
          etiqueta: etiqueta,
          todaLaEmpresa: todaLaEmpresa,
          fecha: dia,
          hoy: hoy,
          ahora: asistencia?.value?.ahora,
          vista: _vista,
          alCambiarVista: (v) => setState(() => _vista = v),
          alElegirDia: (f) => setState(() => _dia = f),
          alBuscar: (q) => setState(() => _q = q),
          filtro: _filtro,
          alFiltrar: (f) => setState(() => _filtro = f),
          cuentas: asistencia?.value == null ? null : _cuentas(asistencia!.value!),
          conFiltros: _vista != 2 && !(_vista == 1 && dia.compareTo(hoy) > 0),
        ),
        if (_vista == 2)
          semana!.when(
            loading: () => const Esqueleto(alto: 220, margin: EdgeInsets.only(top: 12)),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(equipoSemanaProvider)),
            data: (s) => _VistaSemana(
              semana: s,
              q: _q,
              alElegirDia: (f) => setState(() {
                _vista = 1;
                _dia = f;
              }),
            ),
          )
        else
          asistencia!.when(
            loading: () => const Esqueleto(alto: 220, margin: EdgeInsets.only(top: 12)),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(equipoAsistenciaProvider)),
            data: (a) => _vista == 0
                ? _VistaEnVivo(a: a, pasa: _pasa, alTocar: (p) => _hoja(p, a))
                : _VistaDia(a: a, pasa: _pasa, alTocar: (p) => _hoja(p, a)),
          ),
        const SizedBox(height: 24),
      ],
    );
    if (widget.embebida) return cuerpo;
    return PaginaConBarra(titulo: todaLaEmpresa ? 'Horario de todos' : 'Mi equipo', indice: todaLaEmpresa ? 2 : -1, child: cuerpo);
  }

  Map<String, int> _cuentas(AsistenciaEquipo a) {
    final todas = a.personas.toList();
    return {
      'todos': todas.length,
      'pres': todas.where((p) => p.marco).length,
      'tarde': todas.where((p) => p.minutosRetraso > 0).length,
      'sin': todas.where((p) => p.estado == 'sinMarcar').length,
      'aus': todas.where((p) => p.ausente).length,
    };
  }
}

// ---------------------------------------------------------------- mi asistencia (RR.HH.)

/// `.mymk`: arriba, para RR.HH.: "Entraste a las 08:52" y el boton Marcar asistencia.
class _MiAsistencia extends ConsumerWidget {
  const _MiAsistencia();
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final md = ref.watch(miDiaProvider).value;
    final llegada = md?.llegada;
    final salida = md?.dia?.salida;
    final extra = md?.dia?.huerfanas.length ?? 0;
    final sub = llegada == null
        ? (md?.laborable == true ? 'Todavía no marcaste' : 'Hoy no tienes turno')
        : salida != null
        ? 'Entró $llegada · salió $salida${extra > 0 ? ' · $extra extra' : ''}'
        : 'Entraste a las $llegada';
    return Container(
      margin: const EdgeInsets.fromLTRB(0, 12, 0, 4),
      padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
      decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
      child: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: const BoxDecoration(color: AppColors.blueBg, shape: BoxShape.circle),
            child: const Icon(Icons.access_time_rounded, size: 20, color: AppColors.blue),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Mi asistencia', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                Text(sub, style: AppText.num(12.5, FontWeight.w700, color: AppColors.mute)),
              ],
            ),
          ),
          // Con la salida hecha se sigue marcando: la tarde del sábado, una feria (ADR-132).
          if (salida != null)
            Boton('Marcar', mini: true, alTocar: () => abrirMarcar(context, ref))
          else
            Boton('Marcar asistencia', primario: true, mini: true, alTocar: () => abrirMarcar(context, ref)),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- cabecera

/// `.hhead`: el alcance, la fecha con "17:15 · en vivo", el segmentado, la tira
/// de dias (Por dia), el buscador y los filtros con conteo.
class _Cabecera extends StatelessWidget {
  const _Cabecera({
    required this.etiqueta,
    required this.todaLaEmpresa,
    required this.fecha,
    required this.hoy,
    required this.ahora,
    required this.vista,
    required this.alCambiarVista,
    required this.alElegirDia,
    required this.alBuscar,
    required this.filtro,
    required this.alFiltrar,
    required this.cuentas,
    required this.conFiltros,
  });
  final String? etiqueta;
  final bool todaLaEmpresa;
  final String fecha;
  final String hoy;
  final String? ahora;
  final int vista;
  final ValueChanged<int> alCambiarVista;
  final ValueChanged<String> alElegirDia;
  final ValueChanged<String> alBuscar;
  final String filtro;
  final ValueChanged<String> alFiltrar;
  final Map<String, int>? cuentas;
  final bool conFiltros;

  @override
  Widget build(BuildContext context) {
    final esHoy = fecha == hoy;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: AppColors.blueBg, borderRadius: BorderRadius.circular(999)),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(todaLaEmpresa ? Icons.business_rounded : Icons.groups_rounded, size: 15, color: AppColors.blue),
                const SizedBox(width: 6),
                Text(etiqueta ?? (todaLaEmpresa ? 'Toda la empresa' : 'Mi equipo'), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.blue)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Expanded(child: Text(largaMayus(vista == 2 ? hoy : fecha), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900))),
            if (vista == 0 && ahora != null) Text('$ahora · en vivo', style: AppText.num(12.5, FontWeight.w700, color: AppColors.mute)),
            if (vista == 1 && esHoy) const Text('hoy', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
          ],
        ),
        const SizedBox(height: 12),
        Segmentado(opciones: const ['En vivo', 'Por día', 'Semana'], indice: vista, alElegir: alCambiarVista),
        if (vista == 1) _TiraDias(dia: fecha, hoy: hoy, alElegir: alElegirDia),
        const SizedBox(height: 10),
        SizedBox(
          height: 40,
          child: TextField(
            onChanged: alBuscar,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, fontFamily: AppText.familia),
            decoration: const InputDecoration(
              hintText: 'Buscar persona o cargo',
              prefixIcon: Icon(Icons.search_rounded, size: 19, color: AppColors.mute),
              isDense: true,
              contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          ),
        ),
        if (conFiltros) ...[
          const SizedBox(height: 10),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final f in _filtros) ...[
                  FiltroPildora(
                    cuentas == null ? f.$2 : '${f.$2} ${cuentas![f.$1] ?? 0}',
                    elegido: filtro == f.$1,
                    alTocar: () => alFiltrar(f.$1),
                  ),
                  const SizedBox(width: 6),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// `.tsday`: los 7 dias de la semana del dia elegido; hoy lleva un punto; el elegido va en azul.
class _TiraDias extends StatelessWidget {
  const _TiraDias({required this.dia, required this.hoy, required this.alElegir});
  final String dia;
  final String hoy;
  final ValueChanged<String> alElegir;

  @override
  Widget build(BuildContext context) {
    final d = deIso(dia);
    final lunes = d.subtract(Duration(days: d.weekday - 1));
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Row(
        children: [
          for (var i = 0; i < 7; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: () {
                final f = iso(lunes.add(Duration(days: i)));
                final elegido = f == dia;
                final esHoy = f == hoy;
                return Semantics(
                  button: true,
                  selected: elegido,
                  label: largaMayus(f),
                  child: Material(
                    color: elegido ? AppColors.blue : AppColors.surface,
                    borderRadius: BorderRadius.circular(14),
                    child: InkWell(
                      onTap: () => alElegir(f),
                      borderRadius: BorderRadius.circular(14),
                      child: Container(
                        padding: const EdgeInsets.symmetric(vertical: 7),
                        decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: Border.all(color: elegido ? AppColors.blue : AppColors.line)),
                        child: Column(
                          children: [
                            Text('LMMJVSD'[i], style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: elegido ? Colors.white : AppColors.mute)),
                            const SizedBox(height: 1),
                            Text('${lunes.add(Duration(days: i)).day}', style: AppText.num(15, FontWeight.w900, color: elegido ? Colors.white : AppColors.ink)),
                            const SizedBox(height: 3),
                            Container(width: 4, height: 4, decoration: BoxDecoration(color: esHoy ? (elegido ? Colors.white : AppColors.blue) : Colors.transparent, shape: BoxShape.circle)),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              }(),
            ),
          ],
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- en vivo

/// `.hgrp`: "Área · N".
class _TituloArea extends StatelessWidget {
  const _TituloArea(this.nombre, this.detalle);
  final String nombre;
  final String detalle;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(2, 16, 2, 8),
    child: Text.rich(
      TextSpan(
        children: [
          TextSpan(text: nombre),
          TextSpan(text: '  $detalle', style: AppText.num(12.5, FontWeight.w800, color: AppColors.mute)),
        ],
      ),
      style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: AppColors.ink2),
    ),
  );
}

/// `.hlist`: la tarjeta blanca con las filas.
class _Lista extends StatelessWidget {
  const _Lista({required this.children});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
    clipBehavior: Clip.antiAlias,
    child: Column(
      children: [
        for (var i = 0; i < children.length; i++)
          Container(decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null), child: children[i]),
      ],
    ),
  );
}

class _VistaEnVivo extends StatelessWidget {
  const _VistaEnVivo({required this.a, required this.pasa, required this.alTocar});
  final AsistenciaEquipo a;
  final bool Function(PersonaEquipo) pasa;
  final void Function(PersonaEquipo) alTocar;

  @override
  Widget build(BuildContext context) {
    final ahora = minutosDe(a.ahora);
    final grupos = [for (final g in a.areas) (nombre: g.nombre, personas: g.personas.where(pasa).toList())].where((g) => g.personas.isNotEmpty).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // `.hax`: el eje de horas, una vez arriba.
        Padding(
          padding: const EdgeInsets.fromLTRB(0, 14, 0, 0),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [for (final h in const ['06', '09', '12', '15', '18', '20']) Text(h, style: AppText.num(10.5, FontWeight.w700, color: AppColors.faint))],
          ),
        ),
        if (grupos.isEmpty) const Vacio('Nadie con este filtro.', margin: EdgeInsets.only(top: 12)),
        for (final g in grupos) ...[
          _TituloArea(g.nombre, '${g.personas.length}'),
          _Lista(
            children: [
              for (final p in g.personas)
                _FilaPersona(
                  p: p,
                  sub: [?p.cargo, if (p.entrada != null) 'entró ${p.entrada}' else if (p.motivo != null) p.motivo!].join(' · '),
                  alTocar: () => alTocar(p),
                  extra: _BarraDia(p: p, ahora: ahora, esHoy: a.fecha == a.hoy),
                ),
            ],
          ),
        ],
        const _Leyenda(
          items: [
            (Color(0xFFFBE7A6), 'Turno'),
            (AppColors.blue, 'En oficina'),
            (AppColors.ora, 'Llegó tarde'),
            (AppColors.ink, 'Ahora'),
          ],
        ),
      ],
    );
  }
}

/// `.hrow`: nombre, cargo y lo de abajo (la barra del dia o la grilla de marcas), con el chip a la derecha.
class _FilaPersona extends StatelessWidget {
  const _FilaPersona({required this.p, required this.sub, required this.alTocar, required this.extra});
  final PersonaEquipo p;
  final String sub;
  final VoidCallback alTocar;
  final Widget extra;

  @override
  Widget build(BuildContext context) {
    final (texto, tono) = p.chip;
    return Semantics(
      button: true,
      label: '${p.nombre}, $texto',
      child: InkWell(
        onTap: alTocar,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(p.nombre, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                        if (sub.isNotEmpty) Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.num(12, FontWeight.w700, color: AppColors.mute)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  StatusChip(texto, tono: tonoDe(tono), alto: 24, tam: 11.5),
                ],
              ),
              const SizedBox(height: 8),
              extra,
            ],
          ),
        ),
      ),
    );
  }
}

/// `.hbar`: la barra de 06 a 20: el turno en amarillo (lila con permiso, verde
/// con vacacion, rayado rojo sin marcar), lo trabajado en azul, el punto de la
/// llegada (naranja si fue tarde) y la linea de ahora.
class _BarraDia extends StatelessWidget {
  const _BarraDia({required this.p, required this.ahora, required this.esHoy});
  final PersonaEquipo p;
  final int ahora;
  final bool esHoy;
  @override
  Widget build(BuildContext context) => SizedBox(height: 10, child: CustomPaint(painter: _BarraPainter(p, ahora, esHoy)));
}

class _BarraPainter extends CustomPainter {
  _BarraPainter(this.p, this.ahora, this.esHoy);
  final PersonaEquipo p;
  final int ahora;
  final bool esHoy;

  static const _desde = 6 * 60;
  static const _hasta = 20 * 60;

  @override
  void paint(Canvas canvas, Size size) {
    double x(int min) => ((min - _desde) / (_hasta - _desde)).clamp(0.0, 1.0) * size.width;
    final y = (size.height - 8) / 2;
    final r = const Radius.circular(4);
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(0, y, size.width, 8), r), Paint()..color = AppColors.soft);
    final turnoColor = switch (p.estado) {
      'permiso' => AppColors.purBg,
      'vacacion' => AppColors.grnBg,
      'sinMarcar' => const Color(0xFFFBD5D5),
      _ => const Color(0xFFFBE7A6),
    };
    for (final t in p.turno) {
      final a = x(minutosDe(t.$1));
      final b = x(minutosDe(t.$2));
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(a, y, b - a, 8), r), Paint()..color = turnoColor);
    }
    // Lo trabajado: cada tramo marcado; el abierto, hasta ahora (solo hoy).
    final pares = <(String?, String?)>[(p.entrada, p.salidaAlmuerzo), (p.regreso, p.salida)];
    if (p.entrada != null && p.salidaAlmuerzo == null && p.regreso == null) pares[0] = (p.entrada, p.salida);
    for (final (a, b) in pares) {
      if (a == null) continue;
      final fin = b != null ? minutosDe(b) : (esHoy ? ahora : null);
      if (fin == null || fin <= minutosDe(a)) continue;
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x(minutosDe(a)), y, x(fin) - x(minutosDe(a)), 8), r), Paint()..color = AppColors.blue.withValues(alpha: .9));
    }
    if (p.entrada != null) {
      final c = Offset(x(minutosDe(p.entrada!)), y + 4);
      canvas.drawCircle(c, 5, Paint()..color = Colors.white);
      canvas.drawCircle(c, 5, Paint()..color = (p.minutosRetraso > 0 ? AppColors.ora : AppColors.blue)..style = PaintingStyle.stroke..strokeWidth = 2.5);
    }
    if (esHoy && ahora >= _desde && ahora <= _hasta) {
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x(ahora) - 1, y - 4, 2, 16), const Radius.circular(1)), Paint()..color = AppColors.ink.withValues(alpha: .55));
    }
  }

  @override
  bool shouldRepaint(covariant _BarraPainter old) => old.p != p || old.ahora != ahora || old.esHoy != esHoy;
}

class _Leyenda extends StatelessWidget {
  const _Leyenda({required this.items});
  final List<(Color, String)> items;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 16),
    child: Wrap(
      spacing: 14,
      runSpacing: 8,
      children: [
        for (final (c, t) in items)
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(width: 16, height: 7, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(4))),
              const SizedBox(width: 6),
              Text(t, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
            ],
          ),
      ],
    ),
  );
}

// ---------------------------------------------------------------- por dia

class _VistaDia extends StatelessWidget {
  const _VistaDia({required this.a, required this.pasa, required this.alTocar});
  final AsistenciaEquipo a;
  final bool Function(PersonaEquipo) pasa;
  final void Function(PersonaEquipo) alTocar;

  @override
  Widget build(BuildContext context) {
    final futuro = a.fecha.compareTo(a.hoy) > 0;
    final esHoy = a.fecha == a.hoy;
    final grupos = [for (final g in a.areas) (nombre: g.nombre, personas: g.personas.where(pasa).toList())].where((g) => g.personas.isNotEmpty).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // `.tssum`
        Container(
          margin: const EdgeInsets.only(top: 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: AppColors.sky, borderRadius: BorderRadius.circular(18)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('${largaMayus(a.fecha)}${esHoy ? ' · hoy' : ''}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              if (a.conTurno == 0)
                const Text('Nadie tiene turno', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink2))
              else if (futuro)
                Text('Día programado · ${a.conTurno} con turno', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink2))
              else
                Row(
                  children: [
                    _Cifra('${a.marcaron}', 'Marcaron'),
                    _Cifra('${a.tarde}', 'Tarde', color: AppColors.oraInk, borde: true),
                    _Cifra('${a.sinMarcar}', 'Sin marcar', color: const Color(0xFFB42318), borde: true),
                    _Cifra(_dur(a.minutosTrabajados), 'Horas del equipo', borde: true),
                  ],
                ),
            ],
          ),
        ),
        if (grupos.isEmpty) const Vacio('Nadie con este filtro.', margin: EdgeInsets.only(top: 12)),
        for (final g in grupos) ...[
          _TituloArea(g.nombre, () {
            final tot = g.personas.fold<int>(0, (s, p) => s + p.minutosTrabajados);
            return '${g.personas.length}${tot > 0 ? ' · ${_dur(tot)}' : ''}';
          }()),
          _Lista(
            children: [
              for (final p in g.personas)
                _FilaPersona(
                  p: p,
                  sub: p.cargo ?? '',
                  alTocar: () => alTocar(p),
                  extra: p.marco || p.estado == 'sinMarcar'
                      ? _GrillaMarcas(p: p)
                      : Text(
                          switch (p.estado) {
                            'programado' => 'Turno ${p.turnoTexto ?? ''}',
                            'libre' => 'Día libre',
                            _ => p.motivo ?? '',
                          },
                          style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.mute),
                        ),
                ),
            ],
          ),
        ],
      ],
    );
  }
}

/// `.tsk span`: un numero con su etiqueta abajo.
class _Cifra extends StatelessWidget {
  const _Cifra(this.valor, this.etiqueta, {this.color, this.borde = false});
  final String valor;
  final String etiqueta;
  final Color? color;
  final bool borde;
  @override
  Widget build(BuildContext context) => Expanded(
    child: Container(
      padding: EdgeInsets.only(left: borde ? 10 : 0),
      decoration: borde ? BoxDecoration(border: Border(left: BorderSide(color: AppColors.ink.withValues(alpha: .08)))) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(valor, maxLines: 1, style: AppText.num(18, FontWeight.w900, color: color ?? AppColors.ink)),
          Text(etiqueta, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
        ],
      ),
    ),
  );
}

/// `.tsg`: Entrada · Alm. · Regreso · Salida · Horas.
class _GrillaMarcas extends StatelessWidget {
  const _GrillaMarcas({required this.p});
  final PersonaEquipo p;
  @override
  Widget build(BuildContext context) {
    final celdas = [
      ('Entrada', p.entrada, p.estado == 'sinMarcar' ? const Color(0xFFB42318) : (p.minutosRetraso > 0 ? AppColors.oraInk : null)),
      ('Alm.', p.salidaAlmuerzo, null),
      ('Regreso', p.regreso, null),
      ('Salida', p.salida, null),
      ('Horas', p.minutosTrabajados > 0 ? _dur(p.minutosTrabajados) : null, AppColors.blue),
    ];
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 2),
      decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(12)),
      child: Row(
        children: [
          for (var i = 0; i < celdas.length; i++)
            Expanded(
              flex: i == 4 ? 115 : 100,
              child: Container(
                decoration: i > 0 ? const BoxDecoration(border: Border(left: BorderSide(color: AppColors.line))) : null,
                child: Column(
                  children: [
                    Text(celdas[i].$1, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: AppColors.mute)),
                    const SizedBox(height: 1),
                    Text(celdas[i].$2 ?? '—', style: AppText.num(13.5, FontWeight.w900, color: celdas[i].$2 == null ? AppColors.faint : (celdas[i].$3 ?? AppColors.ink))),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- semana

class _VistaSemana extends StatelessWidget {
  const _VistaSemana({required this.semana, required this.q, required this.alElegirDia});
  final SemanaEquipo semana;
  final String q;
  final ValueChanged<String> alElegirDia;

  @override
  Widget build(BuildContext context) {
    final busca = q.trim().toLowerCase();
    bool pasa(PersonaSemana p) => busca.isEmpty || p.nombre.toLowerCase().contains(busca) || (p.cargo ?? '').toLowerCase().contains(busca);
    final grupos = [for (final g in semana.areas) (nombre: g.nombre, personas: g.personas.where(pasa).toList())].where((g) => g.personas.isNotEmpty).toList();
    final d0 = deIso(semana.desde);
    final d6 = deIso(semana.hasta);
    final titulo = d0.month == d6.month ? 'Semana del ${d0.day} al ${d6.day} de ${mesNombre(d6)}' : 'Semana del ${diaMes(semana.desde)} al ${diaMes(semana.hasta)}';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          margin: const EdgeInsets.only(top: 12),
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(18), border: Border.all(color: AppColors.line)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(titulo, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900)),
              const SizedBox(height: 8),
              Row(
                children: [
                  const SizedBox(width: 92),
                  for (var i = 0; i < semana.dias.length; i++)
                    Expanded(
                      child: Semantics(
                        button: true,
                        label: 'Ver el ${largaMayus(semana.dias[i])}',
                        child: InkWell(
                          onTap: () => alElegirDia(semana.dias[i]),
                          borderRadius: BorderRadius.circular(8),
                          child: Column(
                            children: [
                              Text('LMMJVSD'[i], style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: AppColors.mute)),
                              Text(
                                '${deIso(semana.dias[i]).day}',
                                style: AppText.num(13, FontWeight.w900, color: semana.dias[i] == semana.hoy ? AppColors.blue : AppColors.ink),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
        if (grupos.isEmpty) const Vacio('Nadie con ese nombre.', margin: EdgeInsets.only(top: 12)),
        for (final g in grupos) ...[
          _TituloArea(g.nombre, '${g.personas.length}'),
          _Lista(
            children: [
              for (final p in g.personas)
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 92,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(p.nombre, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900, height: 1.2)),
                            if (p.cargo != null) Text(p.cargo!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
                          ],
                        ),
                      ),
                      for (final d in p.dias) Expanded(child: _CeldaSemana(d: d)),
                    ],
                  ),
                ),
            ],
          ),
        ],
        const _LeyendaSemana(),
      ],
    );
  }
}

/// `.wk`: la llegada del dia (tarde en naranja), "—" sin marcar, Vac, Perm, o la hora programada en gris.
class _CeldaSemana extends StatelessWidget {
  const _CeldaSemana({required this.d});
  final DiaSemanaEquipo d;
  @override
  Widget build(BuildContext context) {
    final (texto, bg, fg) = switch (d.estado) {
      'vacacion' => ('Vac', AppColors.grnBg, AppColors.grnInk),
      'permiso' => ('Perm', AppColors.purBg, AppColors.purInk),
      'sinMarcar' => ('—', const Color(0xFFFDECEC), const Color(0xFFC62828)),
      'programado' => (d.entradaEsperada ?? '—', AppColors.soft, AppColors.faint),
      'libre' => ('—', Colors.transparent, AppColors.faint),
      _ => (
        d.llegada?.replaceFirst(RegExp(r'^0'), '') ?? '—',
        d.minutosRetraso > 0 ? AppColors.oraSoft : AppColors.soft,
        d.minutosRetraso > 0 ? AppColors.oraInk : AppColors.ink,
      ),
    };
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 1.5),
      height: 26,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(7)),
      child: Text(texto, style: AppText.num(10.5, FontWeight.w800, color: fg)),
    );
  }
}

class _LeyendaSemana extends StatelessWidget {
  const _LeyendaSemana();
  @override
  Widget build(BuildContext context) {
    Widget muestra(String t, Color bg, Color fg, String etiqueta) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
          child: Text(t, style: AppText.num(10.5, FontWeight.w800, color: fg)),
        ),
        const SizedBox(width: 6),
        Text(etiqueta, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.mute)),
      ],
    );
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Wrap(
        spacing: 14,
        runSpacing: 8,
        children: [
          muestra('8:35', AppColors.soft, AppColors.ink, 'Llegó'),
          muestra('8:52', AppColors.oraSoft, AppColors.oraInk, 'Llegó tarde'),
          muestra('—', const Color(0xFFFDECEC), const Color(0xFFC62828), 'Sin marcar'),
          muestra('8:40', AppColors.soft, AppColors.faint, 'Programado'),
          muestra('Vac', AppColors.grnBg, AppColors.grnInk, 'Vacación'),
          muestra('Perm', AppColors.purBg, AppColors.purInk, 'Permiso'),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- la hoja de una persona

/// `perSheet`: cargo y area con el chip, el motivo si esta de permiso, las
/// marcas del dia con la barra y lo trabajado, el horario y "Recordarle marcar".
class _HojaPersona extends StatelessWidget {
  const _HojaPersona({required this.p, required this.dia, required this.hoy, required this.ahora, required this.alRecordar});
  final PersonaEquipo p;
  final String dia;
  final String hoy;
  final int ahora;
  final Future<void> Function() alRecordar;

  @override
  Widget build(BuildContext context) {
    final (chipTexto, tono) = p.chip;
    final esHoy = dia == hoy;
    final nombres = ['Entrada', 'Salida alm.', 'Regreso', 'Salida'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text([?p.cargo, ?p.area].join(' · '), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.mute))),
            StatusChip(chipTexto, tono: tonoDe(tono)),
          ],
        ),
        if (p.motivo != null) ...[
          const SizedBox(height: 12),
          CajaInfo(p.motivo!, icono: p.estado == 'vacacion' ? Icons.wb_sunny_outlined : Icons.medical_services_outlined),
        ],
        const SizedBox(height: 14),
        _Tarjeta(
          titulo: esHoy ? 'Marcas de hoy' : 'Marcas del ${diaCorto(dia)}',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 4),
                decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(16)),
                child: Row(
                  children: [
                    for (var i = 0; i < 4; i++)
                      Expanded(
                        child: Container(
                          decoration: i > 0 ? BoxDecoration(border: Border(left: BorderSide(color: AppColors.ink.withValues(alpha: .08)))) : null,
                          child: Column(
                            children: [
                              Text(nombres[i], style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.mute)),
                              const SizedBox(height: 2),
                              Text(
                                p.marcas[i] ?? '—',
                                style: AppText.num(17, FontWeight.w900, color: p.marcas[i] == null ? AppColors.faint : (i == 0 && p.minutosRetraso > 0 ? AppColors.oraInk : AppColors.ink)),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (p.marco) ...[
                const SizedBox(height: 10),
                _BarraDia(p: p, ahora: ahora, esHoy: esHoy),
                const SizedBox(height: 8),
                Text.rich(
                  TextSpan(
                    children: [
                      const TextSpan(text: 'Trabajó '),
                      TextSpan(text: _dur(p.minutosTrabajados), style: AppText.num(13, FontWeight.w900)),
                      if (p.minutosRetraso > 0) ...[
                        const TextSpan(text: ' · llegó '),
                        TextSpan(text: '${p.minutosRetraso} min', style: AppText.num(13, FontWeight.w900, color: AppColors.oraInk)),
                        const TextSpan(text: ' tarde'),
                      ],
                    ],
                  ),
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink2),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 10),
        _Tarjeta(
          titulo: 'Horario',
          child: Text(p.turnoTexto ?? 'Sin turno ese día', style: AppText.num(14, FontWeight.w800)),
        ),
        if (p.estado == 'sinMarcar') ...[
          const SizedBox(height: 14),
          Boton('Recordarle marcar', primario: true, alto: 48, ancho: double.infinity, icono: const Icon(Icons.notifications_outlined), alTocar: alRecordar),
        ],
      ],
    );
  }
}

/// `.hcard`: tarjeta con titulo en negrita y el contenido.
class _Tarjeta extends StatelessWidget {
  const _Tarjeta({required this.titulo, required this.child});
  final String titulo;
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
        const SizedBox(height: 10),
        child,
      ],
    ),
  );
}

/// 542 → "9h 02m"
String _dur(int min) => '${min ~/ 60}h ${(min % 60).toString().padLeft(2, '0')}m';

/// El acceso a las marcas fuera del horario de la gente a cargo (ADR-132), con cuántos días
/// faltan decidir. No se muestra a quien no decide por nadie.
class _FueraDelHorario extends ConsumerWidget {
  const _FueraDelHorario();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(fueraHorarioProvider(isoMes(DateTime.now())));
    final d = r.value;
    if (d == null || ((d['dias'] as List?) ?? const []).isEmpty) return const SizedBox.shrink();
    final n = (d['pendientes'] as num?)?.toInt() ?? 0;
    return AppCard(
      margin: const EdgeInsets.only(top: 8, bottom: 4),
      alTocar: () => context.push('/registro/fuera-horario'),
      child: Row(
        children: [
          const Icon(Icons.more_time_rounded, color: AppColors.ora),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Fuera del horario', style: AppText.tarjeta),
                Text(n == 0 ? 'Nada por decidir este mes' : n == 1 ? '1 día por decidir' : '$n días por decidir', style: AppText.secundario),
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: AppColors.mute),
        ],
      ),
    );
  }
}
