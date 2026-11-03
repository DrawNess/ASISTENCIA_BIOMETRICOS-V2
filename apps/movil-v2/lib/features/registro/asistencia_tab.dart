import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import 'registro_page.dart';

/// Registro: Asistencia (seccion 7.6). Mes con flechas, 4 recuadros de color,
/// calendario de colores y "Mis marcas" con las 4 marcas al tocar una fila.
class AsistenciaTab extends ConsumerStatefulWidget {
  const AsistenciaTab({super.key, this.abrirDia});
  final String? abrirDia;
  @override
  ConsumerState<AsistenciaTab> createState() => _AsistenciaTabState();
}

class _AsistenciaTabState extends ConsumerState<AsistenciaTab> {
  DateTime? _mes;
  String? _abierto;
  final _claves = <String, GlobalKey>{};

  @override
  void initState() {
    super.initState();
    if (widget.abrirDia != null) {
      _mes = deIso(widget.abrirDia!);
      _abierto = widget.abrirDia;
      WidgetsBinding.instance.addPostFrameCallback((_) => _irA(widget.abrirDia!));
    }
  }

  void _irA(String fecha) {
    final k = _claves[fecha];
    if (k?.currentContext != null) {
      Scrollable.ensureVisible(k!.currentContext!, alignment: .3, duration: const Duration(milliseconds: 350), curve: AppCurves.ease);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final hoyD = deIso(hoy);
    final mes = _mes ?? DateTime(hoyD.year, hoyD.month);
    final clave = isoMes(mes);
    final datos = ref.watch(asistenciaMesProvider(clave));
    final esActual = mes.year == hoyD.year && mes.month == hoyD.month;
    // Los meses anteriores los ve RR.HH. (ADR-076): sin el permiso, la flecha hacia atras se apaga.
    final veHistorial = ref.watch(usuarioProvider)?.tiene('asistencia.historial') ?? false;
    final hayMasAtras = veHistorial || mes.isAfter(DateTime(hoyD.year, hoyD.month));
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: () async {
        ref.invalidate(asistenciaMesProvider(clave));
        await ref.read(asistenciaMesProvider(clave).future).catchError((_) => MiAsistencia(vinculado: false, dias: const [], resumen: null, sucursal: null));
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 40),
        children: [
          CabeceraMes(
            mes: mes,
            hayMasAdelante: !esActual,
            hayMasAtras: hayMasAtras,
            alMover: (d) => setState(() {
              _mes = DateTime(mes.year, mes.month + d);
              _abierto = null;
            }),
          ),
          datos.when(
            loading: () => const Column(children: [Esqueleto(alto: 130), SizedBox(height: 28), Esqueleto(alto: 300)]),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(asistenciaMesProvider(clave))),
            data: (m) => !m.vinculado
                ? const Vacio('Tu cuenta no está vinculada a un empleado: no hay asistencia que mostrar.')
                : _cuerpo(m, mes, hoy),
          ),
        ],
      ),
    );
  }

  Widget _cuerpo(MiAsistencia m, DateTime mes, String hoy) {
    final r = m.resumen;
    final puedePedirHoras = ref.watch(usuarioProvider)?.tiene('horas_extra.pedir') ?? false;
    final conMarca = m.dias.where((d) => d.nMarcas > 0).toList()..sort((a, b) => b.fecha.compareTo(a.fecha));
    final habilesHastaHoy = m.dias.where((d) => d.laborable && d.feriado == null && d.fecha.compareTo(hoy) <= 0).length;
    final esperadasHastaHoy = m.dias.where((d) => d.fecha.compareTo(hoy) <= 0).fold<double>(0, (s, d) => s + d.horasEsperadas);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 4 recuadros
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(
                    child: _Stat(
                      bg: AppColors.blueBg,
                      ink: AppColors.blue,
                      titulo: 'Días trabajados',
                      valor: '${r?.diasConMarca ?? 0}',
                      valorColor: AppColors.ink,
                      pie: 'de $habilesHastaHoy hábiles',
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _Stat(
                      bg: AppColors.oraBg,
                      ink: AppColors.oraInk,
                      titulo: 'Retraso',
                      valor: '${r?.retrasoMinutos ?? 0} min',
                      pie: r == null || r.retrasoCantidad == 0 ? 'ninguno' : 'en ${r.retrasoCantidad} ${r.retrasoCantidad == 1 ? 'día' : 'días'}',
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: _Stat(
                      bg: AppColors.grnBg,
                      ink: AppColors.grnInk,
                      titulo: 'Horas',
                      valor: horasTexto(r?.horasTrabajadas ?? 0),
                      valorColor: AppColors.ink,
                      pie: 'de ${horasTexto(esperadasHastaHoy)}',
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _Stat(
                      bg: AppColors.purBg,
                      ink: AppColors.purInk,
                      titulo: 'Permisos',
                      valor: '${dias(r?.permisosDias ?? 0)} días',
                      valorColor: AppColors.ink,
                      pie: (r?.permisosHoras ?? 0) > 0
                          ? 'y ${horasTexto(r!.permisosHoras)} por horas'
                          : (r?.permisosDias ?? 0) == 0
                              ? 'ninguno'
                              : 'aprobados',
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 28),
        // Calendario de colores
        const SectionHeader('Calendario'),
        _Calendario(mes: mes, dias: m.dias, hoy: hoy, abierto: _abierto, alTocar: (f) {
          setState(() => _abierto = f);
          WidgetsBinding.instance.addPostFrameCallback((_) => _irA(f));
        }),
        const Padding(
          padding: EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: Wrap(
            spacing: 12,
            runSpacing: 6,
            children: [
              _Leyenda(Color(0xFF9ED79E), 'A tiempo'),
              _Leyenda(Color(0xFFF6B27A), 'Tarde'),
              _Leyenda(Color(0xFFF3DE96), 'Libre'),
              _Leyenda(Color(0xFFF5C6C6), 'Falta'),
              _Leyenda(AppColors.surface, 'Hoy', borde: AppColors.blue),
            ],
          ),
        ),
        const SizedBox(height: 28),
        // Mis marcas
        const SectionHeader('Mis marcas', padding: EdgeInsets.fromLTRB(16, 0, 16, 0)),
        if (conMarca.isEmpty)
          const Vacio('Todavía no hay marcas este mes.')
        else
          for (final d in conMarca)
            _FilaDia(
              key: _claves.putIfAbsent(d.fecha, GlobalKey.new),
              dia: d,
              hoy: hoy,
              abierto: _abierto == d.fecha,
              puedePedirHoras: puedePedirHoras,
              alTocar: () => setState(() => _abierto = _abierto == d.fecha ? null : d.fecha),
            ),
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.bg, required this.ink, required this.titulo, required this.valor, required this.pie, this.valorColor});
  final Color bg;
  final Color ink;
  final String titulo;
  final String valor;
  final String pie;
  final Color? valorColor;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(16)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(titulo, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: ink.withValues(alpha: .85))),
        Text(valor, style: AppText.num(24, FontWeight.w900, color: valorColor ?? ink, height: 1.15)),
        Text(pie, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: ink.withValues(alpha: .8))),
      ],
    ),
  );
}

class _Leyenda extends StatelessWidget {
  const _Leyenda(this.color, this.texto, {this.borde});
  final Color color;
  final String texto;
  final Color? borde;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 10,
        height: 10,
        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3), border: borde != null ? Border.all(color: borde!, width: 2) : null),
      ),
      const SizedBox(width: 5),
      Text(texto, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.ink2)),
    ],
  );
}

/// `.heat`: cada dia es un cuadrito de radio 9. Verde a tiempo, naranja con
/// retraso, rayado libre, gris claro futuro, aro azul hoy.
class _Calendario extends StatelessWidget {
  const _Calendario({required this.mes, required this.dias, required this.hoy, required this.abierto, required this.alTocar});
  final DateTime mes;
  final List<DiaAsistencia> dias;
  final String hoy;
  final String? abierto;
  final ValueChanged<String> alTocar;

  @override
  Widget build(BuildContext context) {
    final porFecha = {for (final d in dias) d.fecha: d};
    final primero = DateTime(mes.year, mes.month, 1);
    final n = DateTime(mes.year, mes.month + 1, 0).day;
    final offset = primero.weekday - 1;
    final celdas = <Widget>[
      for (final l in 'LMMJVSD'.split(''))
        Center(child: Text(l, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.mute))),
      for (var i = 0; i < offset; i++) const SizedBox.shrink(),
      for (var d = 1; d <= n; d++)
        () {
          final f = iso(DateTime(mes.year, mes.month, d));
          final x = porFecha[f];
          final futuro = f.compareTo(hoy) > 0;
          final esHoy = f == hoy;
          Color? bg;
          Color ink = AppColors.ink;
          Gradient? g;
          if (futuro || x == null) {
            bg = AppColors.soft;
            ink = const Color(0xFFC3C5CC);
          } else if (x.libre || (x.nMarcas == 0 && x.permiso)) {
            g = const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, tileMode: TileMode.repeated, colors: [Color(0xFFFFF4D1), Color(0xFFFFF4D1), Colors.white, Colors.white], stops: [0, .5, .5, 1]);
            ink = AppColors.faint;
          } else if (x.nMarcas == 0) {
            bg = esHoy ? AppColors.soft : const Color(0xFFFDECEC);
            ink = esHoy ? AppColors.faint : const Color(0xFF8E1B1B);
          } else if (x.retrasoMin > 0) {
            bg = AppColors.oraBg;
            ink = AppColors.oraInk;
          } else {
            bg = AppColors.grnBg;
            ink = AppColors.grnInk;
          }
          final tocable = !futuro && x != null && x.nMarcas > 0;
          return Semantics(
            button: tocable,
            label: '$d de ${mesNombre(mes)}',
            child: InkWell(
              onTap: tocable ? () => alTocar(f) : null,
              borderRadius: BorderRadius.circular(9),
              child: AspectRatio(
                aspectRatio: 1,
                child: Container(
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: bg,
                    gradient: g,
                    borderRadius: BorderRadius.circular(9),
                    border: esHoy ? Border.all(color: AppColors.blue, width: 2) : (abierto == f ? Border.all(color: AppColors.ink, width: 1.5) : null),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text('$d', style: AppText.num(11, FontWeight.w800, color: ink)),
                      if (x != null && !futuro && x.llegada != null)
                        Text(x.llegada!, style: AppText.num(9, FontWeight.w800, color: ink), maxLines: 1, overflow: TextOverflow.clip),
                    ],
                  ),
                ),
              ),
            ),
          );
        }(),
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: GridView.count(
        crossAxisCount: 7,
        mainAxisSpacing: 4,
        crossAxisSpacing: 4,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        children: celdas,
      ),
    );
  }
}

/// `.drow`: el dia (DOW + numero), "entrada → salida", el turno y el chip; al tocar, las 4 marcas.
class _FilaDia extends StatelessWidget {
  const _FilaDia({super.key, required this.dia, required this.hoy, required this.abierto, required this.alTocar, this.puedePedirHoras = false});
  final DiaAsistencia dia;
  final String hoy;
  final bool abierto;
  final VoidCallback alTocar;
  final bool puedePedirHoras;

  /// Marco al menos media hora mas que el horario (o trabaje un dia libre): se puede pedir el pago (ADR-070).
  bool get conHorasDeMas => dia.nMarcas > 1 && dia.fecha != hoy && dia.horasTrabajadas - dia.horasEsperadas >= .5;

  @override
  Widget build(BuildContext context) {
    final d = deIso(dia.fecha);
    final esHoy = dia.fecha == hoy;
    final entrada = dia.llegada ?? '—';
    final salida = dia.salida ?? (dia.marcas.length > 1 && dia.rol('salida_jornada') == null ? dia.marcas.last : '—');
    final turno = dia.turnoTexto != null ? 'Turno ${dia.tramos.first.$1 == dia.tramos.first.$1 ? horaDeMinutos(dia.tramos.first.$1) : ''} – ${horaDeMinutos(dia.tramos.last.$2)}' : (dia.turno ?? 'Sin turno');
    final marcas = dia.asignaciones.isNotEmpty
        ? [for (final a in dia.asignaciones) (a.nombre, a.marca ?? '—')]
        : [for (var i = 0; i < dia.marcas.length; i++) ('Marca ${i + 1}', dia.marcas[i])];
    return Container(
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: AppColors.line))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: abierto,
            child: InkWell(
              onTap: alTocar,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                child: Row(
                  children: [
                    SizedBox(
                      width: 52,
                      child: Column(
                        children: [
                          Text(dowCorto(d), style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
                          Text('${d.day}', style: AppText.num(20, FontWeight.w900, height: 1.1)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('$entrada → $salida', style: AppText.num(14, FontWeight.w900)),
                          Text('$turno${esHoy ? ' · en curso' : ''}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.mute)),
                          // Medio día o unas horas de permiso (ADR-096): el resto del día se trabaja.
                          if (dia.permisoParcialTexto != null)
                            Text(dia.permisoParcialTexto!, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.purInk)),
                        ],
                      ),
                    ),
                    const SizedBox(width: 12),
                    dia.retrasoMin > 0 ? StatusChip('+${dia.retrasoMin} min', tono: TonoChip.ora) : const StatusChip('A tiempo', tono: TonoChip.grn),
                  ],
                ),
              ),
            ),
          ),
          if (abierto) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(80, 0, 16, 14),
              // Hasta 4 marcas en una fila; con la salida y la vuelta de un permiso (6), de a 3.
              child: LayoutBuilder(
                builder: (context, c) {
                  final porFila = marcas.length > 4 ? 3 : marcas.length.clamp(1, 4);
                  final ancho = (c.maxWidth - 6 * (porFila - 1)) / porFila;
                  return Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final m in marcas)
                        Container(
                          width: ancho,
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                          decoration: BoxDecoration(color: AppColors.soft, borderRadius: BorderRadius.circular(10)),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(m.$1, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: AppColors.mute)),
                              Text(m.$2, style: AppText.num(13.5, FontWeight.w900)),
                            ],
                          ),
                        ),
                    ],
                  );
                },
              ),
            ),
            if (puedePedirHoras && conHorasDeMas)
              Padding(
                padding: const EdgeInsets.fromLTRB(80, 0, 16, 14),
                child: Row(
                  children: [
                    const Icon(Icons.more_time_rounded, size: 16, color: AppColors.blue),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'Marcaste ${horasTexto(dia.horasTrabajadas - dia.horasEsperadas)} de más.',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.ink2),
                      ),
                    ),
                    Enlace('Pedir el pago', tam: 13, alTocar: () => context.push('/registro/permisos/nueva?tipo=horas_extra&fecha=${dia.fecha}')),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}
