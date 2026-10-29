import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../utils/fechas.dart';
import 'modelos.dart';
import 'sesion.dart';

/// Lo que la app lee de la API, un provider por bloque (docs/30_API_APP_MOVIL.md).
/// Todo sale de endpoints que ya existen; lo que no existe no se muestra.

/// Los numeritos: avisos sin leer y lo que espera mi aprobación. Se vuelve a pedir cada minuto.
class ResumenAvisos {
  const ResumenAvisos({this.noLeidas = 0, this.bandeja = 0});
  final int noLeidas;

  /// Lo que se aprueba desde la app: permisos, vacaciones, anticipos y préstamos
  /// (las horas extra se aprueban en la web).
  final int bandeja;
}

final resumenAvisosProvider = FutureProvider<ResumenAvisos>((ref) async {
  final api = ref.watch(apiProvider);
  if (ref.watch(usuarioProvider) == null) return const ResumenAvisos();
  final t = Timer(const Duration(seconds: 60), ref.invalidateSelf);
  ref.onDispose(t.cancel);
  final r = await api.get<Json>('/notificaciones/resumen');
  final porTipo = mapa(r['porTipo']);
  final enApp = porTipo == null ? entero(r['bandeja']) : entero(porTipo['permisos']) + entero(porTipo['adelantos']);
  return ResumenAvisos(noLeidas: entero(r['noLeidas']), bandeja: enApp);
});

/// "Hoy" en la zona de la empresa (no el reloj del celular) y lo próximo de la agenda.
final resumenAgendaProvider = FutureProvider<Json>((ref) => ref.watch(apiProvider).get<Json>('/agenda/resumen'));

final hoyProvider = FutureProvider<String>((ref) async {
  try {
    return texto((await ref.watch(resumenAgendaProvider.future))['hoy']) ?? iso(DateTime.now());
  } catch (_) {
    return iso(DateTime.now());
  }
});

/// Qué avisos manda la API al celular: los interruptores de Configuración (ADR-092).
final avisosPushProvider = FutureProvider<AvisosPush>((ref) async {
  return AvisosPush.desde(await ref.watch(apiProvider).get<Json>('/notificaciones/avisos'));
});

/// El celular de esta sesión: si puede marcar desde aquí.
final celularProvider = FutureProvider<EstadoCelular>((ref) async {
  return EstadoCelular.desde(await ref.watch(apiProvider).get<Json>('/celulares/mio'));
});

/// La asistencia de un mes (YYYY-MM).
final asistenciaMesProvider = FutureProvider.family<MiAsistencia, String>((ref, mes) async {
  final desde = deIso('$mes-01');
  final hasta = DateTime(desde.year, desde.month + 1, 0);
  final r = await ref.watch(apiProvider).get<Json>('/mi-asistencia', query: {'desde': iso(desde), 'hasta': iso(hasta)});
  return MiAsistencia.desde(r);
});

/// Mi semana: de hoy a hoy + 6 (como la web).
final semanaProvider = FutureProvider<List<DiaAsistencia>>((ref) async {
  final hoy = deIso(await ref.watch(hoyProvider.future));
  final r = await ref
      .watch(apiProvider)
      .get<Json>('/mi-asistencia', query: {'desde': iso(hoy), 'hasta': iso(hoy.add(const Duration(days: 6)))});
  return MiAsistencia.desde(r).dias;
});

/// Las marcas de hoy, con su origen (para la hoja de marcar).
final marcasDeHoyProvider = FutureProvider<List<MarcaDelDia>>((ref) async {
  final hoy = await ref.watch(hoyProvider.future);
  final r = await ref.watch(apiProvider).get<Json>('/mi-asistencia/dia', query: {'fecha': hoy});
  return lista(r['marcas']).map(MarcaDelDia.desde).toList();
});

/// Mi día de hoy, del mes en curso.
class MiDia {
  MiDia({required this.hoy, required this.dia, required this.resumen, required this.vinculado});
  final String hoy;
  final DiaAsistencia? dia;
  final ResumenAsistencia? resumen;
  final bool vinculado;

  bool get laborable => dia != null && !dia!.libre;
  String? get llegada => dia?.llegada;
  int get retraso => dia?.retrasoMin ?? 0;
  String? get entradaEsperada => dia?.entradaEsperada;
  String? get salidaEsperada => dia?.salidaEsperada;

  /// Lo que va en el círculo de la historia: si cambia, la historia vuelve a estar "sin ver".
  String get firma => '$hoy|${llegada ?? '-'}|$retraso';
}

final miDiaProvider = FutureProvider<MiDia>((ref) async {
  final hoy = await ref.watch(hoyProvider.future);
  final mes = await ref.watch(asistenciaMesProvider(hoy.substring(0, 7)).future);
  return MiDia(hoy: hoy, dia: mes.dia(hoy), resumen: mes.resumen, vinculado: mes.vinculado);
});

final misPermisosProvider = FutureProvider<List<Permiso>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/permisos/mios');
  return lista(r).map(Permiso.desde).toList();
});

/// Mis pedidos de horas extra (ADR-070), del mas nuevo al mas viejo.
final misHorasExtraProvider = FutureProvider<List<HoraExtra>>((ref) async {
  final u = ref.watch(usuarioProvider);
  if (u == null || !u.tiene('horas_extra.pedir')) return const <HoraExtra>[];
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/horas-extra/mias');
  return lista(r).map(HoraExtra.desde).toList();
});

/// Los dias de un mes (YYYY-MM) con horas de mas, y lo que se puede pedir de cada uno.
final diasHorasExtraProvider = FutureProvider.family<MesHorasExtra, String>((ref, mes) async {
  return MesHorasExtra.desde(await ref.watch(apiProvider).get<Json>('/horas-extra/dias', query: {'mes': mes}));
});

final mioDineroProvider = FutureProvider<MioDinero>((ref) async {
  return MioDinero.desde(await ref.watch(apiProvider).get<Json>('/adelantos/mio'));
});

final vacacionesProvider = FutureProvider<Vacaciones>((ref) async {
  return Vacaciones.desde(await ref.watch(apiProvider).get<Json>('/vacaciones/mias'));
});

final miFichaProvider = FutureProvider<MiFicha>((ref) async {
  return MiFicha.desde(await ref.watch(apiProvider).get<Json>('/mi-ficha'));
});

final cadenaProvider = FutureProvider<Cadena>((ref) async {
  return Cadena.desde(await ref.watch(apiProvider).get<Json>('/permisos/cadena'));
});

/// La bandeja del jefe o de RR.HH.: permisos y, si aprueba anticipos, los anticipos pedidos.
/// Se pide aunque no sea jefe: quien coordina una sede da visto buenos (ADR-097).
final bandejaProvider = FutureProvider<({List<Permiso> permisos, List<Adelanto> adelantos})>((ref) async {
  final u = ref.watch(usuarioProvider);
  final api = ref.watch(apiProvider);
  if (u == null) return (permisos: const <Permiso>[], adelantos: const <Adelanto>[]);
  final permisos = lista(await api.get<List<dynamic>>('/permisos/bandeja')).map(Permiso.desde).toList();
  var adelantos = const <Adelanto>[];
  if (u.tiene('adelantos.aprobar')) {
    try {
      adelantos = lista(
        await api.get<List<dynamic>>('/adelantos', query: {'estado': 'solicitado'}),
      ).map(Adelanto.desde).where((a) => a.empleadoId != u.empleadoId).toList();
    } catch (_) {}
  }
  return (permisos: permisos, adelantos: adelantos);
});

final tareasProvider = FutureProvider<List<Tarea>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/tareas/mias', query: {'estado': 'pendiente'});
  return lista(r).map(Tarea.desde).toList();
});

/// Próximas celebraciones de 60 días: cumpleaños, aniversarios en la empresa, bienvenidas
/// (quien entró hace poco) y feriados, como en el Inicio de la web.
final celebracionesProvider = FutureProvider<List<ItemAgenda>>((ref) async {
  final hoy = deIso(await ref.watch(hoyProvider.future));
  final r = await ref
      .watch(apiProvider)
      .get<List<dynamic>>('/agenda/celebraciones', query: {'desde': iso(hoy), 'hasta': iso(hoy.add(const Duration(days: 60)))});
  final items = lista(r).map(ItemAgenda.desde).toList()..sort((a, b) => a.dia.compareTo(b.dia));
  return items;
});

/// La tarjeta de equipo del Inicio (brief 7.13): los numeros de hoy de mi equipo (jefe) o de toda la empresa (RR.HH.).
final equipoHoyProvider = FutureProvider<EquipoHoy?>((ref) async {
  final u = ref.watch(usuarioProvider);
  if (u == null || !u.veEquipo) return null;
  final hoy = await ref.watch(hoyProvider.future);
  return EquipoHoy.desde(await ref.watch(apiProvider).get<Json>('/equipo/hoy', query: {'dia': hoy}));
});

/// Un dia del equipo, persona por persona (En vivo y Por dia). Hoy se vuelve a pedir cada minuto.
final equipoAsistenciaProvider = FutureProvider.family<AsistenciaEquipo, String>((ref, fecha) async {
  final hoy = await ref.watch(hoyProvider.future);
  if (fecha == hoy) {
    final t = Timer(const Duration(seconds: 60), ref.invalidateSelf);
    ref.onDispose(t.cancel);
  }
  return AsistenciaEquipo.desde(await ref.watch(apiProvider).get<Json>('/equipo/asistencia', query: {'fecha': fecha}));
});

/// La semana del equipo que contiene `desde`: la llegada de cada persona por dia.
final equipoSemanaProvider = FutureProvider.family<SemanaEquipo, String>((ref, desde) async {
  return SemanaEquipo.desde(await ref.watch(apiProvider).get<Json>('/equipo/semana', query: {'desde': desde}));
});

final documentosProvider = FutureProvider<List<Documento>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/documentos');
  return lista(r).map(Documento.desde).toList();
});

final notificacionesProvider = FutureProvider<List<Notificacion>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/notificaciones');
  return lista(r).map(Notificacion.desde).toList();
});

/// La agenda de un mes (YYYY-MM): lo mío, más cumpleaños y, si soy jefe, ausencias de mi gente.
final agendaMesProvider = FutureProvider.family<List<ItemAgenda>, String>((ref, mes) async {
  final api = ref.watch(apiProvider);
  final u = ref.watch(usuarioProvider);
  final desde = deIso('$mes-01');
  final hasta = DateTime(desde.year, desde.month + 1, 0);
  final q = {'desde': iso(desde), 'hasta': iso(hasta)};
  final partes = await Future.wait([
    api.get<List<dynamic>>('/agenda', query: q),
    api.get<List<dynamic>>('/agenda/cumpleanos', query: q).catchError((_) => <dynamic>[]),
    if (u != null && (u.tiene('agenda.equipo') || u.tiene('agenda.todos')))
      api.get<List<dynamic>>('/agenda/ausencias', query: q).catchError((_) => <dynamic>[]),
  ]);
  final vistos = <String>{};
  final items = <ItemAgenda>[];
  for (final p in partes) {
    for (final j in lista(p)) {
      final it = ItemAgenda.desde(j);
      if (vistos.add(it.id)) items.add(it);
    }
  }
  items.sort((a, b) => a.dia.compareTo(b.dia));
  return items;
});

/// Vuelve a pedir lo que cambia al marcar, pedir o aprobar algo.
void refrescarTodo(WidgetRef ref) {
  ref.invalidate(resumenAvisosProvider);
  ref.invalidate(resumenAgendaProvider);
  ref.invalidate(misPermisosProvider);
  ref.invalidate(misHorasExtraProvider);
  ref.invalidate(diasHorasExtraProvider);
  ref.invalidate(mioDineroProvider);
  ref.invalidate(asistenciaMesProvider);
  ref.invalidate(semanaProvider);
  ref.invalidate(marcasDeHoyProvider);
  ref.invalidate(celularProvider);
  ref.invalidate(vacacionesProvider);
  ref.invalidate(bandejaProvider);
  ref.invalidate(tareasProvider);
  ref.invalidate(agendaMesProvider);
  ref.invalidate(equipoHoyProvider);
  ref.invalidate(equipoAsistenciaProvider);
  ref.invalidate(equipoSemanaProvider);
}
