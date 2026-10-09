import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/tema.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/mi_dia.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Cumpleaños de los próximos 30 días (los de mi área y mi gente; todos con agenda.todos).
final cumpleanosProvider = FutureProvider<List<ItemAgenda>>((ref) async {
  final hoy = await ref.watch(hoyProvider.future);
  final hasta = iso(deIso(hoy).add(const Duration(days: 30)));
  final r = await ref
      .watch(apiProvider)
      .get<List<dynamic>>('/agenda/cumpleanos', query: {'desde': hoy, 'hasta': hasta});
  return lista(r).map(ItemAgenda.desde).toList()..sort((a, b) => (a.fecha ?? '').compareTo(b.fecha ?? ''));
});

/// Los documentos de la empresa (reglamento, manuales, políticas).
final documentosProvider = FutureProvider<List<Documento>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/documentos');
  return lista(r).map(Documento.desde).toList();
});

/// Quiénes de mi gente faltan hoy con permiso (solo jefes y RRHH; el resto recibe []).
final ausentesHoyProvider = FutureProvider<List<ItemAgenda>>((ref) async {
  final u = ref.watch(usuarioProvider);
  if (u == null || !(u.tiene('agenda.equipo') || u.tiene('agenda.todos'))) return const [];
  final hoy = await ref.watch(hoyProvider.future);
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/agenda/ausencias', query: {'desde': hoy, 'hasta': hoy});
  return lista(r).map(ItemAgenda.desde).toList();
});

/// Un círculo de la fila de historias.
class Historia {
  const Historia({
    required this.tipo,
    required this.etiqueta,
    required this.fondo,
    required this.interior,
    required this.firma,
    this.ruta,
  });
  final String tipo;
  final String etiqueta;
  final Color fondo;
  final Widget interior;
  final String firma;

  /// Si no es una historia sino una pantalla (Reglamento).
  final String? ruta;
}

/// Las historias que tocan a esta persona, con lo que muestra cada círculo.
List<Historia> historiasDe(WidgetRef ref) {
  final u = ref.watch(usuarioProvider);
  if (u == null) return const [];
  final miDia = ref.watch(miDiaProvider).value;
  final cumples = ref.watch(cumpleanosProvider).value ?? const [];
  final agenda = ref.watch(resumenAgendaProvider).value;
  final eventos = lista(agenda?['proximosEventos']);
  final vac = ref.watch(vacacionesProvider).value;
  final avisos = ref.watch(resumenAvisosProvider).value;
  final ausentes = ref.watch(ausentesHoyProvider).value ?? const [];
  final docs = ref.watch(documentosProvider).value ?? const [];
  final xs = <Historia>[];

  if (u.empleadoId != null) {
    final llegada = miDia?.llegada;
    xs.add(
      Historia(
        tipo: 'mi-dia',
        etiqueta: 'Mi día',
        fondo: Gx.activo,
        firma: miDia?.firma ?? '',
        interior: llegada == null
            ? const Text(
                'HOY',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: Gx.primario),
              )
            : Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(llegada, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, height: 1)),
                  if ((miDia?.retraso ?? 0) > 0)
                    Text(
                      '+${miDia!.retraso} min',
                      style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: Gx.aviso),
                    ),
                ],
              ),
      ),
    );
  }
  if (cumples.isNotEmpty) {
    xs.add(
      Historia(
        tipo: 'cumpleanos',
        etiqueta: 'Cumpleaños',
        fondo: const Color(0xFFFFE8D4),
        firma: cumples.map((c) => c.id).join(','),
        interior: const Icon(Icons.cake_outlined, color: Gx.naranja, size: 28),
      ),
    );
  }
  if (eventos.isNotEmpty) {
    final d = DateTime.parse(texto(eventos.first['inicia'])!).toLocal();
    xs.add(
      Historia(
        tipo: 'eventos',
        etiqueta: 'Eventos',
        fondo: Gx.azulSuave,
        firma: eventos.map((e) => e['id']).join(','),
        interior: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              mesCorto(d),
              style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w900, color: Gx.primario, letterSpacing: 0.5),
            ),
            Text('${d.day}', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, height: 1)),
          ],
        ),
      ),
    );
  }
  if (vac != null && vac.vinculado) {
    xs.add(
      Historia(
        tipo: 'vacaciones',
        etiqueta: 'Vacaciones',
        fondo: Gx.exitoFondo,
        firma: dias(vac.saldo),
        interior: const Icon(Icons.wb_sunny_outlined, color: Gx.verde, size: 28),
      ),
    );
  }
  if (u.apruebaAlgo || u.revisaMarcasFuera) {
    xs.add(
      Historia(
        tipo: 'equipo',
        etiqueta: 'Mi equipo',
        fondo: Gx.lilaFondo,
        firma: '${avisos?.bandeja}|${avisos?.marcasPorRevisar}|${ausentes.length}',
        interior: const Icon(Icons.groups_2_outlined, color: Gx.lila, size: 28),
      ),
    );
  }
  if (docs.isNotEmpty) {
    xs.add(
      Historia(
        tipo: 'reglamento',
        etiqueta: 'Reglamento',
        fondo: Gx.amarilloFondo,
        firma: docs.map((d) => d.id).join(','),
        ruta: '/reglamento',
        interior: const Icon(Icons.article_outlined, color: Gx.cafe, size: 28),
      ),
    );
  }
  return xs;
}

/// La fila de círculos del Inicio.
class FilaHistorias extends ConsumerWidget {
  const FilaHistorias({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final xs = historiasDe(ref);
    final vistas = ref.watch(historiasVistasProvider);
    if (xs.isEmpty) return const SizedBox.shrink();
    return SizedBox(
      height: 100,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        itemCount: xs.length,
        separatorBuilder: (_, _) => const SizedBox(width: 6),
        itemBuilder: (_, i) {
          final h = xs[i];
          return GestureDetector(
            onTap: () {
              if (h.ruta != null) {
                ref.read(historiasVistasProvider.notifier).marcar(h.tipo, h.firma);
                context.push(h.ruta!);
              } else {
                context.push('/historia/${h.tipo}');
              }
            },
            child: SizedBox(
              width: 72,
              child: Column(
                children: [
                  Anillo(visto: vistas[h.tipo] == h.firma, fondo: h.fondo, child: h.interior),
                  const SizedBox(height: 6),
                  Text(
                    h.etiqueta,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Una página de una historia: el contenido y, abajo, sus botones.
class PaginaHistoria {
  const PaginaHistoria({required this.etiqueta, required this.contenido});
  final String etiqueta;
  final Widget contenido;
}

/// La historia a pantalla completa: se pasa tocando a la derecha (siguiente)
/// o a la izquierda (anterior); mantener apretado la pausa.
class HistoriaPage extends ConsumerStatefulWidget {
  const HistoriaPage({super.key, required this.tipo});
  final String tipo;
  @override
  ConsumerState<HistoriaPage> createState() => _HistoriaPageState();
}

class _HistoriaPageState extends ConsumerState<HistoriaPage> with SingleTickerProviderStateMixin {
  late final AnimationController _avance = AnimationController(vsync: this, duration: const Duration(seconds: 7))
    ..addStatusListener((s) {
      if (s == AnimationStatus.completed) _siguiente();
    });
  int _pagina = 0;
  int _total = 1;

  @override
  void initState() {
    super.initState();
    _avance.forward();
  }

  @override
  void dispose() {
    _avance.dispose();
    super.dispose();
  }

  void _siguiente() {
    if (_pagina < _total - 1) {
      setState(() => _pagina++);
      _avance.forward(from: 0);
    } else {
      _cerrar();
    }
  }

  void _anterior() {
    if (_pagina > 0) setState(() => _pagina--);
    _avance.forward(from: 0);
  }

  void _cerrar() {
    final h = historiasDe(ref).where((x) => x.tipo == widget.tipo).firstOrNull;
    if (h != null) ref.read(historiasVistasProvider.notifier).marcar(h.tipo, h.firma);
    if (mounted && context.canPop()) context.pop();
  }

  /// Ir a otra pantalla desde la historia (los botones de abajo).
  void _ir(String ruta) {
    _avance.stop();
    final h = historiasDe(ref).where((x) => x.tipo == widget.tipo).firstOrNull;
    if (h != null) ref.read(historiasVistasProvider.notifier).marcar(h.tipo, h.firma);
    final router = GoRouter.of(context);
    router.pop();
    router.push(ruta);
  }

  @override
  Widget build(BuildContext context) {
    final (titulo, paginas, botones) = _contenido();
    _total = paginas.isEmpty ? 1 : paginas.length;
    if (_pagina >= _total) _pagina = _total - 1;
    final h = historiasDe(ref).where((x) => x.tipo == widget.tipo).firstOrNull;
    final hoy = ref.watch(hoyProvider).value;
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFFE3EDFF), Color(0xFFF4F7FF), Color(0xFFFFF1E2)],
            stops: [0, 0.55, 1],
          ),
        ),
        child: SafeArea(
          child: Column(
            children: [
              // Las barritas de avance
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
                child: Row(
                  children: [
                    for (var i = 0; i < _total; i++)
                      Expanded(
                        child: Container(
                          height: 3,
                          margin: const EdgeInsets.symmetric(horizontal: 2),
                          decoration: BoxDecoration(
                            color: Gx.primario.withValues(alpha: 0.2),
                            borderRadius: BorderRadius.circular(2),
                          ),
                          alignment: Alignment.centerLeft,
                          child: AnimatedBuilder(
                            animation: _avance,
                            builder: (_, _) => FractionallySizedBox(
                              widthFactor: i < _pagina ? 1 : (i == _pagina ? _avance.value : 0),
                              child: Container(
                                decoration: BoxDecoration(color: Gx.primario, borderRadius: BorderRadius.circular(2)),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 4, 0),
                child: Row(
                  children: [
                    Anillo(
                      tam: 38,
                      grosor: 2,
                      fondo: h?.fondo ?? Gx.activo,
                      child: FittedBox(
                        child: Padding(padding: const EdgeInsets.all(4), child: h?.interior ?? const SizedBox()),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                          if (hoy != null)
                            Text(_capital(larga(hoy)), style: const TextStyle(fontSize: 12, color: Gx.apagado)),
                        ],
                      ),
                    ),
                    IconButton(tooltip: 'Cerrar', onPressed: _cerrar, icon: const Icon(Icons.close_rounded)),
                  ],
                ),
              ),
              Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTapUp: (d) =>
                      d.localPosition.dx < MediaQuery.of(context).size.width / 3 ? _anterior() : _siguiente(),
                  onLongPressStart: (_) => _avance.stop(),
                  onLongPressEnd: (_) => _avance.forward(),
                  child: paginas.isEmpty
                      ? const Center(child: Cargando())
                      : Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 28),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Etiqueta('${_pagina + 1} de $_total · ${paginas[_pagina].etiqueta}', color: Gx.texto2),
                              const SizedBox(height: 18),
                              paginas[_pagina].contenido,
                            ],
                          ),
                        ),
                ),
              ),
              if (botones.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 18),
                  child: Row(
                    children: [
                      for (var i = 0; i < botones.length; i++) ...[
                        if (i > 0) const SizedBox(width: 10),
                        Expanded(
                          child: SizedBox(
                            height: 48,
                            child: i == botones.length - 1
                                ? FilledButton(
                                    style: FilledButton.styleFrom(shape: const StadiumBorder()),
                                    onPressed: () => _ir(botones[i].ruta),
                                    child: Text(botones[i].texto),
                                  )
                                : OutlinedButton(
                                    style: OutlinedButton.styleFrom(
                                      shape: const StadiumBorder(),
                                      backgroundColor: Colors.white.withValues(alpha: 0.9),
                                    ),
                                    onPressed: () => _ir(botones[i].ruta),
                                    child: Text(botones[i].texto),
                                  ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  (String, List<PaginaHistoria>, List<({String texto, String ruta})>) _contenido() {
    switch (widget.tipo) {
      case 'mi-dia':
        final m = ref.watch(miDiaProvider).value;
        return (
          'Mi día',
          m == null ? const [] : _paginasMiDia(m),
          const [
            (texto: 'Solicitar permiso', ruta: '/solicitudes/nueva'),
            (texto: 'Ver mis fichajes', ruta: '/perfil/fichajes'),
          ],
        );
      case 'cumpleanos':
        final xs = ref.watch(cumpleanosProvider).value;
        return ('Cumpleaños', xs == null ? const [] : xs.map(_paginaCumple).toList(), const []);
      case 'eventos':
        final r = ref.watch(resumenAgendaProvider).value;
        final xs = lista(r?['proximosEventos']);
        return (
          'Próximos eventos',
          r == null ? const [] : xs.map(_paginaEvento).toList(),
          const [(texto: 'Ver mi agenda', ruta: '/agenda')],
        );
      case 'vacaciones':
        final v = ref.watch(vacacionesProvider).value;
        return (
          'Mis vacaciones',
          v == null ? const [] : _paginasVacaciones(v),
          const [
            (texto: 'Ver el detalle', ruta: '/perfil/vacaciones'),
            (texto: 'Pedir vacaciones', ruta: '/solicitudes/nueva?que=vacacion'),
          ],
        );
      case 'equipo':
        return ('Mi equipo', _paginasEquipo(), const []);
      default:
        return ('', const [], const []);
    }
  }

  List<PaginaHistoria> _paginasMiDia(MiDia m) {
    final r = m.resumen;
    final dia = m.dia;
    return [
      PaginaHistoria(
        etiqueta: 'Mi jornada',
        contenido: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              !m.laborable
                  ? (dia?.feriado != null ? 'Hoy es feriado' : 'Hoy no tienes jornada')
                  : (m.conPermiso ? 'Hoy tienes permiso' : 'Hoy te toca'),
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Gx.texto2),
            ),
            const SizedBox(height: 8),
            if (m.laborable && m.turnoTexto != null)
              Text(
                m.turnoTexto!.replaceAll(' · ', '\n'),
                style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w900, height: 1.15),
              ),
            if (dia?.feriado != null)
              Text(dia!.feriado!, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900)),
            const SizedBox(height: 22),
            if (dia != null && dia.asignaciones.isNotEmpty)
              _Caja(
                child: Column(
                  children: [
                    for (final a in dia.asignaciones)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 5),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(a.nombre, style: const TextStyle(fontWeight: FontWeight.w700)),
                            ),
                            Text(
                              a.esperado,
                              style: const TextStyle(color: Gx.apagado, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(width: 14),
                            SizedBox(
                              width: 52,
                              child: Text(
                                a.marca ?? '--:--',
                                textAlign: TextAlign.end,
                                style: TextStyle(
                                  fontWeight: FontWeight.w900,
                                  color: a.marca == null ? Gx.tenue : Gx.tinta,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
      PaginaHistoria(
        etiqueta: 'Mi llegada',
        contenido: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              m.llegada == null ? 'Todavía no marcaste hoy' : 'Hoy llegaste a las',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Gx.texto2),
            ),
            const SizedBox(height: 6),
            // Sin marcar, en grande y apagada la hora a la que toca entrar.
            Text(
              m.llegada ?? m.entradaEsperada ?? '',
              style: TextStyle(
                fontSize: 96,
                fontWeight: FontWeight.w900,
                height: 0.95,
                letterSpacing: -2,
                color: m.llegada == null ? Gx.tinta.withValues(alpha: 0.18) : Gx.tinta,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                if (m.llegada != null)
                  m.retraso > 0
                      ? ChipColor('${m.retraso} min tarde', color: Gx.aviso, fondo: Gx.avisoFondo, alto: 30, tam: 14)
                      : const ChipColor('A tiempo', color: Gx.exito, fondo: Gx.exitoFondo, alto: 30, tam: 14),
                if (m.entradaEsperada != null) ...[
                  const SizedBox(width: 10),
                  Text(
                    'Tu entrada: ${m.entradaEsperada}',
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Gx.texto2),
                  ),
                ],
              ],
            ),
            if (m.tramos.isNotEmpty) ...[const SizedBox(height: 22), _LineaDelDia(m: m)],
          ],
        ),
      ),
      PaginaHistoria(
        etiqueta: 'Este mes',
        contenido: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: _Dato(
                    'Retraso este mes',
                    '${r?.retrasoMinutos ?? 0} min',
                    r == null ? '' : 'en ${r.retrasoCantidad} días',
                    color: (r?.retrasoMinutos ?? 0) > 0 ? Gx.aviso : Gx.tinta,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _Dato(
                    'Permisos este mes',
                    '${dias(r?.permisosDias ?? 0)} días',
                    (r?.permisosDias ?? 0) == 0 ? 'ninguno' : '',
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _Dato(
                    'Faltas',
                    '${r?.faltas ?? 0}',
                    'sin marcas ni permiso',
                    color: (r?.faltas ?? 0) > 0 ? Gx.peligro : Gx.tinta,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _Dato(
                    'Horas trabajadas',
                    dias(r?.horasTrabajadas ?? 0),
                    '${r?.diasConMarca ?? 0} días marcados',
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    ];
  }

  PaginaHistoria _paginaCumple(ItemAgenda c) {
    final nombre = texto(c.meta['nombre']) ?? c.titulo;
    final foto = texto(c.meta['fotoUrl']);
    final hoy = DateTime.now();
    final d = deIso(c.fecha ?? iso(hoy));
    final cuando = cuandoDia(d, hoy);
    return PaginaHistoria(
      etiqueta: 'Cumpleaños',
      contenido: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Center(
            child: Anillo(
              tam: 150,
              grosor: 4,
              fondo: const Color(0xFFFFE8D4),
              child: Avatar(nombre: nombre, foto: foto, tam: 136),
            ),
          ),
          const SizedBox(height: 22),
          Center(
            child: Text(
              nombre,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900, height: 1.1),
            ),
          ),
          const SizedBox(height: 8),
          Center(
            child: Text(
              cuando == 'Hoy'
                  ? 'Cumple años hoy'
                  : (cuando == 'Mañana' ? 'Cumple mañana' : 'Cumple el ${rango(iso(d), iso(d))}'),
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Gx.naranja),
            ),
          ),
        ],
      ),
    );
  }

  PaginaHistoria _paginaEvento(Json e) {
    final inicia = DateTime.parse(texto(e['inicia'])!).toLocal();
    final todo = siNo(e['todoElDia']);
    return PaginaHistoria(
      etiqueta: 'Evento',
      contenido: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 84,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: Gx.borde),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                Container(
                  width: double.infinity,
                  color: Gx.primario,
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  alignment: Alignment.center,
                  child: Text(
                    mesCorto(inicia),
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Text('${inicia.day}', style: const TextStyle(fontSize: 38, fontWeight: FontWeight.w900)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          Text(
            texto(e['titulo']) ?? '',
            style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, height: 1.15),
          ),
          const SizedBox(height: 10),
          Text(
            '${cuandoDia(inicia, DateTime.now())}${todo ? ', todo el día' : ' · ${hora(texto(e['inicia'])!)}'}',
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Gx.texto2),
          ),
          if (texto(e['lugar']) != null)
            Text(texto(e['lugar'])!, style: const TextStyle(fontSize: 15, color: Gx.apagado)),
        ],
      ),
    );
  }

  List<PaginaHistoria> _paginasVacaciones(Vacaciones v) {
    if (!v.vinculado) return const [];
    return [
      PaginaHistoria(
        etiqueta: 'Mi saldo',
        contenido: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Tienes disponibles',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Gx.texto2),
            ),
            Text(
              dias(v.saldo),
              style: const TextStyle(fontSize: 96, fontWeight: FontWeight.w900, height: 1, letterSpacing: -2),
            ),
            const Text(
              'días de vacación',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Gx.texto2),
            ),
            const SizedBox(height: 22),
            Row(
              children: [
                Expanded(child: _Dato('Ganados', dias(v.ganados), 'desde tu ingreso')),
                const SizedBox(width: 10),
                Expanded(child: _Dato('Puedes pedir', dias(v.puedePedir), 'días completos')),
              ],
            ),
          ],
        ),
      ),
    ];
  }

  List<PaginaHistoria> _paginasEquipo() {
    final r = ref.watch(resumenAvisosProvider).value;
    final ausentes = ref.watch(ausentesHoyProvider).value ?? const [];
    return [
      PaginaHistoria(
        etiqueta: 'Te esperan',
        contenido: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _Fila(numero: r?.bandeja ?? 0, texto: 'solicitudes por aprobar', ruta: '/solicitudes?ver=bandeja', ir: _ir),
            const SizedBox(height: 10),
            _Fila(
              numero: r?.marcasPorRevisar ?? 0,
              texto: 'marcas de afuera por revisar',
              ruta: '/perfil/equipo',
              ir: _ir,
            ),
          ],
        ),
      ),
      PaginaHistoria(
        etiqueta: 'Hoy no vienen',
        contenido: ausentes.isEmpty
            ? const Text(
                'Nadie de tu gente tiene permiso hoy.',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final a in ausentes.take(6))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Row(
                        children: [
                          Avatar(nombre: texto(a.meta['nombre']) ?? a.titulo, foto: texto(a.meta['fotoUrl']), tam: 42),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  texto(a.meta['nombre']) ?? a.titulo,
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                                ),
                                Text(
                                  texto(a.meta['tipoEtiqueta']) ?? 'Permiso',
                                  style: const TextStyle(color: Gx.apagado),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
      ),
    ];
  }
}

String _capital(String s) => s.isEmpty ? s : '${s[0].toUpperCase()}${s.substring(1)}';

class _Caja extends StatelessWidget {
  const _Caja({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.85), borderRadius: BorderRadius.circular(16)),
    child: child,
  );
}

class _Dato extends StatelessWidget {
  const _Dato(this.titulo, this.valor, this.sub, {this.color = Gx.tinta});
  final String titulo;
  final String valor;
  final String sub;
  final Color color;

  @override
  Widget build(BuildContext context) => _Caja(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          titulo,
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Gx.apagado),
        ),
        Text(
          valor,
          style: TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: color),
        ),
        Text(
          sub,
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Gx.apagado),
        ),
      ],
    ),
  );
}

class _Fila extends StatelessWidget {
  const _Fila({required this.numero, required this.texto, required this.ruta, required this.ir});
  final int numero;
  final String texto;
  final String ruta;
  final void Function(String) ir;

  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: numero > 0 ? () => ir(ruta) : null,
    child: _Caja(
      child: Row(
        children: [
          Text(
            '$numero',
            style: TextStyle(fontSize: 40, fontWeight: FontWeight.w900, color: numero > 0 ? Gx.naranja : Gx.tenue),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Text(texto, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
          ),
          if (numero > 0)
            const Text(
              'Revisar',
              style: TextStyle(fontWeight: FontWeight.w800, color: Gx.primario),
            ),
        ],
      ),
    ),
  );
}

/// La línea del día: el horario en amarillo, el punto donde llegué y la hora de ahora.
class _LineaDelDia extends StatelessWidget {
  const _LineaDelDia({required this.m});
  final MiDia m;

  @override
  Widget build(BuildContext context) {
    const desde = 6 * 60;
    const hasta = 20 * 60;
    double pos(int min) => ((min - desde) / (hasta - desde)).clamp(0.0, 1.0);
    final ahora = DateTime.now();
    final esHoy = m.hoy == iso(ahora);
    return LayoutBuilder(
      builder: (context, c) {
        final w = c.maxWidth;
        return SizedBox(
          height: 46,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned(
                left: 0,
                right: 0,
                top: 18,
                child: Container(
                  height: 10,
                  decoration: BoxDecoration(
                    color: Gx.tinta.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(5),
                  ),
                ),
              ),
              for (final t in m.tramos)
                Positioned(
                  left: pos(t.$1) * w,
                  width: (pos(t.$2) - pos(t.$1)) * w,
                  top: 18,
                  child: Container(
                    height: 10,
                    decoration: BoxDecoration(color: Gx.amarillo, borderRadius: BorderRadius.circular(5)),
                  ),
                ),
              if (m.llegada != null)
                Positioned(
                  left: pos(minutosDe(m.llegada!)) * w - 8,
                  top: 15,
                  child: Container(
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      shape: BoxShape.circle,
                      border: Border.all(color: const Color(0xFFE8871E), width: 3),
                    ),
                  ),
                ),
              if (esHoy)
                Positioned(
                  left: pos(ahora.hour * 60 + ahora.minute) * w - 1,
                  top: 10,
                  child: Container(width: 2, height: 26, color: Gx.primario),
                ),
              Positioned(
                left: 0,
                right: 0,
                top: 34,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    for (final h in const ['06', '09', '12', '15', '18', '20'])
                      Text(
                        h,
                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Gx.apagado),
                      ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
