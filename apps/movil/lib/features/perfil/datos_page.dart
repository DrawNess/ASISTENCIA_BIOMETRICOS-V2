import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';

/// Mi perfil: lo que la empresa sabe de mí, mi contacto y mi sueldo (solo yo lo veo).
class DatosPage extends ConsumerWidget {
  const DatosPage({super.key});

  Future<void> _cambiarFoto(BuildContext context, WidgetRef ref) async {
    final origen = await showModalBottomSheet<ImageSource>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Tomar una foto'),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Elegir de la galería'),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (origen == null) return;
    final x = await ImagePicker().pickImage(
      source: origen,
      maxWidth: 512,
      maxHeight: 512,
      imageQuality: 80,
      preferredCameraDevice: CameraDevice.front,
    );
    if (x == null) return;
    try {
      final b = await x.readAsBytes();
      await ref.read(apiProvider).put('/mi-ficha/foto', {'mime': 'image/jpeg', 'base64': base64Encode(b)});
      ref.invalidate(miFichaProvider);
      if (context.mounted) avisar(context, 'Foto actualizada.');
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  Future<void> _editar(BuildContext context, WidgetRef ref, MiFicha f, String campo, String etiqueta) async {
    final c = TextEditingController(text: f.campo(campo) ?? '');
    final nuevo = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(etiqueta),
        content: TextField(
          controller: c,
          autofocus: true,
          keyboardType: campo == 'telefono'
              ? TextInputType.phone
              : (campo == 'emailPersonal' ? TextInputType.emailAddress : TextInputType.text),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancelar')),
          FilledButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: const Text('Guardar')),
        ],
      ),
    );
    if (nuevo == null) return;
    try {
      await ref.read(apiProvider).put('/mi-ficha', {campo: nuevo});
      ref.invalidate(miFichaProvider);
      if (context.mounted) avisar(context, 'Guardado.');
    } catch (e) {
      if (context.mounted) avisar(context, describirError(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final f = ref.watch(miFichaProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Mis datos')),
      body: f.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(miFichaProvider)),
        data: (f) {
          if (!f.vinculado) return const Vacio('Tu cuenta no está vinculada a una ficha de empleado.');
          Widget dato(String etiqueta, String? valor, {String? campo}) {
            final editable = campo != null && !f.bloqueados.contains(campo);
            return ListTile(
              title: Text(etiqueta, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
              subtitle: Text(
                valor == null || valor.isEmpty ? '-' : valor,
                style: const TextStyle(color: Gx.tinta, fontSize: 15),
              ),
              trailing: editable ? const Icon(Icons.edit_outlined, size: 20) : null,
              onTap: editable ? () => _editar(context, ref, f, campo, etiqueta) : null,
            );
          }

          String? fecha(String c) => f.campo(c) == null ? null : corta(f.campo(c)!);
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
            children: [
              Center(
                child: Stack(
                  children: [
                    Avatar(nombre: f.nombre, foto: f.fotoUrl, tam: 96),
                    Positioned(
                      right: 0,
                      bottom: 0,
                      child: Material(
                        color: Gx.primario,
                        shape: const CircleBorder(),
                        child: IconButton(
                          icon: const Icon(Icons.photo_camera_outlined, color: Colors.white, size: 18),
                          onPressed: () => _cambiarFoto(context, ref),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Text(
                f.nombre,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Gx.navy),
              ),
              Text(
                [f.cargo, f.area, f.sucursal].whereType<String>().join(' · '),
                textAlign: TextAlign.center,
                style: const TextStyle(color: Gx.apagado),
              ),
              const SizedBox(height: 16),
              Tarjeta(
                relleno: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    dato('Jefe directo', f.jefeDirecto),
                    dato('Aprueba tus permisos', f.aprueba),
                    dato('Fecha de ingreso', fecha('fechaIngreso')),
                  ],
                ),
              ),
              const Seccion('Contacto'),
              Tarjeta(
                relleno: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    dato('Teléfono', f.campo('telefono'), campo: 'telefono'),
                    dato('Correo personal', f.campo('emailPersonal'), campo: 'emailPersonal'),
                    dato('Dirección', f.campo('direccion'), campo: 'direccion'),
                  ],
                ),
              ),
              if (f.conErp)
                const Padding(
                  padding: EdgeInsets.only(top: 8),
                  child: Text(
                    'Lo que no se puede tocar aquí lo corrige RR.HH. en el ERP.',
                    style: TextStyle(color: Gx.apagado, fontSize: 12),
                  ),
                ),
              const Seccion('Datos personales'),
              Tarjeta(
                relleno: const EdgeInsets.symmetric(vertical: 4),
                child: Column(
                  children: [
                    dato('CI', f.campo('ci')),
                    dato('Fecha de nacimiento', fecha('fechaNacimiento')),
                    dato('Estado civil', f.campo('estadoCivil')),
                  ],
                ),
              ),
              if (f.conErp) ...[
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  onPressed: () => showModalBottomSheet(
                    context: context,
                    isScrollControlled: true,
                    showDragHandle: true,
                    builder: (_) => const SueldoSheet(),
                  ),
                  icon: const Icon(Icons.payments_outlined),
                  label: const Text('Ver mi sueldo y mis boletas'),
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}

final _sueldoProvider = FutureProvider.autoDispose<Json>((ref) => ref.watch(apiProvider).get<Json>('/mi-ficha/sueldo'));

/// Mi sueldo y aportes, leídos del ERP en el momento (solo yo los veo).
class SueldoSheet extends ConsumerWidget {
  const SueldoSheet({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(_sueldoProvider);
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.8,
        child: s.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_sueldoProvider)),
          data: (j) {
            if (!siNo(j['disponible'])) return Vacio(texto(j['motivo']) ?? 'No disponible.');
            final p = Map<String, dynamic>.from(j['planilla'] as Map);
            final h = j['historial'] is Map ? Map<String, dynamic>.from(j['historial']) : const <String, dynamic>{};
            final boletas = lista(h['boletas']);
            return ListView(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
              children: [
                const Text(
                  'Mi sueldo',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Gx.navy),
                ),
                const SizedBox(height: 12),
                _Monto('Haber básico', numero(p['salarioBasico'])),
                _Monto('Bono de antigüedad', numero(p['bonoAntiguedad'])),
                _Monto('Total ganado', numero(p['totalGanado']), fuerte: true),
                _Monto('Descuentos de ley', -numero(p['descuentosTrabajador'])),
                _Monto('Líquido de referencia', numero(p['liquidoReferencial']), fuerte: true),
                const Seccion('Mis boletas'),
                if (boletas.isEmpty)
                  Text(texto(h['motivo']) ?? 'Todavía no hay boletas.', style: const TextStyle(color: Gx.apagado)),
                for (final b in boletas)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text('${corta(texto(b['desde']) ?? '')} al ${corta(texto(b['hasta']) ?? '')}'),
                    subtitle: Text(
                      'Ganado ${bs(numero(b['totalGanado']))} · descuentos ${bs(numero(b['descuentos']))}',
                    ),
                    trailing: Text(bs(numero(b['liquido'])), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _Monto extends StatelessWidget {
  const _Monto(this.etiqueta, this.monto, {this.fuerte = false});
  final String etiqueta;
  final double monto;
  final bool fuerte;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      children: [
        Expanded(
          child: Text(etiqueta, style: TextStyle(fontWeight: fuerte ? FontWeight.w700 : FontWeight.w400)),
        ),
        Text(bs(monto), style: TextStyle(fontWeight: fuerte ? FontWeight.w800 : FontWeight.w500)),
      ],
    ),
  );
}

/// Mi sueldo y mis boletas (solo yo los veo), en una hoja que sube desde abajo.
void abrirSueldo(BuildContext context) => showModalBottomSheet(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => const SueldoSheet(),
);
