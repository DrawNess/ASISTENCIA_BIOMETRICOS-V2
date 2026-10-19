import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:timezone/data/latest.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import 'data/modelos.dart';
import 'data/repos.dart';
import 'preferencias.dart';
import 'utils/fechas.dart';

/// Recordatorios locales (seccion 10): marcar entrada 5 minutos antes del
/// turno y marcar salida a la hora de salida si no se marco. Se programan con
/// la semana de /mi-asistencia cada vez que se abre Inicio o cambia la
/// preferencia. Son avisos del propio celular, en la zona de la empresa
/// (America/La_Paz). Los avisos de la API que llegan por push con la app
/// abierta tambien se muestran desde aca (`mostrarAviso`, ADR-077).
final _plugin = FlutterLocalNotificationsPlugin();

/// Al tocar una notificacion (un aviso de la API en primer plano): la ruta de la app.
void Function(String? ruta)? alTocarAviso;

/// El canal de los avisos de la API; Firebase usa el mismo id con la app cerrada.
const _canalAvisos = AndroidNotificationChannel('avisos', 'Avisos', description: 'Anuncios, permisos, tareas y lo que llega de la empresa', importance: Importance.high);
bool _listo = false;

Future<bool> _iniciar() async {
  if (_listo) return true;
  if (kIsWeb) return false;
  try {
    tzdata.initializeTimeZones();
    tz.setLocalLocation(tz.getLocation('America/La_Paz'));
    await _plugin.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
      ),
      onDidReceiveNotificationResponse: (r) => alTocarAviso?.call(r.payload),
    );
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await android?.createNotificationChannel(_canalAvisos);
    await android?.requestNotificationsPermission();
    await _plugin.resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()?.requestPermissions(alert: true, sound: true);
    _listo = true;
    return true;
  } catch (_) {
    return false;
  }
}

const _detalles = NotificationDetails(
  android: AndroidNotificationDetails(
    'marcar',
    'Recordatorios de marcar',
    channelDescription: 'Entrada y salida',
    importance: Importance.high,
    priority: Priority.high,
  ),
  iOS: DarwinNotificationDetails(),
);

/// Programa los proximos 7 dias segun el turno de cada dia y las preferencias.
Future<void> programarRecordatorios(WidgetRef ref) async {
  final prefs = ref.read(preferenciasProvider);
  if (!await _iniciar()) return;
  await _plugin.cancelAll();
  if (!prefs.recordarEntrada && !prefs.recordarSalida) return;
  final semana = await ref.read(semanaProvider.future).catchError((_) => <DiaAsistencia>[]);
  final ahora = tz.TZDateTime.now(tz.local);
  var id = 1;
  for (final d in semana) {
    if (d.libre) continue;
    final fecha = deIso(d.fecha);
    final entrada = d.entradaEsperada;
    final salida = d.salidaEsperada;
    if (prefs.recordarEntrada && entrada != null && d.llegada == null) {
      final m = minutosDe(entrada) - 5;
      final t = tz.TZDateTime(tz.local, fecha.year, fecha.month, fecha.day, m ~/ 60, m % 60);
      if (t.isAfter(ahora)) await _programar(id++, t, 'Marca tu entrada', 'Tu turno empieza a las $entrada.');
    }
    if (prefs.recordarSalida && salida != null && d.salida == null) {
      final m = minutosDe(salida);
      final t = tz.TZDateTime(tz.local, fecha.year, fecha.month, fecha.day, m ~/ 60, m % 60);
      if (t.isAfter(ahora)) await _programar(id++, t, 'Marca tu salida', 'Son las $salida: no olvides marcar.');
    }
  }
}

/// Muestra un aviso de la API que llego por push con la app abierta (ADR-077).
Future<void> mostrarAviso(String titulo, String cuerpo, {String? ruta}) async {
  if (!await _iniciar()) return;
  try {
    const detalles = NotificationDetails(
      android: AndroidNotificationDetails('avisos', 'Avisos', channelDescription: 'Anuncios, permisos, tareas y lo que llega de la empresa', importance: Importance.high, priority: Priority.high),
      iOS: DarwinNotificationDetails(),
    );
    // Un id distinto por aviso, lejos de los de los recordatorios (1..n).
    await _plugin.show(1000 + DateTime.now().millisecondsSinceEpoch ~/ 1000 % 1000000, titulo, cuerpo, detalles, payload: ruta);
  } catch (_) {}
}

Future<void> _programar(int id, tz.TZDateTime cuando, String titulo, String cuerpo) async {
  try {
    await _plugin.zonedSchedule(id, titulo, cuerpo, cuando, _detalles, androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle);
  } catch (_) {}
}
