import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'fechas.dart';
import 'modelos.dart';
import 'sesion.dart';

/// Lo que va en los numeritos: avisos sin leer, permisos por aprobar y marcas de afuera por revisar.
class ResumenAvisos {
  const ResumenAvisos({this.noLeidas = 0, this.bandeja = 0, this.marcasPorRevisar = 0});
  final int noLeidas;
  final int bandeja;
  final int marcasPorRevisar;
}

/// Se vuelve a pedir cada minuto mientras la app esta abierta (sin push todavia).
final resumenAvisosProvider = FutureProvider<ResumenAvisos>((ref) async {
  final api = ref.watch(apiProvider);
  final u = ref.watch(usuarioProvider);
  if (u == null) return const ResumenAvisos();
  final t = Timer(const Duration(seconds: 60), ref.invalidateSelf);
  ref.onDispose(t.cancel);
  final r = await api.get<Json>('/notificaciones/resumen');
  var marcas = 0;
  if (u.revisaMarcasFuera) {
    try {
      marcas = entero((await api.get<Json>('/marcas-fuera/resumen'))['porRevisar']);
    } catch (_) {}
  }
  return ResumenAvisos(noLeidas: entero(r['noLeidas']), bandeja: entero(r['bandeja']), marcasPorRevisar: marcas);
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

/// El celular de esta sesión: si puede marcar fuera de la oficina (ADR-066).
final celularProvider = FutureProvider<EstadoCelular>((ref) async {
  return EstadoCelular.desde(await ref.watch(apiProvider).get<Json>('/celulares/mio'));
});

final misPermisosProvider = FutureProvider<List<Permiso>>((ref) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/permisos/mios');
  return lista(r).map(Permiso.desde).toList();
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

/// La asistencia de un mes (YYYY-MM).
final asistenciaMesProvider = FutureProvider.family<MiAsistencia, String>((ref, mes) async {
  final desde = deIso('$mes-01');
  final hasta = DateTime(desde.year, desde.month + 1, 0);
  final r = await ref.watch(apiProvider).get<Json>('/mi-asistencia', query: {'desde': iso(desde), 'hasta': iso(hasta)});
  return MiAsistencia.desde(r);
});

/// Las marcas de afuera de un mes (YYYY-MM).
final misMarcasFueraProvider = FutureProvider.family<List<MarcaFuera>, String>((ref, mes) async {
  final r = await ref.watch(apiProvider).get<List<dynamic>>('/marcas-fuera/mias', query: {'mes': mes});
  return lista(r).map(MarcaFuera.desde).toList();
});

/// Vuelve a pedir lo que cambia al marcar, pedir o aprobar algo.
void refrescarTodo(WidgetRef ref) {
  ref.invalidate(resumenAvisosProvider);
  ref.invalidate(misPermisosProvider);
  ref.invalidate(mioDineroProvider);
  ref.invalidate(asistenciaMesProvider);
  ref.invalidate(misMarcasFueraProvider);
  ref.invalidate(celularProvider);
  ref.invalidate(vacacionesProvider);
}
