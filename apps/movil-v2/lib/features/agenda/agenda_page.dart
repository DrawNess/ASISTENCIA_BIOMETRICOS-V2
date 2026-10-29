import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/utils/fechas.dart';
import '../../core/widgets/widgets.dart';
import '../registro/registro_page.dart';

/// Los calendarios de la agenda: color, fondo y nombre (seccion 4.1).
const calendarios = <String, (Color, Color, String)>{
  'evento': (AppColors.blue, AppColors.blueBg, 'Eventos'),
  'cita': (AppColors.pur, AppColors.purBg, 'Citas'),
  'tarea': (AppColors.calTarea, AppColors.oraBg, 'Tareas'),
  'permiso': (AppColors.grn, AppColors.grnBg, 'Permisos'),
  'ausencia': (AppColors.calAusencia, AppColors.yelBg, 'Ausencias'),
  'cumple': (AppColors.pnk, AppColors.pnkBg, 'Cumpleaños'),
  'feriado': (AppColors.calFeriado, AppColors.calFeriadoBg, 'Feriados'),
};

(Color, Color, String) calendarioDe(String tipo) => calendarios[tipo == 'ocupado' ? 'evento' : tipo] ?? calendarios['evento']!;

/// Agenda (seccion 7.5): "Octubre 2026", Hoy y +; filtros con punto de color;
/// mes L–D con hasta 3 puntos por dia; debajo, la lista agrupada por dia.
class AgendaPage extends ConsumerStatefulWidget {
  const AgendaPage({super.key, this.dia, this.calendario});
  final String? dia;
  final String? calendario;
  @override
  ConsumerState<AgendaPage> createState() => _AgendaPageState();
}

class _AgendaPageState extends ConsumerState<AgendaPage> {
  DateTime? _mes;
  String? _dia;
  late String _cal = calendarios.containsKey(widget.calendario) ? widget.calendario! : 'all';
  final _asistire = <int, bool>{};

  @override
  void initState() {
    super.initState();
    if (widget.dia != null && widget.dia!.length >= 10) {
      _dia = widget.dia;
      _mes = deIso(widget.dia!);
    }
  }

  @override
  void didUpdateWidget(covariant AgendaPage old) {
    super.didUpdateWidget(old);
    if (widget.dia != old.dia && widget.dia != null && widget.dia!.length >= 10) {
      _dia = widget.dia;
      _mes = deIso(widget.dia!);
    }
    if (widget.calendario != old.calendario && widget.calendario != null) _cal = calendarios.containsKey(widget.calendario) ? widget.calendario! : 'all';
  }

  Future<void> _responder(ItemAgenda it, bool va) async {
    final id = it.eventoId;
    if (id == null) return;
    try {
      await ref.read(apiProvider).post('/eventos/$id/respuesta', {'respuesta': va ? 'acepta' : 'rechaza'});
      setState(() => _asistire[id] = va);
      if (mounted) mostrarToast(context, va ? 'Te anotamos para ${it.titulo}' : 'Ya no asistirás');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  Future<void> _completarTarea(ItemAgenda it) async {
    final id = it.tareaId;
    if (id == null) return;
    try {
      await ref.read(apiProvider).post('/tareas/$id/completar');
      ref.invalidate(tareasProvider);
      ref.invalidate(agendaMesProvider);
      if (mounted) mostrarToast(context, 'Tarea completada');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final hoy = ref.watch(hoyProvider).value ?? iso(DateTime.now());
    final hoyD = deIso(hoy);
    final mes = _mes ?? DateTime(hoyD.year, hoyD.month);
    final clave = isoMes(mes);
    final items = ref.watch(agendaMesProvider(clave));
    final dia = _dia ?? (mes.year == hoyD.year && mes.month == hoyD.month ? hoy : iso(mes));
    return RefreshIndicator(
      color: AppColors.blue,
      onRefresh: () async {
        ref.invalidate(agendaMesProvider(clave));
        await ref.read(agendaMesProvider(clave).future).catchError((_) => <ItemAgenda>[]);
      },
      child: ListView(
        padding: const EdgeInsets.only(bottom: 84 + 40),
        children: [
          // Encabezado
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 8, 10),
            child: Row(
              children: [
                Expanded(child: Text(mesTexto(mes), style: AppText.pantalla)),
                BotonIcono(Icons.chevron_left_rounded, etiqueta: 'Mes anterior', tam: 24, alTocar: () => setState(() {
                  _mes = DateTime(mes.year, mes.month - 1);
                  _dia = null;
                })),
                BotonIcono(Icons.chevron_right_rounded, etiqueta: 'Mes siguiente', tam: 24, alTocar: () => setState(() {
                  _mes = DateTime(mes.year, mes.month + 1);
                  _dia = null;
                })),
                FiltroPildora('Hoy', elegido: false, alTocar: () => setState(() {
                  _mes = DateTime(hoyD.year, hoyD.month);
                  _dia = hoy;
                })),
                BotonIcono(Icons.add_box_outlined, etiqueta: 'Crear', tam: 23, alTocar: () => mostrarCrear(context, ref, dia)),
              ],
            ),
          ),
          // Filtros
          FilaDeslizable(
            gap: 6,
            padding: const EdgeInsets.fromLTRB(16, 2, 16, 12),
            children: [
              FiltroPildora('Todos', elegido: _cal == 'all', alTocar: () => setState(() => _cal = 'all')),
              for (final e in calendarios.entries)
                FiltroPildora(e.value.$3, elegido: _cal == e.key, punto: e.value.$1, alTocar: () => setState(() => _cal = e.key)),
            ],
          ),
          // Mes
          items.when(
            loading: () => const Esqueleto(alto: 300),
            error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(agendaMesProvider(clave))),
            data: (lista) => _Mes(
              mes: mes,
              hoy: hoy,
              dia: dia,
              items: _filtrados(lista),
              alElegir: (f) => setState(() => _dia = f),
            ),
          ),
          // Lista
          Container(
            margin: const EdgeInsets.only(top: 18),
            padding: const EdgeInsets.only(top: 4),
            decoration: const BoxDecoration(border: Border(top: BorderSide(color: Color(0xFFF4F6FA), width: 8))),
            child: items.when(
              loading: () => const SizedBox.shrink(),
              error: (_, _) => const SizedBox.shrink(),
              data: (lista) => _lista(_filtrados(lista), dia, hoy),
            ),
          ),
        ],
      ),
    );
  }

  List<ItemAgenda> _filtrados(List<ItemAgenda> lista) =>
      _cal == 'all' ? lista : lista.where((i) => i.tipo == _cal || (_cal == 'evento' && i.tipo == 'ocupado')).toList();

  /// El dia elegido y los siguientes con cosas (hasta 4 dias).
  Widget _lista(List<ItemAgenda> items, String dia, String hoy) {
    bool cae(ItemAgenda it, String f) {
      final a = iso(it.dia);
      final b = iso(it.diaFin);
      return a.compareTo(f) <= 0 && b.compareTo(f) >= 0;
    }

    final fechas = <String>{dia};
    final candidatas = <String>{};
    for (final it in items) {
      var d = it.dia;
      final fin = it.diaFin;
      while (!d.isAfter(fin) && candidatas.length < 200) {
        final f = iso(d);
        if (f.compareTo(dia) > 0) candidatas.add(f);
        d = d.add(const Duration(days: 1));
      }
    }
    fechas.addAll(candidatas.toList()..sort());
    final dias = fechas.take(4).toList();
    final hoyD = deIso(hoy);
    String nombre(String f) {
      final d = deIso(f);
      final dif = d.difference(hoyD).inDays;
      if (dif == 0) return 'Hoy · ${diasSemana[d.weekday - 1]} ${d.day}';
      if (dif == 1) return 'Mañana · ${diasSemana[d.weekday - 1]} ${d.day}';
      final n = diasSemana[d.weekday - 1];
      return '${n[0].toUpperCase()}${n.substring(1)} ${d.day}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final f in dias) ...[
          () {
            final del = items.where((it) => cae(it, f)).toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 24, 16, 6),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Expanded(child: Text(nombre(f), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: AppColors.blue))),
                      Text(
                        '${del.isEmpty ? 'Sin' : del.length} ${del.length == 1 ? 'cosa' : 'cosas'}',
                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.mute),
                      ),
                    ],
                  ),
                ),
                if (del.isEmpty) const Vacio('Nada agendado este día.') else for (final it in del) _item(it, f),
              ],
            );
          }(),
        ],
      ],
    );
  }

  Widget _item(ItemAgenda it, String f) {
    final (color, bg, _) = calendarioDe(it.tipo);
    final esTarea = it.tipo == 'tarea';
    final todoElDia = it.todoElDia || it.inicia == null;
    final hora1 = todoElDia ? (esTarea ? 'Vence' : 'Todo') : hora(it.inicia!);
    final hora2 = todoElDia ? (esTarea ? (iso(it.dia) == f ? 'hoy' : '') : 'el día') : (it.termina != null ? hora(it.termina!) : '');
    final sub = <String>[
      ?it.lugar,
      if (it.tipo == 'tarea') 'Prioridad ${texto(it.meta['prioridad']) ?? 'media'}',
      // Medio dia con su mitad o unas horas (ADR-096): la API lo manda escrito en `duracion`.
      if (it.tipo == 'ausencia' || it.tipo == 'permiso')
        [
          if ((texto(it.meta['duracion']) ?? '').isNotEmpty) _mayuscula(texto(it.meta['duracion'])!) else if (siNo(it.meta['medioDia'])) 'Medio día',
          if (it.diaFin != it.dia) rangoCorto(iso(it.dia), iso(it.diaFin)),
        ].join(' · '),
      if (it.tipo == 'cumple') ?texto(it.meta['area']),
      ?it.descripcion,
    ].where((s) => s.trim().isNotEmpty).toList();
    final eid = it.eventoId;
    final va = eid != null ? _asistire[eid] : null;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 50,
            child: Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text('$hora1\n$hora2'.trim(), style: AppText.num(12.5, FontWeight.w800, color: AppColors.ink2, height: 1.35)),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (esTarea)
                    Padding(
                      padding: const EdgeInsets.only(right: 10, top: 1),
                      child: InkWell(
                        onTap: () => _completarTarea(it),
                        customBorder: const CircleBorder(),
                        child: Container(
                          width: 20,
                          height: 20,
                          decoration: BoxDecoration(shape: BoxShape.circle, color: AppColors.surface, border: Border.all(color: color, width: 2)),
                        ),
                      ),
                    )
                  else
                    Container(width: 4, height: 36, margin: const EdgeInsets.only(right: 10), decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(it.titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, height: 1.3)),
                        if (sub.isNotEmpty) Text(sub.first, style: const TextStyle(fontSize: 12.5, color: Color(0xFF55586A)), maxLines: 2, overflow: TextOverflow.ellipsis),
                        if (eid != null && (it.tipo == 'evento' || it.tipo == 'cita'))
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: _ChipAccion(va == true ? '✓ Asistirás' : 'Asistiré', color: AppColors.blue, alTocar: () => _responder(it, !(va ?? false))),
                          ),
                      ],
                    ),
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

class _ChipAccion extends StatelessWidget {
  const _ChipAccion(this.texto, {required this.color, required this.alTocar});
  final String texto;
  final Color color;
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => Material(
    color: AppColors.surface,
    borderRadius: BorderRadius.circular(999),
    child: InkWell(
      onTap: alTocar,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        height: 26,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        alignment: Alignment.center,
        child: Text(texto, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color)),
      ),
    ),
  );
}

/// `.mgrid`: cuadricula L–D. Hoy: aro azul. Elegido: circulo azul. Hasta 3 puntos de color por dia.
class _Mes extends StatelessWidget {
  const _Mes({required this.mes, required this.hoy, required this.dia, required this.items, required this.alElegir});
  final DateTime mes;
  final String hoy;
  final String dia;
  final List<ItemAgenda> items;
  final ValueChanged<String> alElegir;

  @override
  Widget build(BuildContext context) {
    final puntos = <String, List<Color>>{};
    for (final it in items) {
      var d = it.dia;
      final fin = it.diaFin;
      var k = 0;
      while (!d.isAfter(fin) && k++ < 62) {
        final f = iso(d);
        final l = puntos.putIfAbsent(f, () => []);
        final c = calendarioDe(it.tipo).$1;
        if (l.length < 3 && !l.contains(c)) l.add(c);
        d = d.add(const Duration(days: 1));
      }
    }
    final primero = DateTime(mes.year, mes.month, 1);
    final n = DateTime(mes.year, mes.month + 1, 0).day;
    final offset = primero.weekday - 1;
    final anteriores = DateTime(mes.year, mes.month, 0).day;
    final celdas = <(DateTime, bool)>[
      for (var i = offset - 1; i >= 0; i--) (DateTime(mes.year, mes.month - 1, anteriores - i), true),
      for (var d = 1; d <= n; d++) (DateTime(mes.year, mes.month, d), false),
    ];
    while (celdas.length % 7 != 0) {
      final ultimo = celdas.last.$1;
      celdas.add((ultimo.add(const Duration(days: 1)), true));
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: GridView.count(
        crossAxisCount: 7,
        childAspectRatio: 1 / (50 / 52),
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        children: [
          for (final l in 'LMMJVSD'.split(''))
            Center(child: Text(l, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute))),
          for (final (d, fuera) in celdas)
            () {
              final f = iso(d);
              final esHoy = f == hoy;
              final elegido = !fuera && f == dia;
              final we = esFinDeSemana(d);
              return Semantics(
                button: !fuera,
                selected: elegido,
                label: '${d.day} de ${mesNombre(d)}',
                child: InkWell(
                  onTap: fuera ? null : () => alElegir(f),
                  borderRadius: BorderRadius.circular(12),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Container(
                        width: 34,
                        height: 34,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: elegido ? AppColors.blue : null,
                          shape: BoxShape.circle,
                          border: esHoy && !elegido ? Border.all(color: AppColors.blue, width: 2) : null,
                        ),
                        child: Text(
                          '${d.day}',
                          style: AppText.num(
                            15,
                            elegido || esHoy ? FontWeight.w900 : FontWeight.w700,
                            color: elegido
                                ? Colors.white
                                : fuera
                                    ? const Color(0xFFC3C5CC)
                                    : esHoy
                                        ? AppColors.blue
                                        : (we ? AppColors.mute : AppColors.ink),
                          ),
                        ),
                      ),
                      const SizedBox(height: 3),
                      SizedBox(
                        height: 5,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            for (final c in fuera ? const <Color>[] : (puntos[f] ?? const <Color>[])) ...[
                              Container(width: 5, height: 5, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
                              const SizedBox(width: 3),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }(),
        ],
      ),
    );
  }
}

/// Crear (hoja): Evento o Tarea, con titulo, fecha, hora y lugar.
Future<void> mostrarCrear(BuildContext context, WidgetRef ref, String dia) {
  return mostrarHoja<void>(context, titulo: 'Crear', constructor: (ctx) => _Crear(dia: dia, ref: ref));
}

class _Crear extends StatefulWidget {
  const _Crear({required this.dia, required this.ref});
  final String dia;
  final WidgetRef ref;
  @override
  State<_Crear> createState() => _CrearState();
}

class _CrearState extends State<_Crear> {
  String _tipo = 'Evento';
  final _titulo = TextEditingController();
  final _lugar = TextEditingController();
  late String _fecha = widget.dia;
  TimeOfDay _hora = const TimeOfDay(hour: 10, minute: 0);
  bool _todoElDia = false;
  bool _enviando = false;

  Future<void> _crear() async {
    final t = _titulo.text.trim();
    if (t.isEmpty) {
      mostrarToast(context, 'Escribe un título');
      return;
    }
    setState(() => _enviando = true);
    try {
      final api = widget.ref.read(apiProvider);
      if (_tipo == 'Tarea') {
        await api.post('/tareas', {'titulo': t, 'fechaLimite': _fecha});
        widget.ref.invalidate(tareasProvider);
      } else {
        final d = deIso(_fecha);
        final inicia = _todoElDia ? DateTime(d.year, d.month, d.day) : DateTime(d.year, d.month, d.day, _hora.hour, _hora.minute);
        final termina = _todoElDia ? DateTime(d.year, d.month, d.day, 23, 59, 59) : inicia.add(const Duration(hours: 1));
        await api.post('/eventos', {
          'titulo': t,
          'inicia': inicia.toUtc().toIso8601String(),
          'termina': termina.toUtc().toIso8601String(),
          'todoElDia': _todoElDia,
          if (_lugar.text.trim().isNotEmpty) 'lugar': _lugar.text.trim(),
        });
      }
      widget.ref.invalidate(agendaMesProvider);
      widget.ref.invalidate(resumenAgendaProvider);
      if (mounted) {
        Navigator.of(context).pop();
        mostrarToast(context, '“$t” ${_tipo == 'Tarea' ? 'creada' : 'creado'}');
      }
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Campo(
          etiqueta: 'Tipo',
          child: Wrap(spacing: 6, children: [for (final t in const ['Evento', 'Tarea']) ChipElegible(t, elegida: _tipo == t, alTocar: () => setState(() => _tipo = t))]),
        ),
        const SizedBox(height: 14),
        Campo(etiqueta: 'Título', child: Entrada(controlador: _titulo, hint: _tipo == 'Tarea' ? 'Qué hay que hacer' : 'Nombre del evento', autofocus: true)),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: Campo(
                etiqueta: _tipo == 'Tarea' ? 'Vence' : 'Fecha',
                child: _Selector(
                  texto: diaCortoMayus(_fecha),
                  alTocar: () async {
                    final d = await showDatePicker(context: context, initialDate: deIso(_fecha), firstDate: DateTime(2020), lastDate: DateTime(2035));
                    if (d != null) setState(() => _fecha = iso(d));
                  },
                ),
              ),
            ),
            if (_tipo == 'Evento') ...[
              const SizedBox(width: 10),
              Expanded(
                child: Campo(
                  etiqueta: 'Hora',
                  child: _Selector(
                    texto: _todoElDia ? 'Todo el día' : '${_hora.hour.toString().padLeft(2, '0')}:${_hora.minute.toString().padLeft(2, '0')}',
                    alTocar: _todoElDia
                        ? null
                        : () async {
                            final h = await showTimePicker(context: context, initialTime: _hora);
                            if (h != null) setState(() => _hora = h);
                          },
                  ),
                ),
              ),
            ],
          ],
        ),
        if (_tipo == 'Evento') ...[
          const SizedBox(height: 14),
          Campo(etiqueta: 'Lugar', child: Entrada(controlador: _lugar, hint: 'Sala de reuniones')),
          const SizedBox(height: 14),
          Row(
            children: [
              const Expanded(child: Text('Todo el día', style: TextStyle(fontWeight: FontWeight.w800))),
              Interruptor(valor: _todoElDia, etiqueta: 'Todo el día', alCambiar: (v) => setState(() => _todoElDia = v)),
            ],
          ),
        ],
        const SizedBox(height: 18),
        Boton('Crear', primario: true, alto: 50, ancho: double.infinity, cargando: _enviando, alTocar: _enviando ? null : _crear),
      ],
    );
  }
}

class _Selector extends StatelessWidget {
  const _Selector({required this.texto, this.alTocar});
  final String texto;
  final VoidCallback? alTocar;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: alTocar,
    borderRadius: BorderRadius.circular(12),
    child: Container(
      height: 42,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.line)),
      alignment: Alignment.centerLeft,
      child: Text(texto, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
    ),
  );
}

/// Para que el mes de la agenda y el de asistencia compartan la cabecera.
typedef CabeceraMesAgenda = CabeceraMes;

String _mayuscula(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
