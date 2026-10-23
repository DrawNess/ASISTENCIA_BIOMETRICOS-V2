import 'package:intl/intl.dart';

/// Fechas, horas y montos como los escribe el prototipo: "jue 8 oct", "08:52", "Bs 1.500".
const meses = [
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
const diasSemana = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/// "2026-10-09"
String iso(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// "2026-10"
String isoMes(DateTime d) => iso(d).substring(0, 7);

DateTime deIso(String f) => DateTime.parse('${f.substring(0, 10)}T00:00:00');

/// "09/10/2026"
String corta(String f) => f.length >= 10 ? '${f.substring(8, 10)}/${f.substring(5, 7)}/${f.substring(0, 4)}' : f;

/// "8 oct"
String diaMes(String f) {
  final d = deIso(f);
  return '${d.day} ${meses[d.month - 1].substring(0, 3)}';
}

/// "jue 8 oct"
String diaCorto(String f) {
  final d = deIso(f);
  return '${diasSemana[d.weekday - 1].substring(0, 3)} ${d.day} ${meses[d.month - 1].substring(0, 3)}';
}

/// "Jue 8 oct"
String diaCortoMayus(String f) {
  final s = diaCorto(f);
  return s[0].toUpperCase() + s.substring(1);
}

/// "jueves 8 de octubre"
String larga(String f) {
  final d = deIso(f);
  return '${diasSemana[d.weekday - 1]} ${d.day} de ${meses[d.month - 1]}';
}

/// "Jueves 8 de octubre"
String largaMayus(String f) {
  final s = larga(f);
  return s[0].toUpperCase() + s.substring(1);
}

/// "JUEVES 8 DE OCTUBRE"
String largaMayusculas(String f) => larga(f).toUpperCase();

/// "Octubre 2026"
String mesTexto(DateTime d) => '${meses[d.month - 1][0].toUpperCase()}${meses[d.month - 1].substring(1)} ${d.year}`'.replaceAll('`', '');

/// "octubre"
String mesNombre(DateTime d) => meses[d.month - 1];

/// "OCT"
String mesCorto(DateTime d) => meses[d.month - 1].substring(0, 3).toUpperCase();

/// "JUE"
String dowCorto(DateTime d) => diasSemana[d.weekday - 1].substring(0, 3).toUpperCase();

/// "8 – 11 oct" / "27 sep – 2 oct"
String rangoCorto(String desde, String hasta) {
  if (desde == hasta) return diaCortoMayus(desde);
  final a = deIso(desde);
  final b = deIso(hasta);
  if (a.month == b.month && a.year == b.year) return '${a.day} – ${b.day} ${meses[b.month - 1].substring(0, 3)}';
  return '${diaMes(desde)} – ${diaMes(hasta)}';
}

/// La hora local de un instante ISO: "08:52".
String hora(String instante) => DateFormat('HH:mm').format(DateTime.parse(instante).toLocal());

/// "HH:MM:SS" o "HH:MM" -> "HH:MM".
String hhmm(String h) => h.length >= 5 ? h.substring(0, 5) : h;

/// "hace 15 h", "hace 1 d", "ahora".
String hace(String instante) {
  final t = DateTime.parse(instante).toLocal();
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'ahora';
  if (d.inMinutes < 60) return 'hace ${d.inMinutes} min';
  if (d.inHours < 24) return 'hace ${d.inHours} h';
  if (d.inDays < 30) return 'hace ${d.inDays} d';
  return corta(iso(t));
}

/// "Hace 15 horas", "Hace 1 día" (como Instagram).
String haceLargo(String instante) {
  final t = DateTime.parse(instante).toLocal();
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return 'Recién';
  if (d.inMinutes < 60) return 'Hace ${d.inMinutes} ${d.inMinutes == 1 ? 'minuto' : 'minutos'}';
  if (d.inHours < 24) return 'Hace ${d.inHours} ${d.inHours == 1 ? 'hora' : 'horas'}';
  if (d.inDays < 7) return 'Hace ${d.inDays} ${d.inDays == 1 ? 'día' : 'días'}';
  return largaMayus(iso(t));
}

/// "Bs 1.500" (sin centavos si son cero), "Bs 1.500,50".
String bs(num n) {
  final entero = n == n.roundToDouble();
  return 'Bs ${NumberFormat(entero ? '#,##0' : '#,##0.00', 'es').format(n)}';
}

/// 1.5 → "1,5"; 2 → "2"
String dias(num n) => n == n.roundToDouble() ? n.toInt().toString() : n.toStringAsFixed(1).replaceAll('.', ',');

/// "8h 50m"
String horasTexto(num h) {
  final m = (h * 60).round();
  return '${m ~/ 60}h ${(m % 60).toString().padLeft(2, '0')}m';
}

/// Minutos desde medianoche de "08:40".
int minutosDe(String hhmm) {
  final p = hhmm.split(':');
  return (int.tryParse(p[0]) ?? 0) * 60 + (p.length > 1 ? int.tryParse(p[1]) ?? 0 : 0);
}

/// 520 → "08:40"
String horaDeMinutos(int m) => '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';

/// "Hoy", "Mañana", "jue 9 oct".
String cuandoDia(DateTime d, DateTime hoy) {
  final dif = DateTime(d.year, d.month, d.day).difference(DateTime(hoy.year, hoy.month, hoy.day)).inDays;
  if (dif == 0) return 'Hoy';
  if (dif == 1) return 'Mañana';
  if (dif == -1) return 'Ayer';
  return diaCorto(iso(d));
}

/// Dias habiles entre dos fechas, ambas incluidas; -1 si el rango no sirve.
/// La empresa trabaja de lunes a sabado, asi que solo se resta el domingo. Si la
/// API dio los dias que no se trabajan (`GET /permisos/dias-habiles`: domingos,
/// libres del horario y feriados), se restan esos, que es lo que cuenta la API.
int habiles(String desde, String hasta, {Set<String>? noLaborables}) {
  final a = deIso(desde);
  final b = deIso(hasta);
  if (b.isBefore(a)) return -1;
  var n = 0;
  for (var d = a; !d.isAfter(b); d = d.add(const Duration(days: 1))) {
    final libre = noLaborables != null ? noLaborables.contains(iso(d)) : d.weekday == DateTime.sunday;
    if (!libre) n++;
  }
  return n;
}

bool esFinDeSemana(DateTime d) => d.weekday == DateTime.saturday || d.weekday == DateTime.sunday;
bool esDomingo(DateTime d) => d.weekday == DateTime.sunday;

/// "en 8 días", "mañana", "hoy"
String enDias(int n) => n == 0 ? 'hoy' : (n == 1 ? 'mañana' : 'en $n días');
