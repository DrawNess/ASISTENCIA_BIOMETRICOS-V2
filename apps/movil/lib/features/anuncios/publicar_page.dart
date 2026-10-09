import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/fechas.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'feed.dart';

/// Publicar un anuncio desde el celular: para quien ya puede publicar en la
/// web (jefes en las áreas de su gente, RRHH en toda la empresa). Hasta 4
/// fotos; la app arma la versión chica (1080 px) que usa el muro.
class PublicarPage extends ConsumerStatefulWidget {
  const PublicarPage({super.key});
  @override
  ConsumerState<PublicarPage> createState() => _PublicarPageState();
}

class _PublicarPageState extends ConsumerState<PublicarPage> {
  final _titulo = TextEditingController();
  final _cuerpo = TextEditingController();
  final _lugar = TextEditingController();
  final _fotos = <Uint8List>[];
  int? _areaId;
  bool _empresa = true;
  bool _evento = false;
  DateTime? _fecha;
  TimeOfDay _hora = const TimeOfDay(hour: 19, minute: 0);
  bool _enviando = false;
  String? _error;

  Future<void> _agregarFotos(ImageSource origen) async {
    final picker = ImagePicker();
    final nuevas = origen == ImageSource.camera
        ? [await picker.pickImage(source: ImageSource.camera, maxWidth: 2048, maxHeight: 2048, imageQuality: 85)]
              .whereType<XFile>()
              .toList()
        : await picker.pickMultiImage(maxWidth: 2048, maxHeight: 2048, imageQuality: 85, limit: 4 - _fotos.length);
    for (final x in nuevas.take(4 - _fotos.length)) {
      _fotos.add(await x.readAsBytes());
    }
    if (mounted) setState(() {});
  }

  /// La versión chica para el muro (JPEG de 1080 px). En el navegador no se arma: el muro usa la grande.
  Future<String?> _miniatura(Uint8List b) async {
    if (kIsWeb) return null;
    try {
      final r = await FlutterImageCompress.compressWithList(b, minWidth: 1080, minHeight: 1080, quality: 78);
      return base64Encode(r);
    } catch (_) {
      return null;
    }
  }

  String _mime(Uint8List b) => b.length > 4 && b[0] == 0x89 && b[1] == 0x50 ? 'image/png' : 'image/jpeg';

  Future<void> _publicar() async {
    if (_titulo.text.trim().isEmpty || _cuerpo.text.trim().isEmpty) {
      setState(() => _error = 'Escribe el título y el texto.');
      return;
    }
    if (!_empresa && _areaId == null) {
      setState(() => _error = 'Elige a quién va.');
      return;
    }
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      final fotos = <Map<String, dynamic>>[];
      for (final f in _fotos) {
        final mini = await _miniatura(f);
        fotos.add({'mime': _mime(f), 'base64': base64Encode(f), 'miniatura': ?mini});
      }
      DateTime? cuando;
      if (_evento && _fecha != null) {
        cuando = DateTime(_fecha!.year, _fecha!.month, _fecha!.day, _hora.hour, _hora.minute);
      }
      await ref.read(apiProvider).post('/anuncios', {
        'titulo': _titulo.text.trim(),
        'cuerpo': _cuerpo.text.trim(),
        'areaId': _empresa ? null : _areaId,
        if (fotos.isNotEmpty) 'fotos': fotos,
        if (_evento) 'eventoFecha': cuando?.toUtc().toIso8601String(),
        if (_evento && _lugar.text.trim().isNotEmpty) 'eventoLugar': _lugar.text.trim(),
      });
      ref.invalidate(feedProvider);
      if (mounted) {
        avisar(context, 'Publicado.');
        context.pop();
      }
    } catch (e) {
      if (mounted) setState(() => _error = describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final destinos = ref.watch(destinosProvider).value;
    if (destinos != null && !destinos.empresa && _empresa) {
      _empresa = false;
      // Un jefe con una sola área: va ahí.
      if (destinos.areas.length == 1) _areaId = destinos.areas.first.id;
    }
    return Scaffold(
      appBar: AppBar(
        title: const Text('Nuevo anuncio'),
        actions: [
          TextButton(onPressed: _enviando ? null : _publicar, child: Text(_enviando ? 'Publicando…' : 'Publicar')),
          const SizedBox(width: 6),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SizedBox(
            height: 110,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (var i = 0; i < _fotos.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: Image.memory(_fotos[i], width: 110, height: 110, fit: BoxFit.cover),
                        ),
                        Positioned(
                          top: 4,
                          right: 4,
                          child: GestureDetector(
                            onTap: () => setState(() => _fotos.removeAt(i)),
                            child: const CircleAvatar(
                              radius: 13,
                              backgroundColor: Colors.black54,
                              child: Icon(Icons.close_rounded, size: 16, color: Colors.white),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (_fotos.length < 4) ...[
                  _BotonFoto(
                    icono: Icons.photo_library_outlined,
                    texto: 'Galería',
                    alTocar: () => _agregarFotos(ImageSource.gallery),
                  ),
                  const SizedBox(width: 8),
                  _BotonFoto(
                    icono: Icons.photo_camera_outlined,
                    texto: 'Cámara',
                    alTocar: () => _agregarFotos(ImageSource.camera),
                  ),
                ],
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              'Hasta 4 fotos. Sin foto se publica como una tarjeta de color.',
              style: TextStyle(color: Gx.apagado.withValues(alpha: 0.9), fontSize: 12),
            ),
          ),
          const SizedBox(height: 16),
          if (destinos != null)
            DropdownButtonFormField<String>(
              initialValue: _empresa ? 'empresa' : (_areaId?.toString()),
              decoration: const InputDecoration(labelText: 'Para'),
              items: [
                if (destinos.empresa) const DropdownMenuItem(value: 'empresa', child: Text('Toda la empresa')),
                for (final a in destinos.areas) DropdownMenuItem(value: '${a.id}', child: Text(a.nombre)),
              ],
              onChanged: (v) => setState(() {
                _empresa = v == 'empresa';
                _areaId = v == 'empresa' ? null : int.tryParse(v ?? '');
              }),
            ),
          const SizedBox(height: 12),
          TextField(
            controller: _titulo,
            maxLength: 150,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Título'),
          ),
          TextField(
            controller: _cuerpo,
            minLines: 4,
            maxLines: 10,
            maxLength: 5000,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: 'Texto', alignLabelWithHint: true),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Es un evento', style: TextStyle(fontWeight: FontWeight.w800)),
            subtitle: const Text('Con fecha y lugar; la gente puede agregarlo a su agenda.'),
            value: _evento,
            onChanged: (v) => setState(() => _evento = v),
          ),
          if (_evento) ...[
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final hoy = DateTime.now();
                      final f = await showDatePicker(
                        context: context,
                        firstDate: hoy,
                        lastDate: hoy.add(const Duration(days: 365)),
                        initialDate: _fecha ?? hoy,
                      );
                      if (f != null) setState(() => _fecha = f);
                    },
                    icon: const Icon(Icons.event_rounded),
                    label: Text(_fecha == null ? 'Fecha' : corta(iso(_fecha!))),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final h = await showTimePicker(context: context, initialTime: _hora);
                      if (h != null) setState(() => _hora = h);
                    },
                    icon: const Icon(Icons.schedule_rounded),
                    label: Text('${_hora.hour.toString().padLeft(2, '0')}:${_hora.minute.toString().padLeft(2, '0')}'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _lugar,
              maxLength: 200,
              decoration: const InputDecoration(labelText: 'Lugar'),
            ),
          ],
          if (_error != null) ...[const SizedBox(height: 8), Aviso(_error!, tono: 'mal')],
          const SizedBox(height: 12),
          FilledButton(onPressed: _enviando ? null : _publicar, child: Text(_enviando ? 'Publicando…' : 'Publicar')),
        ],
      ),
    );
  }
}

class _BotonFoto extends StatelessWidget {
  const _BotonFoto({required this.icono, required this.texto, required this.alTocar});
  final IconData icono;
  final String texto;
  final VoidCallback alTocar;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: alTocar,
    borderRadius: BorderRadius.circular(12),
    child: Container(
      width: 110,
      height: 110,
      decoration: BoxDecoration(
        color: Gx.activo,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: Gx.borde),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icono, color: Gx.primario),
          const SizedBox(height: 4),
          Text(
            texto,
            style: const TextStyle(fontWeight: FontWeight.w800, color: Gx.primario),
          ),
        ],
      ),
    ),
  );
}
