import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../app/tema.dart';
import '../../core/datos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

final _versionProvider = FutureProvider<String>((ref) async {
  final i = await PackageInfo.fromPlatform();
  return '${i.version} (${i.buildNumber})';
});

/// Todo lo demás: anuncios, avisos, perfil, vacaciones, la gente a cargo y salir.
class MasPage extends ConsumerWidget {
  const MasPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final u = ref.watch(usuarioProvider);
    if (u == null) return const Scaffold(body: Cargando());
    final r = ref.watch(resumenAvisosProvider).value;
    final servidor = ref.watch(sesionProvider.select((s) => s.servidor));
    Widget item(IconData i, String t, String ruta, {String? sub, int contador = 0, bool push = true}) => ListTile(
      leading: Icon(i, color: Gx.primario),
      title: Text(t),
      subtitle: sub == null ? null : Text(sub),
      trailing: contador > 0 ? Badge(label: Text('$contador')) : const Icon(Icons.chevron_right_rounded),
      onTap: () => push ? context.push(ruta) : context.go(ruta),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Más')),
      body: ListView(
        children: [
          ListTile(
            contentPadding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            leading: Avatar(nombre: u.nombre, tam: 46),
            title: Text(
              u.nombre,
              style: const TextStyle(fontWeight: FontWeight.w800, color: Gx.navy),
            ),
            subtitle: Text(u.email),
            onTap: () => context.push('/mas/perfil'),
          ),
          const Divider(),
          item(Icons.notifications_none_rounded, 'Avisos', '/avisos', contador: r?.noLeidas ?? 0),
          item(Icons.campaign_outlined, 'Anuncios', '/mas/anuncios'),
          if (u.empleadoId != null)
            item(Icons.beach_access_outlined, 'Mis vacaciones', '/mas/vacaciones', sub: 'Saldo y kardex'),
          item(Icons.badge_outlined, 'Mi perfil', '/mas/perfil', sub: 'Datos, foto, contacto y sueldo'),
          if (u.revisaMarcasFuera) ...[
            const Divider(),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 12, 16, 4),
              child: Text(
                'Mi gente',
                style: TextStyle(fontWeight: FontWeight.w700, color: Gx.apagado),
              ),
            ),
            item(
              Icons.location_on_outlined,
              'Marcas de afuera',
              '/mas/equipo',
              sub: 'Revisar las marcas hechas desde el celular',
              contador: r?.marcasPorRevisar ?? 0,
            ),
            if (u.tiene('marcas.fuera.revisar'))
              item(Icons.phone_android_rounded, 'Celulares', '/mas/celulares', sub: 'Aprobar cambios de celular'),
          ],
          const Divider(),
          item(Icons.password_rounded, 'Cambiar la contraseña', '/mas/clave'),
          ListTile(
            leading: const Icon(Icons.logout_rounded, color: Gx.peligro),
            title: const Text('Cerrar sesión', style: TextStyle(color: Gx.peligro)),
            onTap: () async {
              if (await confirmar(
                context,
                titulo: 'Cerrar sesión',
                texto: 'Vas a tener que entrar de nuevo con tu contraseña.',
                boton: 'Salir',
              )) {
                await ref.read(sesionProvider.notifier).salir();
              }
            },
          ),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Text(
              'Versión ${ref.watch(_versionProvider).value ?? ''} · ${servidor.replaceFirst(RegExp(r'^https?://'), '')}',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Gx.apagado, fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }
}
