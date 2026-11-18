import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/theme.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/preferencias.dart';
import '../../core/uso.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../inicio/linea_tiempo.dart';

/// Una historia: fondo, cabecera, cuerpo y pie.
class Historia {
  const Historia({required this.cabecera, required this.cuerpo, this.pie});
  final Widget cabecera;
  final Widget cuerpo;
  final Widget? pie;
}

/// `StoryViewer` (seccion 7.2): toda la pantalla, nunca fondo negro. Barras de
/// progreso de 5 s, tocar el 40 % izquierdo retrocede y el derecho avanza,
/// mantener presionado pausa. Al terminar la ultima, se cierra.
Future<void> mostrarHistorias(
  BuildContext context, {
  required List<Historia> historias,
  required Gradient fondo,
  required String etiqueta,
  int desde = 0,
  void Function(int indice)? alVer,
}) {
  if (historias.isEmpty) return Future.value();
  return Navigator.of(context, rootNavigator: true).push(
    PageRouteBuilder(
      opaque: false,
      barrierColor: AppColors.scrim,
      transitionDuration: const Duration(milliseconds: 220),
      reverseTransitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (_, _, _) => _StoryViewer(historias: historias, fondo: fondo, etiqueta: etiqueta, desde: desde, alVer: alVer),
      transitionsBuilder: (_, a, _, child) => FadeTransition(opacity: a, child: child),
    ),
  );
}

class _StoryViewer extends StatefulWidget {
  const _StoryViewer({required this.historias, required this.fondo, required this.etiqueta, required this.desde, this.alVer});
  final List<Historia> historias;
  final Gradient fondo;
  final String etiqueta;
  final int desde;
  final void Function(int indice)? alVer;

  @override
  State<_StoryViewer> createState() => _StoryViewerState();
}

class _StoryViewerState extends State<_StoryViewer> with SingleTickerProviderStateMixin {
  late int _i = widget.desde;
  late final AnimationController _barra = AnimationController(vsync: this, duration: const Duration(seconds: 5));
  bool _pausada = false;

  @override
  void initState() {
    super.initState();
    _barra.addStatusListener((s) {
      if (s == AnimationStatus.completed) _ir(_i + 1);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _arrancar());
  }

  void _arrancar() {
    widget.alVer?.call(_i);
    _barra.forward(from: 0);
    if (MediaQuery.disableAnimationsOf(context)) _barra.stop();
  }

  void _ir(int i) {
    if (i >= widget.historias.length) {
      Navigator.of(context).maybePop();
      return;
    }
    setState(() => _i = i.clamp(0, widget.historias.length - 1));
    _arrancar();
  }

  void _pausar(bool p) {
    _pausada = p;
    if (p) {
      _barra.stop();
    } else {
      _barra.forward();
    }
  }

  @override
  void dispose() {
    _barra.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.historias[_i];
    return Semantics(
      label: widget.etiqueta,
      child: Material(
        color: Colors.transparent,
        child: Container(
          decoration: BoxDecoration(gradient: widget.fondo),
          child: SafeArea(
            child: Stack(
              children: [
                Column(
                  children: [
                    // Barras de progreso
                    Padding(
                      padding: const EdgeInsets.fromLTRB(10, 12, 10, 0),
                      child: Row(
                        children: [
                          for (var k = 0; k < widget.historias.length; k++) ...[
                            if (k > 0) const SizedBox(width: 4),
                            Expanded(
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(2),
                                child: SizedBox(
                                  height: 3,
                                  child: AnimatedBuilder(
                                    animation: _barra,
                                    builder: (_, _) => LinearProgressIndicator(
                                      value: k < _i ? 1 : (k == _i ? _barra.value : 0),
                                      backgroundColor: AppColors.blue.withValues(alpha: .18),
                                      color: AppColors.blue,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    // Cabecera
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 12, 8, 0),
                      child: Row(
                        children: [
                          Expanded(child: h.cabecera),
                          BotonIcono(Icons.close_rounded, etiqueta: 'Cerrar', tam: 22, alTocar: () => Navigator.of(context).maybePop()),
                        ],
                      ),
                    ),
                    // Cuerpo
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 28),
                        child: Center(child: SingleChildScrollView(child: h.cuerpo)),
                      ),
                    ),
                    // Pie
                    if (h.pie != null)
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
                        child: Listener(
                          onPointerDown: (_) => _pausar(true),
                          child: h.pie!,
                        ),
                      ),
                  ],
                ),
                // Zonas de navegacion (40 % a cada lado), entre la cabecera y el pie
                Positioned(
                  left: 0,
                  top: 70,
                  bottom: 110,
                  width: MediaQuery.sizeOf(context).width * .4,
                  child: _Zona(etiqueta: 'Anterior', alTocar: () => _ir(_i - 1), alMantener: _pausar),
                ),
                Positioned(
                  right: 0,
                  top: 70,
                  bottom: 110,
                  width: MediaQuery.sizeOf(context).width * .4,
                  child: _Zona(etiqueta: 'Siguiente', alTocar: () => _ir(_i + 1), alMantener: _pausar),
                ),
                if (_pausada) const SizedBox.shrink(),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Zona extends StatelessWidget {
  const _Zona({required this.etiqueta, required this.alTocar, required this.alMantener});
  final String etiqueta;
  final VoidCallback alTocar;
  final ValueChanged<bool> alMantener;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: etiqueta,
    child: GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: alTocar,
      onLongPressStart: (_) => alMantener(true),
      onLongPressEnd: (_) => alMantener(false),
      onLongPressCancel: () => alMantener(false),
    ),
  );
}

// ---------------------------------------------------------------- Mi dia

const fondoMiDia = LinearGradient(
  begin: Alignment.topCenter,
  end: Alignment.bottomCenter,
  colors: [AppColors.blueBg, Color(0xFFF4F7FF), Color(0xFFFFF1E2)],
  stops: [0, .55, 1],
);

const fondoCelebraciones = LinearGradient(
  begin: Alignment.topCenter,
  end: Alignment.bottomCenter,
  colors: [Color(0xFFFFF1E6), Color(0xFFFFF8F1), Color(0xFFEEF3FF)],
  stops: [0, .55, 1],
);

Widget _lbl(String t) => Etiqueta(t, color: AppColors.ink2);

/// Las 3 historias de "Mi dia": Mi llegada, Este mes y Tu semana.
Future<void> mostrarHistoriaMiDia(BuildContext context, WidgetRef ref, MiDia md, List<DiaAsistencia> semana) {
  ref.read(usoProvider).accion('historia.ver', detalle: 'mi-dia');
  final resumen = md.resumen;
  final hoy = md.hoy;
  final d = md.dia;
  final manana = semana.where((x) => x.fecha.compareTo(hoy) > 0).firstOrNull;
  final mesDias = ref.read(asistenciaMesProvider(hoy.substring(0, 7))).value?.dias ?? const <DiaAsistencia>[];
  final peor = mesDias.where((x) => x.retrasoMin > 0).fold<DiaAsistencia?>(null, (m, x) => m == null || x.retrasoMin > m.retrasoMin ? x : m);

  Widget cabecera = Row(
    children: [
      Container(
        width: 36,
        height: 36,
        padding: const EdgeInsets.all(2),
        decoration: const BoxDecoration(shape: BoxShape.circle, gradient: anilloHistoria),
        child: Container(
          decoration: BoxDecoration(color: AppColors.sky, shape: BoxShape.circle, border: Border.all(color: AppColors.surface, width: 2)),
          alignment: Alignment.center,
          child: const Text('HOY', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w900)),
        ),
      ),
      const SizedBox(width: 10),
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Mi día', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
          Text(largaMayus(hoy), style: AppText.secundarioChico.copyWith(fontWeight: FontWeight.w600)),
        ],
      ),
    ],
  );

  final pie = Row(
    children: [
      Expanded(
        child: Boton(
          'Mi asistencia',
          color: Colors.white.withValues(alpha: .9),
          alTocar: () {
            Navigator.of(context, rootNavigator: true).maybePop();
            context.go('/registro/asistencia');
          },
        ),
      ),
      const SizedBox(width: 10),
      Expanded(
        child: Boton(
          'Ver mis marcas',
          primario: true,
          alTocar: () {
            Navigator.of(context, rootNavigator: true).maybePop();
            context.go('/registro/asistencia?dia=$hoy');
          },
        ),
      ),
    ],
  );

  final historias = [
    Historia(
      cabecera: cabecera,
      cuerpo: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _lbl('1 de 3 · Mi llegada'),
          const SizedBox(height: 16),
          Text(md.llegada != null ? 'Hoy llegaste a las' : (md.laborable ? 'Hoy todavía no marcaste' : 'Hoy no tienes turno'),
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: AppColors.ink2)),
          const SizedBox(height: 6),
          Text(md.llegada ?? '—', style: AppText.num(96, FontWeight.w900, height: .9, spacing: -2.9)),
          const SizedBox(height: 16),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (md.llegada != null)
                StatusChip(md.retraso > 0 ? '${md.retraso} min tarde' : 'A tiempo', tono: md.retraso > 0 ? TonoChip.ora : TonoChip.grn, alto: 30, tam: 14),
              if (md.entradaEsperada != null)
                Text('Tu entrada: ${md.entradaEsperada}', style: AppText.num(14, FontWeight.w700, color: AppColors.ink2)),
            ],
          ),
          if (d != null && d.tramos.isNotEmpty) ...[const SizedBox(height: 16), LineaTiempo(dia: d, hoy: hoy)],
        ],
      ),
      pie: pie,
    ),
    Historia(
      cabecera: cabecera,
      cuerpo: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _lbl('2 de 3 · Este mes'),
          const SizedBox(height: 16),
          Text(
            resumen == null
                ? 'Todavía no hay datos de este mes'
                : resumen.retrasoMinutos > 0
                    ? 'Llevas ${resumen.retrasoMinutos} minutos de retraso en ${mesNombre(deIso(hoy))}'
                    : 'Sin retrasos en ${mesNombre(deIso(hoy))}',
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, height: 1.2),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: Tile(
                  titulo: 'Retraso',
                  valor: '${resumen?.retrasoMinutos ?? 0} min',
                  colorValor: AppColors.oraInk,
                  pie: resumen == null || resumen.retrasoCantidad == 0 ? 'ninguno' : 'en ${resumen.retrasoCantidad} ${resumen.retrasoCantidad == 1 ? 'día' : 'días'}',
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Tile(
                  titulo: 'Permisos',
                  valor: '${dias(resumen?.permisosDias ?? 0)} días',
                  pie: (resumen?.permisosHoras ?? 0) > 0
                      ? 'y ${horasTexto(resumen!.permisosHoras)} por horas'
                      : (resumen?.permisosDias ?? 0) == 0
                          ? 'ninguno'
                          : 'aprobados',
                ),
              ),
            ],
          ),
          if (peor != null) ...[
            const SizedBox(height: 16),
            Text('El día con más retraso fue el ${larga(peor.fecha)} (${peor.retrasoMin} min).',
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.ink2)),
          ],
        ],
      ),
      pie: pie,
    ),
    Historia(
      cabecera: cabecera,
      cuerpo: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _lbl('3 de 3 · Tu semana'),
          const SizedBox(height: 16),
          Text(
            manana == null
                ? 'Así viene tu semana'
                : manana.libre
                    ? 'Mañana no tienes turno'
                    : 'Mañana el turno es de ${manana.entradaEsperada ?? ''} a ${manana.salidaEsperada ?? ''}',
            style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, height: 1.2),
          ),
          const SizedBox(height: 16),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final x in semana) TarjetaDiaSemana(dia: x, hoy: hoy)]),
        ],
      ),
      pie: pie,
    ),
  ];
  return mostrarHistorias(context, historias: historias, fondo: fondoMiDia, etiqueta: 'Mi día').then((_) {
    ref.read(historiasVistasProvider.notifier).marcar('dia', md.firma);
  });
}

/// El icono de cada celebracion: regalo, estrella, saludo o bandera.
IconData iconoCelebracion(String tipo) => switch (tipo) {
      'aniversario' => Icons.star_rounded,
      'bienvenida' => Icons.waving_hand_rounded,
      'feriado' => Icons.flag_rounded,
      _ => Icons.card_giftcard_rounded,
    };

/// El color de la tarjeta: el de la persona; los feriados, verde.
Color colorCelebracion(ItemAgenda c) => c.tipo == 'feriado' ? AppColors.grn : AppColors.fuerteDe(c.nombre ?? c.titulo);

TonoChip _tonoCelebracion(String tipo) => switch (tipo) {
      'aniversario' => TonoChip.blu,
      'bienvenida' || 'feriado' => TonoChip.grn,
      _ => TonoChip.ora,
    };

/// Una historia por celebracion: circulo grande de 120 en su color (bandera si es feriado), chip, nombre,
/// fecha larga y area.
Future<void> mostrarHistoriaCelebraciones(BuildContext context, WidgetRef ref, List<ItemAgenda> celebraciones, {int desde = 0}) {
  ref.read(usoProvider).accion('historia.ver', detalle: 'celebraciones');
  final api = ref.read(apiProvider);
  final hoy = ref.read(hoyProvider).value ?? iso(DateTime.now());
  final historias = [
    for (var i = 0; i < celebraciones.length; i++)
      () {
        final c = celebraciones[i];
        final nombre = c.nombre ?? c.titulo;
        final color = colorCelebracion(c);
        final area = texto(c.meta['area']);
        final feriado = c.tipo == 'feriado';
        final en = c.dia.difference(deIso(hoy)).inDays;
        return Historia(
          cabecera: Row(
            children: [
              if (feriado)
                Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                  child: const Icon(Icons.flag_rounded, color: Colors.white, size: 18),
                )
              else
                InitialsAvatar(nombre, tam: 36, fotoUrl: c.fotoUrl, api: api, fondo: color, tinta: Colors.white),
              const SizedBox(width: 10),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Celebraciones', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                  Text('${i + 1} de ${celebraciones.length}', style: AppText.secundarioChico.copyWith(fontWeight: FontWeight.w600)),
                ],
              ),
            ],
          ),
          cuerpo: Column(
            children: [
              Container(
                width: 120,
                height: 120,
                decoration: BoxDecoration(
                  color: color,
                  shape: BoxShape.circle,
                  boxShadow: [BoxShadow(color: Colors.white.withValues(alpha: .8), spreadRadius: 8)],
                ),
                clipBehavior: Clip.antiAlias,
                alignment: Alignment.center,
                child: feriado
                    ? const Icon(Icons.flag_rounded, color: Colors.white, size: 52)
                    : c.fotoUrl != null
                    ? FotoRed(api: api, ruta: c.fotoUrl!, alFallar: Text(iniciales(nombre), style: const TextStyle(color: Colors.white, fontSize: 42, fontWeight: FontWeight.w800)))
                    : Text(iniciales(nombre), style: const TextStyle(color: Colors.white, fontSize: 42, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(height: 14),
              StatusChip(c.queCelebra, tono: _tonoCelebracion(c.tipo), alto: 30, tam: 13.5, icono: Icon(iconoCelebracion(c.tipo))),
              const SizedBox(height: 14),
              Text(nombre, textAlign: TextAlign.center, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, height: 1.15)),
              const SizedBox(height: 14),
              Text(largaMayus(iso(c.dia)), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.ink2)),
              if (area != null) ...[const SizedBox(height: 8), Text(area, style: AppText.secundario.copyWith(fontSize: 13.5))],
              const SizedBox(height: 8),
              Text(
                c.tipo == 'bienvenida' && en < 0 ? 'Entró hace ${-en} ${en == -1 ? 'día' : 'días'}' : enDias(en),
                style: AppText.secundario.copyWith(fontSize: 13.5),
              ),
            ],
          ),
          pie: Row(
            children: [
              Expanded(
                child: Boton(
                  'Ver en la agenda',
                  primario: true,
                  alTocar: () {
                    Navigator.of(context, rootNavigator: true).maybePop();
                    context.go(c.tipo == 'cumple' ? '/agenda?dia=${iso(c.dia)}&cal=cumple' : '/agenda?dia=${iso(c.dia)}');
                  },
                ),
              ),
            ],
          ),
        );
      }(),
  ];
  return mostrarHistorias(
    context,
    historias: historias,
    fondo: fondoCelebraciones,
    etiqueta: 'Celebraciones',
    desde: desde,
    alVer: (i) => ref.read(historiasVistasProvider.notifier).marcar('cel:${celebraciones[i].id}', 'vista'),
  );
}

/// Historias de un area del muro: tarjeta de color 4:5 con el titulo del anuncio.
Future<void> mostrarHistoriaArea(BuildContext context, WidgetRef ref, String area, List<Anuncio> anuncios, {VoidCallback? alVerMuro}) {
  ref.read(usoProvider).accion('historia.ver', detalle: 'area');
  final (bg, ink) = AppColors.pastelDe(area);
  final historias = [
    for (var i = 0; i < anuncios.length; i++)
      Historia(
        cabecera: Row(
          children: [
            InitialsAvatar(area, tam: 36),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(area, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900)),
                Text('Anuncio ${i + 1} de ${anuncios.length}', style: AppText.secundarioChico.copyWith(fontWeight: FontWeight.w600)),
              ],
            ),
          ],
        ),
        cuerpo: AspectRatio(
          aspectRatio: 4 / 5,
          child: Container(
            padding: const EdgeInsets.fromLTRB(24, 28, 24, 28),
            decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(24)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  height: 24,
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .85), borderRadius: BorderRadius.circular(999)),
                  child: Text(area, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: ink)),
                ),
                Text(anuncios[i].titulo, style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900, height: 1.15, color: ink), maxLines: 5, overflow: TextOverflow.ellipsis),
                Text(
                  anuncios[i].cuerpo,
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: ink.withValues(alpha: .85)),
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ),
        pie: Row(
          children: [
            Expanded(
              child: Boton(
                'Ver en el muro',
                primario: true,
                alTocar: () {
                  Navigator.of(context, rootNavigator: true).maybePop();
                  alVerMuro?.call();
                },
              ),
            ),
          ],
        ),
      ),
  ];
  return mostrarHistorias(
    context,
    historias: historias,
    fondo: const LinearGradient(colors: [AppColors.surface, AppColors.surface]),
    etiqueta: 'Anuncios de $area',
    alVer: (i) => ref.read(historiasVistasProvider.notifier).marcar('area:$area', anuncios.map((a) => a.id).join(',')),
  );
}

/// `.ring`: el aro con degradado conico (yel → ora → #5C8FE6 → blue) de las historias sin ver.
const anilloHistoria = SweepGradient(
  startAngle: 3.49,
  endAngle: 3.49 + 6.283,
  colors: [AppColors.yel, AppColors.ora, Color(0xFF5C8FE6), AppColors.blue, AppColors.yel],
);

/// Un circulo de historia (`.st`): aro de 68 con degradado si hay algo sin ver, gris si ya se vio.
class CirculoHistoria extends StatelessWidget {
  const CirculoHistoria({super.key, required this.etiqueta, required this.child, required this.visto, this.alTocar, this.tam = 68, this.punteado = false});
  final String etiqueta;
  final Widget child;
  final bool visto;
  final VoidCallback? alTocar;
  final double tam;
  final bool punteado;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: etiqueta,
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: 76,
        child: Column(
          children: [
            Container(
              width: tam,
              height: tam,
              padding: EdgeInsets.all(visto ? 1.5 : 3),
              decoration: punteado
                  ? BoxDecoration(shape: BoxShape.circle, border: Border.all(color: const Color(0xFFC9CFDB), width: 2))
                  : BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: visto ? null : anilloHistoria,
                      color: visto ? const Color(0xFFD6D9E0) : null,
                    ),
              child: Container(
                decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: AppColors.surface, width: punteado ? 0 : 3)),
                clipBehavior: Clip.antiAlias,
                child: child,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              etiqueta,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800),
            ),
          ],
        ),
      ),
    ),
  );
}

/// `.tile`: recuadro blanco con titulo chico, numero grande (o `child`, p. ej. un numero que sube) y pie.
class Tile extends StatelessWidget {
  const Tile({super.key, required this.titulo, this.valor = '', this.pie, this.colorValor, this.alTocar, this.child});
  final String titulo;
  final String valor;
  final String? pie;
  final Color? colorValor;
  final VoidCallback? alTocar;
  final Widget? child;
  @override
  Widget build(BuildContext context) => Material(
    color: Colors.white.withValues(alpha: .9),
    borderRadius: BorderRadius.circular(16),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(16),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(titulo, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute)),
            child ?? Text(valor, style: AppText.num(24, FontWeight.w900, color: colorValor ?? AppColors.ink, height: 1.15)),
            if (pie != null) Text(pie!, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute)),
          ],
        ),
      ),
    ),
  );
}

/// `.wd`: un dia de "Mi semana" (88 de ancho; hoy 104 con fondo amarillo; domingo
/// rayado; vacacion o permiso aprobado en verde).
class TarjetaDiaSemana extends StatelessWidget {
  const TarjetaDiaSemana({super.key, required this.dia, required this.hoy});
  final DiaAsistencia dia;
  final String hoy;

  @override
  Widget build(BuildContext context) {
    final esHoy = dia.fecha == hoy;
    final d = deIso(dia.fecha);
    final permiso = dia.permiso && !esHoy;
    final libre = dia.libre && !permiso;
    final titulo = esHoy ? 'HOY · ${dowCorto(d)} ${d.day}' : '${dowCorto(d)} ${d.day}';
    final texto = permiso
        ? (dia.permisoTipo == 'vacacion' || dia.permisoTipo == 'a_cuenta_vacacion' ? 'Vacación' : 'Permiso')
        : libre
        ? (dia.asuetoCompleto ? 'Asueto' : 'Libre')
        : horasTexto(dia.horasEsperadas);
    return Container(
      width: esHoy ? 104 : 88,
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
      decoration: BoxDecoration(
        color: esHoy ? AppColors.yelBg : (permiso ? AppColors.grnBg : (libre ? null : AppColors.surface)),
        gradient: libre && !esHoy ? const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, tileMode: TileMode.repeated, colors: [Color(0xFFFFF4D1), Color(0xFFFFF4D1), Colors.white, Colors.white], stops: [0, .5, .5, 1]) : null,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: esHoy ? const Color(0xFFF2CF5B) : (permiso ? const Color(0xFFBFE3BF) : (libre ? const Color(0xFFF3DE96) : AppColors.line))),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(titulo, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: esHoy ? AppColors.yelInk : (permiso ? AppColors.grnInk : AppColors.mute))),
          const SizedBox(height: 1),
          Text(
            texto,
            maxLines: 1,
            style: AppText.num(permiso ? 13.5 : 14.5, FontWeight.w800, color: permiso ? AppColors.grnInk : (libre ? AppColors.faint : AppColors.ink)),
          ),
        ],
      ),
    );
  }
}
