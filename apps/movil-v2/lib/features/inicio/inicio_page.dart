import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/actualizacion.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/animaciones.dart';
import '../../core/widgets/widgets.dart';
import '../agenda/agenda_page.dart' show calendarioDe;
import '../anuncios/anuncios_repo.dart';
import '../anuncios/tablon_card.dart';
import '../historias/story_viewer.dart';
import 'linea_tiempo.dart';

/// Inicio (seccion 7.1): el hero "Mi dia", Pendiente de mi y la tarjeta de
/// equipo, Mi semana, Mis vacaciones con calendario, Proximas celebraciones,
/// Mis tareas, Proximos eventos, Recursos y el Tablon de anuncios. Cada
/// seccion entra suave (seccion 10).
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
    final secciones = <Widget>[
      const _Hero(),
      // Hay una version nueva de la app sin instalar (ADR-113).
      const TarjetaVersionNueva(),
      // Tambien quien coordina una sede y tiene visto buenos por dar (ADR-097).
      if (u != null && (avisos?.bandeja ?? 0) > 0) _Pendiente(n: avisos!.bandeja),
      if (u != null && u.veEquipo) const _EquipoHoy(),
      const _Semana(),
      const _Vacaciones(),
      const _Celebraciones(),
      const _Tareas(),
      const _ProximoEvento(),
      const _Recursos(),
      const _Tablon(),
    ];
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: _refrescar,
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 40),
        children: [for (final (i, s) in secciones.indexed) EntradaSuave(indice: i, child: s)],
      ),
    );
  }
}

// ---------------------------------------------------------------- hero

/// `.hero.hac`: todo centrado. La hora de llegada cuenta hacia arriba, el
/// retraso va en una frase, la jornada en vivo se actualiza cada minuto.
class _Hero extends ConsumerStatefulWidget {
  const _Hero();
  @override
  ConsumerState<_Hero> createState() => _HeroState();
}

class _HeroState extends ConsumerState<_Hero> {
  Timer? _cadaMinuto;

  @override
  void initState() {
    super.initState();
    _cadaMinuto = Timer.periodic(const Duration(minutes: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _cadaMinuto?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final md = ref.watch(miDiaProvider);
    final semana = ref.watch(semanaProvider).value ?? const <DiaAsistencia>[];
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final d = md.value?.dia;
    final r = md.value?.resumen;
    final llegada = md.value?.llegada;
    final retraso = md.value?.retraso ?? 0;
    final entrada = md.value?.entradaEsperada;
    final ahora = DateTime.now();
    final minAhora = ahora.hour * 60 + ahora.minute;
    final cabecera = md.isLoading
        ? ' '
        : llegada != null
        ? 'Hoy llegaste a las'
        : d?.asuetoCompleto == true
        ? 'Hoy tienes asueto'
        : md.value?.laborable == true
        ? 'Hoy todavía no marcaste'
        : md.value?.vinculado == false
        ? 'Tu cuenta no tiene ficha'
        : 'Hoy no tienes turno';
    // clamp(84px, 26cqw, 104px): el ancho del telefono manda.
    final tamGrande = (MediaQuery.sizeOf(context).width * .26).clamp(84.0, 104.0);
    final estiloGrande = AppText.num(tamGrande, FontWeight.w900, height: .88, spacing: -tamGrande * .035);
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
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Etiqueta('${largaMayusculas(hoy)} · Mi día', color: AppColors.ink2),
              const SizedBox(height: 14),
              // `.cap3`
              Text(
                cabecera.toUpperCase(),
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: .96, color: AppColors.mute),
              ),
              const SizedBox(height: 6),
              if (llegada != null) ContadorHora(llegada, estilo: estiloGrande) else Text(md.isLoading ? '' : '—', style: estiloGrande),
              const SizedBox(height: 12),
              _FraseRetraso(llegada: llegada, retraso: retraso, entrada: entrada),
              // El asueto de hoy, con el motivo (ADR-123).
              if (d?.asuetoTexto != null) ...[
                const SizedBox(height: 6),
                Text('Hoy ${d!.asuetoTexto![0].toLowerCase()}${d.asuetoTexto!.substring(1)}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.grnInk)),
              ],
              // Medio día o unas horas de permiso hoy (ADR-096): el resto del día se trabaja.
              if (d?.permisoParcialTexto != null) ...[
                const SizedBox(height: 6),
                Text('Hoy: ${d!.permisoParcialTexto![0].toLowerCase()}${d.permisoParcialTexto!.substring(1)}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.purInk)),
              ],
              const SizedBox(height: 20),
              _MarcasHoy(dia: d),
              const SizedBox(height: 16),
              if (d != null && d.tramos.isNotEmpty) ...[
                _Jornada(dia: d, minAhora: minAhora, esHoy: d.fecha == iso(ahora)),
                const SizedBox(height: 4),
                LineaTiempo(dia: d, hoy: hoy),
                const SizedBox(height: 16),
              ],
              Row(
                children: [
                  Expanded(
                    child: Tile(
                      titulo: 'Retraso este mes',
                      pie: r == null || r.retrasoCantidad == 0 ? 'ninguno' : 'en ${r.retrasoCantidad} ${r.retrasoCantidad == 1 ? 'día' : 'días'}',
                      alTocar: () => context.go('/registro/asistencia'),
                      child: ContadorNumero(r?.retrasoMinutos ?? 0, estilo: AppText.num(24, FontWeight.w900, color: AppColors.oraInk, height: 1.15), sufijo: ' min'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Tile(
                      titulo: 'Permisos este mes',
                      valor: '${dias(r?.permisosDias ?? 0)} días',
                      // Los permisos por horas no suman días (ADR-096): van en el pie.
                      pie: (r?.permisosHoras ?? 0) > 0
                          ? 'y ${horasTexto(r!.permisosHoras)} por horas'
                          : (r?.permisosDias ?? 0) == 0
                              ? 'ninguno'
                              : 'aprobados',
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

/// `.lt-fr`: punto de 8 con halo y "12 min después de tu entrada · 08:40";
/// a tiempo, el punto es verde: "A tiempo · tu entrada 08:40".
class _FraseRetraso extends StatelessWidget {
  const _FraseRetraso({required this.llegada, required this.retraso, required this.entrada});
  final String? llegada;
  final int retraso;
  final String? entrada;

  @override
  Widget build(BuildContext context) {
    if (llegada == null && entrada == null) return const SizedBox(height: 20);
    final tarde = llegada != null && retraso > 0;
    final color = llegada == null ? AppColors.faint : (tarde ? AppColors.ora : AppColors.grn);
    const fuerte = TextStyle(color: AppColors.oraInk, fontWeight: FontWeight.w900);
    const gris = TextStyle(color: AppColors.mute);
    return Text.rich(
      TextSpan(
        children: [
          WidgetSpan(
            alignment: PlaceholderAlignment.middle,
            child: Container(
              width: 8,
              height: 8,
              margin: const EdgeInsets.only(right: 8),
              decoration: BoxDecoration(color: color, shape: BoxShape.circle, boxShadow: [BoxShadow(color: color.withValues(alpha: .16), spreadRadius: 4)]),
            ),
          ),
          if (tarde) ...[
            TextSpan(text: '$retraso min', style: fuerte),
            const TextSpan(text: ' después de tu entrada'),
            if (entrada != null) TextSpan(text: ' · $entrada', style: gris),
          ] else if (llegada != null) ...[
            const TextSpan(text: 'A tiempo'),
            if (entrada != null) TextSpan(text: ' · tu entrada $entrada', style: gris),
          ] else ...[
            const TextSpan(text: 'Tu entrada es a las '),
            TextSpan(text: entrada, style: const TextStyle(fontWeight: FontWeight.w900, color: AppColors.ink)),
          ],
        ],
      ),
      textAlign: TextAlign.center,
      style: AppText.num(14.5, FontWeight.w600, color: AppColors.ink2),
    );
  }
}

/// `.hturn.jr`: anillo de 20 y "Jornada 84 %" a la izquierda; "faltan 1h 14m" a la derecha.
/// Lo trabajado es lo que va de cada tramo del turno desde la llegada.
class _Jornada extends StatelessWidget {
  const _Jornada({required this.dia, required this.minAhora, required this.esHoy});
  final DiaAsistencia dia;
  final int minAhora;
  final bool esHoy;

  @override
  Widget build(BuildContext context) {
    final tramos = dia.tramos;
    final llegada = dia.llegada == null ? null : minutosDe(dia.llegada!);
    var trabajado = 0;
    var total = 0;
    for (final t in tramos) {
      total += t.$2 - t.$1;
      if (llegada != null && esHoy) trabajado += math.max(0, math.min(minAhora, t.$2) - math.max(llegada, t.$1));
    }
    final pct = total == 0 ? 0.0 : (trabajado / total).clamp(0.0, 1.0);
    final salida = tramos.last.$2;
    final faltan = salida - minAhora;
    final derecha = !esHoy
        ? ''
        : llegada == null
        ? (minAhora < tramos.first.$1 ? 'empieza a las ${horaDeMinutos(tramos.first.$1)}' : 'sin marcar')
        : faltan > 0
        ? 'faltan ${faltan ~/ 60}h ${(faltan % 60).toString().padLeft(2, '0')}m'
        : 'jornada completa';
    const estilo = TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.ink2);
    return Semantics(
      label: 'Jornada ${(pct * 100).round()} %, $derecha',
      child: Row(
        children: [
          AnilloProgreso(pct),
          const SizedBox(width: 6),
          Text.rich(
            TextSpan(
              children: [
                const TextSpan(text: 'Jornada '),
                TextSpan(text: '${(pct * 100).round()} %', style: AppText.num(12.5, FontWeight.w800, color: AppColors.blue)),
              ],
            ),
            style: estilo,
          ),
          const Spacer(),
          Text(derecha, style: AppText.num(12.5, FontWeight.w800, color: AppColors.blue)),
        ],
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

// ---------------------------------------------------------------- equipo hoy

/// `.eqc`: tarjeta blanca con "3 /4 en oficina", la barra apilada (a tiempo,
/// tarde, sin marcar, ausentes) y la leyenda en dos columnas. Jefe: "Mi equipo
/// hoy"; RR.HH.: "Equipo hoy · toda la empresa".
class _EquipoHoy extends ConsumerWidget {
  const _EquipoHoy();

  static const _rojo = Color(0xFFE5484D);
  static const _lila = Color(0xFFB9A7F0);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    final equipo = ref.watch(equipoHoyProvider);
    final e = equipo.value;
    if (equipo.hasError || (equipo.hasValue && e == null)) return const SizedBox.shrink();
    final todaLaEmpresa = e?.todaLaEmpresa ?? u?.veTodaLaEmpresa ?? false;
    final total = e?.total ?? 0;
    final partes = [
      (e?.aTiempo ?? 0, AppColors.grn, 'A tiempo'),
      (e?.tarde ?? 0, AppColors.ora, 'Tarde'),
      (e?.sinMarcar ?? 0, _rojo, 'Sin marcar'),
      (e?.ausentes ?? 0, _lila, 'Ausentes'),
    ];
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
      child: Semantics(
        button: true,
        label: todaLaEmpresa ? 'Equipo hoy, toda la empresa' : 'Mi equipo hoy',
        child: Material(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(22),
          child: InkWell(
            onTap: () => todaLaEmpresa ? context.push('/equipo') : context.go('/registro/equipo'),
            borderRadius: BorderRadius.circular(22),
            child: Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(22), border: Border.all(color: AppColors.line)),
              child: e == null
                  ? const Esqueleto(alto: 96, margin: EdgeInsets.zero)
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            Expanded(child: Text(todaLaEmpresa ? 'Equipo hoy · toda la empresa' : 'Mi equipo hoy', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900))),
                            Text(todaLaEmpresa ? 'Horario de todos' : 'Ver asistencia', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: AppColors.blue)),
                            const Icon(Icons.chevron_right_rounded, size: 15, color: AppColors.blue),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.baseline,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                            ContadorNumero(e.enOficina, estilo: AppText.num(36, FontWeight.w900, height: 1)),
                            const SizedBox(width: 6),
                            Text('/$total en oficina', style: AppText.num(14, FontWeight.w700, color: AppColors.mute)),
                          ],
                        ),
                        const SizedBox(height: 10),
                        ClipRRect(
                          borderRadius: BorderRadius.circular(4),
                          child: SizedBox(
                            height: 8,
                            child: ColoredBox(
                              color: AppColors.soft,
                              child: Row(
                                children: [
                                  for (final p in partes)
                                    if (p.$1 > 0) Expanded(flex: p.$1, child: Container(color: p.$2, margin: const EdgeInsets.only(right: 2))),
                                ],
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        for (var i = 0; i < partes.length; i += 2)
                          Padding(
                            padding: EdgeInsets.only(top: i == 0 ? 0 : 4),
                            child: Row(
                              children: [
                                for (final p in partes.sublist(i, math.min(i + 2, partes.length))) Expanded(child: _Leyenda(color: p.$2, texto: p.$3, n: p.$1)),
                              ],
                            ),
                          ),
                      ],
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Leyenda extends StatelessWidget {
  const _Leyenda({required this.color, required this.texto, required this.n});
  final Color color;
  final String texto;
  final int n;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 12),
    child: Row(
      children: [
        Container(width: 8, height: 8, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 6),
        Expanded(child: Text(texto, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2))),
        Text('$n', style: AppText.num(12.5, FontWeight.w900)),
      ],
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

// ---------------------------------------------------------------- mis vacaciones

/// `.vac2` (brief 3b): tarjeta verde con los dias disponibles en grande, la
/// barra (aprobados y en tramite sobre ganados), los tres datos, el calendario
/// del mes con los dias de vacacion y los puntitos de la agenda, y el boton.
class _Vacaciones extends ConsumerWidget {
  const _Vacaciones();

  static const _tinta = Color(0xFF17213A);
  static const _verdeTexto = Color(0xFF3E5A44);
  static const _verde = Color(0xFF2E8B3E);
  static const _naranja = Color(0xFFE58A0E);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final vac = ref.watch(vacacionesProvider).value;
    final permisos = ref.watch(misPermisosProvider).value ?? const <Permiso>[];
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final mes = hoy.substring(0, 7);
    final agenda = ref.watch(agendaMesProvider(mes)).value ?? const <ItemAgenda>[];
    if (!verMisVacaciones(ref.watch(usuarioProvider), vac)) return const SizedBox.shrink();
    if (vac != null && !vac.vinculado) return const SizedBox.shrink();

    // Dias de vacacion aprobados y en tramite, y cuantos dias esperan.
    final aprobados = <String>{};
    final enTramite = <String>{};
    var diasEnTramite = 0.0;
    for (final p in permisos) {
      if (!p.esVacacion || !(p.aprobado || p.enTramite)) continue;
      for (var d = deIso(p.desde); !d.isAfter(deIso(p.hasta)); d = d.add(const Duration(days: 1))) {
        (p.vale ? aprobados : enTramite).add(iso(d));
      }
      if (p.enTramite) diasEnTramite += p.dias;
    }
    // Hasta 3 puntitos por dia con lo que hay en la agenda.
    final puntos = <String, List<Color>>{};
    for (final it in agenda) {
      for (var d = it.dia; !d.isAfter(it.diaFin); d = d.add(const Duration(days: 1))) {
        final k = iso(d);
        if (k.startsWith(mes)) (puntos[k] ??= []).add(calendarioDe(it.tipo).$1);
      }
    }
    final hoyD = deIso(hoy);
    final primero = DateTime(hoyD.year, hoyD.month, 1);
    final inicio = primero.subtract(Duration(days: primero.weekday - 1));
    final celdas = <DateTime>[];
    for (var i = 0; i < 42; i++) {
      final real = inicio.add(Duration(days: i));
      if (i == 35 && real.month != hoyD.month) break;
      celdas.add(real);
    }
    // La barra: lo aprobado y lo en tramite sobre los dias activos (ADR-106).
    final activos = vac?.diasActivos ?? 0;
    final g = activos > 0 ? ((vac?.usados ?? 0) / activos).clamp(0.0, 1.0) : 0.0;
    final o = activos > 0 ? (diasEnTramite / activos).clamp(0.0, 1 - g) : 0.0;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
        decoration: BoxDecoration(color: const Color(0xFFEAF6EA), borderRadius: BorderRadius.circular(26)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                const Expanded(child: Text('Mis vacaciones', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: _tinta))),
                Enlace('Detalle', tam: 15, alTocar: () => context.go('/registro/permisos')),
              ],
            ),
            const SizedBox(height: 14),
            if (vac != null && !vac.activosVisible) ...[
              // Sin permiso para ver su saldo (ADR-106): ni el numero ni la barra.
              const Text('El saldo lo informa RR.HH.', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: _tinta)),
              const SizedBox(height: 6),
              const Text('Aquí ves lo aprobado y lo que está en trámite', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: _verdeTexto)),
            ] else ...[
              if (vac == null)
                Text('—', style: AppText.num(64, FontWeight.w900, height: .95, color: _tinta))
              else
                ContadorNumero(vac.saldo, estilo: AppText.num(64, FontWeight.w900, height: .95, spacing: -2.56, color: _tinta), formato: dias),
              const SizedBox(height: 6),
              Text(vac?.saldo.abs() == 1 ? 'día de saldo' : 'días de saldo', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: _verdeTexto)),
              for (final n in vac?.notas ?? const <String>[]) ...[
                const SizedBox(height: 4),
                Text(n, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: _verdeTexto)),
              ],
              const SizedBox(height: 22),
              ClipRRect(
                borderRadius: BorderRadius.circular(5),
                child: SizedBox(
                  height: 10,
                  child: ColoredBox(
                    color: Colors.white,
                    child: Row(
                      children: [
                        if (g > 0) Expanded(flex: (g * 1000).round(), child: Container(color: _verde, margin: const EdgeInsets.only(right: 3))),
                        if (o > 0) Expanded(flex: (o * 1000).round(), child: Container(color: _naranja)),
                        if (1 - g - o > 0) Expanded(flex: ((1 - g - o) * 1000).round(), child: const SizedBox.shrink()),
                      ],
                    ),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 18),
            Row(
              children: [
                if (vac == null || vac.activosVisible) Expanded(child: _Dato('Días activos', vac == null ? '—' : dias(vac.diasActivos))),
                Expanded(child: _Dato('Aprobados', vac == null ? '—' : dias(vac.usados))),
                Expanded(child: _Dato('En trámite', dias(diasEnTramite))),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                for (final l in const ['L', 'M', 'M', 'J', 'V', 'S', 'D'])
                  Expanded(child: Center(child: Text(l, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF7E9682))))),
              ],
            ),
            const SizedBox(height: 4),
            for (var fila = 0; fila < celdas.length; fila += 7)
              Padding(
                padding: EdgeInsets.only(top: fila == 0 ? 0 : 4),
                child: Row(
                  children: [
                    for (final real in celdas.sublist(fila, math.min(fila + 7, celdas.length)))
                      Expanded(
                        child: _DiaVacacion(
                          dia: real,
                          fuera: real.month != hoyD.month,
                          hoy: iso(real) == hoy,
                          aprobado: aprobados.contains(iso(real)),
                          enTramite: enTramite.contains(iso(real)),
                          puntos: puntos[iso(real)] ?? const [],
                          alTocar: real.month != hoyD.month ? null : () => context.go('/agenda?dia=${iso(real)}'),
                        ),
                      ),
                  ],
                ),
              ),
            const SizedBox(height: 16),
            Semantics(
              button: true,
              label: 'Solicitar ausencia',
              child: Material(
                color: const Color(0xFF1F6B2A),
                borderRadius: BorderRadius.circular(20),
                child: InkWell(
                  onTap: () => context.push('/registro/permisos/nueva'),
                  borderRadius: BorderRadius.circular(20),
                  child: const SizedBox(
                    height: 58,
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.add_rounded, size: 20, color: Colors.white),
                        SizedBox(width: 10),
                        Text('Solicitar ausencia', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: Colors.white)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// `.vkv2 span`: etiqueta chica y numero.
class _Dato extends StatelessWidget {
  const _Dato(this.k, this.v);
  final String k;
  final String v;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(k, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: _Vacaciones._verdeTexto)),
      const SizedBox(height: 4),
      Text(v, style: AppText.num(20, FontWeight.w900, color: _Vacaciones._tinta)),
    ],
  );
}

/// `.vd2`: circulo de 38. Aprobado: verde relleno; en tramite: aro naranja;
/// hoy: azul relleno; fin de semana mas claro; otro mes muy claro.
class _DiaVacacion extends StatelessWidget {
  const _DiaVacacion({
    required this.dia,
    required this.fuera,
    required this.hoy,
    required this.aprobado,
    required this.enTramite,
    required this.puntos,
    required this.alTocar,
  });
  final DateTime dia;
  final bool fuera;
  final bool hoy;
  final bool aprobado;
  final bool enTramite;
  final List<Color> puntos;
  final VoidCallback? alTocar;

  @override
  Widget build(BuildContext context) {
    final finDeSemana = dia.weekday >= DateTime.saturday;
    final ap = aprobado && !fuera;
    final tr = enTramite && !fuera;
    final fondo = hoy ? AppColors.blue : (ap ? _Vacaciones._verde : null);
    final color = hoy || ap
        ? Colors.white
        : tr
        ? const Color(0xFF8A4500)
        : fuera
        ? const Color(0xFFB7C6B9)
        : finDeSemana
        ? const Color(0xFF7E9682)
        : _Vacaciones._tinta;
    final fuerte = hoy || ap || tr;
    return Semantics(
      button: alTocar != null,
      label: '${dia.day} de ${mesNombre(dia)}${ap ? ', vacación aprobada' : tr ? ', vacación en trámite' : ''}${puntos.isNotEmpty ? ', ${puntos.length} en agenda' : ''}',
      child: InkWell(
        onTap: alTocar,
        customBorder: const CircleBorder(),
        child: SizedBox(
          height: 46,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                width: 38,
                height: 38,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: fondo,
                  shape: BoxShape.circle,
                  border: tr && !hoy && !ap ? Border.all(color: _Vacaciones._naranja, width: 2.5) : null,
                ),
                child: Text('${dia.day}', style: AppText.num(16, fuerte ? FontWeight.w900 : FontWeight.w600, color: color)),
              ),
              SizedBox(
                height: 6,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    for (final c in puntos.take(3))
                      Container(width: 4, height: 4, margin: const EdgeInsets.symmetric(horizontal: 1), decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(2))),
                  ],
                ),
              ),
            ],
          ),
        ),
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
      ref.read(usoProvider).accion('tarea.completar');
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
    'reglamento' => Icons.gavel_outlined,
    'procedimiento' => Icons.checklist_outlined,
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
  int _pagina = 0;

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
            _Carrusel(
              anuncios: anuncios,
              alCambiar: (i) {
                setState(() => _pagina = i);
                ref.read(feedProvider.notifier).vistos([anuncios[i].id]);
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

/// El carrusel del tablon (H2 de la web): cada tarjeta mide el ancho menos 40
/// para que asome la siguiente, todas con el alto de la mas alta (sin espacio
/// en blanco debajo) y se acomodan solas a la mas cercana al soltar.
class _Carrusel extends StatefulWidget {
  const _Carrusel({required this.anuncios, required this.alCambiar});
  final List<Anuncio> anuncios;
  final ValueChanged<int> alCambiar;
  @override
  State<_Carrusel> createState() => _CarruselState();
}

class _CarruselState extends State<_Carrusel> {
  static const _separacion = 12.0;
  final _c = ScrollController();
  int _indice = 0;
  double _paso = 0;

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

  bool _alMover(ScrollNotification n) {
    if (_paso <= 0 || !_c.hasClients) return false;
    final i = (_c.offset / _paso).round().clamp(0, widget.anuncios.length - 1);
    if (n is ScrollEndNotification) {
      final destino = (i * _paso).clamp(0.0, _c.position.maxScrollExtent);
      if ((_c.offset - destino).abs() > 1) {
        Future.microtask(() => _c.animateTo(destino, duration: const Duration(milliseconds: 260), curve: AppCurves.ease));
      }
    }
    if (i != _indice) {
      _indice = i;
      widget.alCambiar(i);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        final tarjeta = c.maxWidth - 40;
        _paso = tarjeta + _separacion;
        return NotificationListener<ScrollNotification>(
          onNotification: _alMover,
          child: SingleChildScrollView(
            controller: _c,
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (var i = 0; i < widget.anuncios.length; i++)
                    Padding(
                      padding: EdgeInsets.only(right: i == widget.anuncios.length - 1 ? 0 : _separacion),
                      child: SizedBox(width: tarjeta, child: TablonCard(anuncio: widget.anuncios[i])),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
