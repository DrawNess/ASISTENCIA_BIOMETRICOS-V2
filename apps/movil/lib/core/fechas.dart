import 'package:intl/intl.dart';

const _meses = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const _dias = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/// "2026-10-09"
String iso(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// "2026-10"
String isoMes(DateTime d) => iso(d).substring(0, 7);

DateTime deIso(String f) => DateTime.parse('${f.substring(0, 10)}T00:00:00');

/// "09/10/2026"
String corta(String f) => f.length >= 10 ? '${f.substring(8, 10)}/${f.substring(5, 7)}/${f.substring(0, 4)}' : f;

/// "9 oct"
String diaMes(String f) {
  final d = deIso(f);
  return '${d.day} ${_meses[d.month - 1].substring(0, 3)}';
}

/// "jueves 9 de octubre"
String larga(String f) {
  final d = deIso(f);
  return '${_dias[d.weekday - 1]} ${d.day} de ${_meses[d.month - 1]}';
}

/// "Octubre 2026"
String mesTexto(DateTime d) => '${_meses[d.month - 1][0].toUpperCase()}${_meses[d.month - 1].substring(1)} ${d.year}';

/// "lun", "mar"…
String diaSemanaCorto(String f) => _dias[deIso(f).weekday - 1].substring(0, 3);

/// Del 9 al 12 de octubre / 9 de octubre.
String rango(String desde, String hasta) {
  if (desde == hasta) return '${deIso(desde).day} de ${_meses[deIso(desde).month - 1]}';
  final a = deIso(desde);
  final b = deIso(hasta);
  if (a.month == b.month && a.year == b.year) return 'Del ${a.day} al ${b.day} de ${_meses[b.month - 1]}';
  return 'Del ${a.day} de ${_meses[a.month - 1]} al ${b.day} de ${_meses[b.month - 1]}';
}

/// La hora local de un instante ISO: "08:52".
String hora(String instante) => DateFormat('HH:mm').format(DateTime.parse(instante).toLocal());

/// "hace 5 min", "ayer", "09/10".
String hace(String instante) {
  final t = DateTime.parse(instante).toLocal();
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'recién';
  if (d.inMinutes < 60) return 'hace ${d.inMinutes} min';
  if (d.inHours < 24) return 'hace ${d.inHours} h';
  if (d.inDays == 1) return 'ayer';
  if (d.inDays < 7) return 'hace ${d.inDays} días';
  return corta(iso(t));
}

/// "Bs 1.500,00"
String bs(num n) => 'Bs ${NumberFormat('#,##0.00', 'es').format(n)}';

/// 1.5 → "1,5"
String dias(num n) => n == n.roundToDouble() ? n.toInt().toString() : n.toStringAsFixed(1).replaceAll('.', ',');

/// "Hace 15 horas", "Hace 1 día" (como Instagram).
String haceLargo(String instante) {
  final t = DateTime.parse(instante).toLocal();
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'Recién';
  if (d.inMinutes < 60) return 'Hace ${d.inMinutes} ${d.inMinutes == 1 ? 'minuto' : 'minutos'}';
  if (d.inHours < 24) return 'Hace ${d.inHours} ${d.inHours == 1 ? 'hora' : 'horas'}';
  if (d.inDays < 7) return 'Hace ${d.inDays} ${d.inDays == 1 ? 'día' : 'días'}';
  return larga(iso(t));
}

/// "OCT"
String mesCorto(DateTime d) => _meses[d.month - 1].substring(0, 3).toUpperCase();

/// "Hoy", "Mañana", "jue 9 oct".
String cuandoDia(DateTime d, DateTime hoy) {
  final a = DateTime(d.year, d.month, d.day);
  final b = DateTime(hoy.year, hoy.month, hoy.day);
  final dif = a.difference(b).inDays;
  if (dif == 0) return 'Hoy';
  if (dif == 1) return 'Mañana';
  if (dif == -1) return 'Ayer';
  return '${_dias[d.weekday - 1].substring(0, 3)} ${d.day} ${_meses[d.month - 1].substring(0, 3)}';
}

/// Minutos desde medianoche de "08:40".
int minutosDe(String hhmm) {
  final p = hhmm.split(':');
  return (int.tryParse(p[0]) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
}
