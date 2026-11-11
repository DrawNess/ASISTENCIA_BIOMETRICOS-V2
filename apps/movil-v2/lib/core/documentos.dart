import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import 'data/api.dart';
import 'data/modelos.dart';
import 'data/sesion.dart';
import 'uso.dart';
import 'widgets/widgets.dart';

/// Baja un documento de una solicitud al celular (ADR-109): 'hoja_permiso', 'hoja_firmada',
/// 'carta_adelanto' o 'carta_firmada'. La API revisa con la sesión de la app que lo pueda ver
/// y da un enlace de 5 minutos; el navegador lo descarga sin pedir que vuelva a entrar.
Future<void> descargarDocumento(BuildContext context, WidgetRef ref, String documento, int id) async {
  final api = ref.read(apiProvider);
  try {
    final j = await api.post<Json>('/hojas/enlace', {'documento': documento, 'id': id});
    final ruta = texto(j['ruta']);
    if (ruta == null) throw Exception('El servidor no dio el enlace');
    // En /movil (la web instalable del iPhone) va en la misma pestaña: el archivo se descarga y la app queda.
    final ok = await launchUrl(Uri.parse('${api.servidor}/api/v1$ruta'), mode: LaunchMode.externalApplication, webOnlyWindowName: '_self');
    ref.read(usoProvider).accion('solicitud.descargar', detalle: documento);
    if (context.mounted) mostrarToast(context, ok ? 'Descargando ${texto(j['nombre']) ?? 'el documento'}' : 'No se pudo abrir la descarga');
  } catch (e) {
    if (context.mounted) mostrarToast(context, describirError(e));
  }
}
