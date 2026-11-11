import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/uso.dart';
import '../../core/widgets/widgets.dart';

/// Envía la hoja firmada de un permiso (ADR-100): una foto de la cámara o de la galería,
/// achicada para que pese poco, o el PDF escaneado, como en la web (ADR-109).
/// Devuelve si se envió.
Future<bool> enviarHojaFirmada(BuildContext context, WidgetRef ref, int id) async {
  final origen = await mostrarHoja<String>(
    context,
    titulo: 'Hoja firmada',
    desplazable: false,
    constructor: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text(
          'Saca una foto de la hoja entera, con buena luz y que se lean las firmas, o sube el PDF si la escaneaste.',
          style: TextStyle(fontSize: 13.5, color: AppColors.ink2),
        ),
        const SizedBox(height: 14),
        Boton('Sacar una foto', primario: true, icono: const Icon(Icons.photo_camera_outlined), alTocar: () => Navigator.pop(ctx, 'camara')),
        const SizedBox(height: 8),
        Boton('Elegir de la galería', icono: const Icon(Icons.photo_library_outlined), alTocar: () => Navigator.pop(ctx, 'galeria')),
        const SizedBox(height: 8),
        Boton('Elegir el PDF', icono: const Icon(Icons.picture_as_pdf_outlined), alTocar: () => Navigator.pop(ctx, 'pdf')),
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
      final x = await ImagePicker().pickImage(source: origen == 'camara' ? ImageSource.camera : ImageSource.gallery, maxWidth: 1600, maxHeight: 1600, imageQuality: 80);
      if (x == null) return false;
      bytes = await x.readAsBytes();
      mime = x.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      nombre = x.name;
    }
    if (bytes.length > 5 * 1024 * 1024) {
      if (context.mounted) mostrarToast(context, 'La hoja puede pesar hasta 5 MB: escanéala otra vez con menos calidad.');
      return false;
    }
    await ref.read(apiProvider).put('/permisos/$id/hoja-firmada', {'mime': mime, 'base64': base64Encode(bytes), 'nombre': nombre});
    ref.read(usoProvider).accion('solicitud.hoja_firmada', detalle: 'permiso');
    refrescarTodo(ref);
    if (context.mounted) mostrarToast(context, 'Hoja enviada: RR.HH. ya la puede registrar');
    return true;
  } catch (e) {
    if (context.mounted) mostrarToast(context, describirError(e));
    return false;
  }
}
