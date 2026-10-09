import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'datos.dart';
import 'fechas.dart';
import 'modelos.dart';

/// Lo que se muestra de mi día: la entrada esperada y la marcada, el retraso,
/// el horario en tramos y el resumen del mes.
class MiDia {
  MiDia({required this.hoy, required this.dia, required this.resumen});

  final String hoy;
  final DiaAsistencia? dia;
  final ResumenAsistencia? resumen;

  Asignacion? _rol(String r) => dia?.asignaciones.where((a) => a.rol == r).firstOrNull;

  bool get laborable => dia != null && dia!.laborable && dia!.feriado == null;
  bool get conPermiso => dia?.permiso ?? false;

  /// La entrada del horario ("08:40").
  String? get entradaEsperada => _rol('entrada_jornada')?.esperado;

  /// A qué hora llegué hoy ("08:52"), o null si no marqué.
  String? get llegada =>
      _rol('entrada_jornada')?.marca ?? (dia != null && dia!.marcas.isNotEmpty ? dia!.marcas.first : null);

  int get retraso => dia?.retrasoMin ?? 0;

  /// Los tramos del horario en minutos: mañana y tarde, o la jornada entera.
  List<(int, int)> get tramos {
    final e = _rol('entrada_jornada');
    final sd = _rol('salida_descanso');
    final ed = _rol('entrada_descanso');
    final s = _rol('salida_jornada');
    if (e == null || s == null) return const [];
    if (sd != null && ed != null) {
      return [(minutosDe(e.esperado), minutosDe(sd.esperado)), (minutosDe(ed.esperado), minutosDe(s.esperado))];
    }
    return [(minutosDe(e.esperado), minutosDe(s.esperado))];
  }

  /// "08:40 – 13:00 · 14:00 – 18:30"
  String? get turnoTexto {
    final t = tramos;
    if (t.isEmpty) return null;
    String h(int m) => '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';
    return t.map((x) => '${h(x.$1)} – ${h(x.$2)}').join(' · ');
  }

  /// Lo que va en el círculo de la historia y en la tarjeta del Inicio.
  String get firma => '$hoy|${llegada ?? '-'}|$retraso';
}

/// Mi día de hoy, del mes en curso de /mi-asistencia.
final miDiaProvider = FutureProvider<MiDia>((ref) async {
  final hoy = await ref.watch(hoyProvider.future);
  final mes = await ref.watch(asistenciaMesProvider(hoy.substring(0, 7)).future);
  return MiDia(hoy: hoy, dia: mes.dias.where((d) => d.fecha == hoy).firstOrNull, resumen: mes.resumen);
});

/// Qué historias ya vi: guarda la "firma" de lo que mostraba cada una. Si
/// cambia (llegó otro cumpleaños, otro evento), el anillo vuelve a colorearse.
class HistoriasVistas extends Notifier<Map<String, String>> {
  static const _prefijo = 'historia.';

  @override
  Map<String, String> build() {
    _cargar();
    return const {};
  }

  Future<void> _cargar() async {
    final p = await SharedPreferences.getInstance();
    state = {
      for (final k in p.getKeys().where((k) => k.startsWith(_prefijo)))
        k.substring(_prefijo.length): p.getString(k) ?? '',
    };
  }

  bool vista(String tipo, String firma) => state[tipo] == firma;

  Future<void> marcar(String tipo, String firma) async {
    state = {...state, tipo: firma};
    final p = await SharedPreferences.getInstance();
    await p.setString('$_prefijo$tipo', firma);
  }
}

final historiasVistasProvider = NotifierProvider<HistoriasVistas, Map<String, String>>(HistoriasVistas.new);
