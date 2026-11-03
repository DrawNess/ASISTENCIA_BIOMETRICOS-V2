import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/widgets/widgets.dart';

/// La carta del anticipo o préstamo (ADR-102): la de la web, en el navegador,
/// lista para imprimir o guardar en PDF. Si el navegador no tiene la sesión,
/// pide entrar y vuelve a la carta.
Future<void> descargarCarta(BuildContext context, WidgetRef ref, int id) async {
  final api = ref.read(apiProvider);
  final ok = await launchUrl(Uri.parse('${api.servidor}/permisos/adelantos/$id?imprimir=carta'), mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) mostrarToast(context, 'No se pudo abrir la carta');
}

/// Sube la carta firmada (ADR-102): el PDF escaneado, o una foto de la cámara o
/// de la galería, achicada para que pese poco. Devuelve si se subió.
Future<bool> subirCarta(BuildContext context, WidgetRef ref, int id) async {
  final origen = await mostrarHoja<String>(
    context,
    titulo: 'Carta firmada',
    desplazable: false,
    constructor: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text(
          'Sube la carta firmada en PDF (escaneada con el celular), o saca una foto de la carta entera, con buena luz y que se lea la firma.',
          style: TextStyle(fontSize: 13.5, color: AppColors.ink2),
        ),
        const SizedBox(height: 14),
        Boton('Elegir el PDF', primario: true, icono: const Icon(Icons.picture_as_pdf_outlined), alTocar: () => Navigator.pop(ctx, 'pdf')),
        const SizedBox(height: 8),
        Boton('Sacar una foto', icono: const Icon(Icons.photo_camera_outlined), alTocar: () => Navigator.pop(ctx, 'camara')),
        const SizedBox(height: 8),
        Boton('Elegir de la galería', icono: const Icon(Icons.photo_library_outlined), alTocar: () => Navigator.pop(ctx, 'galeria')),
      ],
    ),
  );
  if (origen == null) return false;
  try {
    late final List<int> bytes;
    late final String mime;
    late final String nombre;
    if (origen == 'pdf') {
      final f = await FilePicker.pickFile(type: FileType.custom, allowedExtensions: const ['pdf']);
      if (f == null) return false;
      bytes = await f.readAsBytes();
      mime = 'application/pdf';
      nombre = f.name;
    } else {
      final x = await ImagePicker().pickImage(source: origen == 'camara' ? ImageSource.camera : ImageSource.gallery, maxWidth: 1800, maxHeight: 1800, imageQuality: 82);
      if (x == null) return false;
      bytes = await x.readAsBytes();
      mime = x.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      nombre = x.name;
    }
    if (bytes.length > 5 * 1024 * 1024) {
      if (context.mounted) mostrarToast(context, 'La carta puede pesar hasta 5 MB: escanéala otra vez con menos calidad.');
      return false;
    }
    await ref.read(apiProvider).put('/adelantos/$id/carta', {'mime': mime, 'base64': base64Encode(bytes), 'nombre': nombre});
    ref.read(usoProvider).accion('solicitud.carta_firmada', detalle: 'adelanto');
    refrescarTodo(ref);
    if (context.mounted) mostrarToast(context, 'Carta enviada: RR.HH. ya lo puede aprobar');
    return true;
  } catch (e) {
    if (context.mounted) mostrarToast(context, describirError(e));
    return false;
  }
}
