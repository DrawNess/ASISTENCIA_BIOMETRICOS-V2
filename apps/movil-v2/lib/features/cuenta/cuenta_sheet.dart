import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../app/theme.dart';
import '../../core/data/api.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/widgets/widgets.dart';

/// "Mi cuenta" (seccion 7.11): foto de 64 con boton de camara, nombre, cargo y
/// codigo; la lista de accesos; Cerrar sesion en rojo y la version al pie.
Future<void> mostrarCuenta(BuildContext context, WidgetRef ref) {
  return mostrarHoja<void>(context, titulo: 'Mi cuenta', constructor: (ctx) => _Cuenta(ref: ref));
}

class _Cuenta extends ConsumerWidget {
  const _Cuenta({required this.ref});
  final WidgetRef ref;

  @override
  Widget build(BuildContext context, WidgetRef r) {
    final api = r.watch(apiProvider);
    final u = r.watch(usuarioProvider);
    final ficha = r.watch(miFichaProvider).value;
    final cel = r.watch(celularProvider).value;
    final nombre = ficha?.nombre ?? u?.nombre ?? '';
    final cargo = ficha?.cargo;
    final codigo = ficha?.pin.padLeft(4, '0');
    void ir(String ruta) {
      Navigator.of(context).pop();
      context.push(ruta);
    }

    final items = <(IconData, String, String, VoidCallback)>[
      (Icons.person_outline_rounded, 'Ver mi perfil', 'Asistencia, documentos y datos', () => ir('/perfil')),
      (Icons.badge_outlined, 'Datos personales', 'Correo, celular y contacto de emergencia', () => ir('/config#datos')),
      (Icons.notifications_none_rounded, 'Notificaciones', 'Recordatorios de marcación', () => ir('/config#notificaciones')),
      (Icons.fingerprint_rounded, 'Seguridad', 'Huella y contraseña', () => ir('/config#seguridad')),
      (Icons.phone_android_rounded, 'Dispositivo registrado', '${cel?.nombre ?? 'Este celular'} · ${cel?.estadoTexto ?? ''}', () => ir('/config#asistencia')),
      (Icons.receipt_long_outlined, 'Documentos', 'Reglamento, políticas y formularios', () => ir('/perfil?tab=doc')),
      (Icons.settings_outlined, 'Configuración', 'Tema, tamaño de letra y preferencias', () => ir('/config')),
      (Icons.help_outline_rounded, 'Ayuda y soporte', 'Escribe a sistemas@gemmatex.com.bo', () => mostrarToast(context, 'Escribe a sistemas@gemmatex.com.bo')),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Semantics(
              button: true,
              label: 'Cambiar foto',
              child: InkWell(
                onTap: () => cambiarFoto(context, ref),
                customBorder: const CircleBorder(),
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    InitialsAvatar(nombre, tam: 64, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
                    Positioned(
                      right: -2,
                      bottom: -2,
                      child: Container(
                        width: 26,
                        height: 26,
                        decoration: BoxDecoration(color: AppColors.blue, shape: BoxShape.circle, border: Border.all(color: AppColors.surface, width: 2)),
                        child: const Icon(Icons.photo_camera_outlined, size: 14, color: Colors.white),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(nombre, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900), maxLines: 1, overflow: TextOverflow.ellipsis),
                  Text([?cargo, if (codigo != null) 'Código $codigo'].join(' · '), style: AppText.secundario, maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 4),
                  Enlace('Cambiar foto de perfil', alTocar: () => cambiarFoto(context, ref)),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Container(
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (var i = 0; i < items.length; i++)
                _Fila(icono: items[i].$1, titulo: items[i].$2, sub: items[i].$3, alTocar: items[i].$4, primera: i == 0),
              _Fila(
                icono: Icons.logout_rounded,
                titulo: 'Cerrar sesión',
                salir: true,
                alTocar: () async {
                  Navigator.of(context).pop();
                  await ref.read(sesionProvider.notifier).salir();
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        FutureBuilder(
          future: PackageInfo.fromPlatform(),
          builder: (_, s) => Text(
            'Gemmatex Asistencia · versión ${s.data?.version ?? ''}',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.faint),
          ),
        ),
      ],
    );
  }
}

class _Fila extends StatelessWidget {
  const _Fila({required this.icono, required this.titulo, this.sub, required this.alTocar, this.primera = false, this.salir = false});
  final IconData icono;
  final String titulo;
  final String? sub;
  final VoidCallback alTocar;
  final bool primera;
  final bool salir;
  @override
  Widget build(BuildContext context) {
    final rojo = const Color(0xFFC62828);
    return InkWell(
      onTap: alTocar,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(border: primera ? null : const Border(top: BorderSide(color: AppColors.line))),
        child: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(color: salir ? const Color(0xFFFDECEC) : AppColors.soft, borderRadius: BorderRadius.circular(10)),
              child: Icon(icono, size: 20, color: salir ? rojo : AppColors.ink2),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(titulo, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: salir ? rojo : AppColors.ink)),
                  if (sub != null) Text(sub!, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute), maxLines: 1, overflow: TextOverflow.ellipsis),
                ],
              ),
            ),
            if (!salir) const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.faint),
          ],
        ),
      ),
    );
  }
}

/// Elige una foto (camara o galeria), la achica y la sube (PUT /mi-ficha/foto).
Future<void> cambiarFoto(BuildContext context, WidgetRef ref) async {
  // La foto que vino del ERP se cambia alla (canal de personas, 2026-11-21).
  if (ref.read(miFichaProvider).value?.bloqueado('foto') ?? false) {
    mostrarToast(context, 'Tu foto viene del ERP: pídele a RR.HH. que la cambie allá');
    return;
  }
  final fuente = await mostrarHoja<ImageSource>(
    context,
    titulo: 'Foto de perfil',
    constructor: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Boton('Tomar una foto', primario: true, alto: 48, ancho: double.infinity, icono: const Icon(Icons.photo_camera_outlined), alTocar: () => Navigator.of(ctx).pop(ImageSource.camera)),
        const SizedBox(height: 8),
        Boton('Elegir de la galería', alto: 48, ancho: double.infinity, icono: const Icon(Icons.image_outlined), alTocar: () => Navigator.of(ctx).pop(ImageSource.gallery)),
        const SizedBox(height: 8),
        Boton(
          'Quitar la foto',
          alto: 48,
          ancho: double.infinity,
          color: const Color(0xFFFDECEC),
          colorTexto: const Color(0xFFC62828),
          alTocar: () async {
            Navigator.of(ctx).pop();
            try {
              await ref.read(apiProvider).delete('/mi-ficha/foto');
              ref.invalidate(miFichaProvider);
              if (context.mounted) mostrarToast(context, 'Foto quitada');
            } catch (e) {
              if (context.mounted) mostrarToast(context, describirError(e));
            }
          },
        ),
      ],
    ),
  );
  if (fuente == null) return;
  try {
    final x = await ImagePicker().pickImage(source: fuente, maxWidth: 512, maxHeight: 512, imageQuality: 82, preferredCameraDevice: CameraDevice.front);
    if (x == null) return;
    final b = await x.readAsBytes();
    await ref.read(apiProvider).put('/mi-ficha/foto', {'mime': 'image/jpeg', 'base64': base64Encode(b)});
    ref.invalidate(miFichaProvider);
    if (context.mounted) mostrarToast(context, 'Foto de perfil actualizada');
  } catch (e) {
    if (context.mounted) mostrarToast(context, describirError(e));
  }
}
