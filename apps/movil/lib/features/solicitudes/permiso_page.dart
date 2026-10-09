import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/datos.dart';
import '../../core/fechas.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import 'solicitudes_page.dart';

final permisoProvider = FutureProvider.autoDispose.family<Permiso, int>((ref, id) async {
  return Permiso.desde(await ref.watch(apiProvider).get<Json>('/permisos/$id'));
});

/// Lo que RR.HH. elige al aprobar un permiso (ADR-063).
const _calificaciones = {
  'permiso_goce': 'Con goce de haber',
  'permiso_sin_goce': 'Sin goce de haber',
  'licencia_medica': 'Licencia médica',
  'a_cuenta_vacacion': 'A cuenta de vacación',
  'otro': 'Otro',
};

class PermisoPage extends ConsumerStatefulWidget {
  const PermisoPage({super.key, required this.id});
  final int id;
  @override
  ConsumerState<PermisoPage> createState() => _PermisoPageState();
}

class _PermisoPageState extends ConsumerState<PermisoPage> {
  final _mensaje = TextEditingController();
  bool _trabajando = false;

  Future<void> _hacer(Future<void> Function(Api api) accion, String listo) async {
    setState(() => _trabajando = true);
    try {
      await accion(ref.read(apiProvider));
      ref.invalidate(permisoProvider(widget.id));
      ref.invalidate(bandejaPermisosProvider);
      refrescarTodo(ref);
      if (mounted) avisar(context, listo);
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    } finally {
      if (mounted) setState(() => _trabajando = false);
    }
  }

  Future<void> _aprobar(Permiso p, bool final_) async {
    String? calificacion;
    if (final_ && p.tipo == 'permiso') {
      calificacion = await showModalBottomSheet<String>(
        context: context,
        showDragHandle: true,
        builder: (ctx) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text(
                  '¿Cómo queda este permiso?',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Gx.navy),
                ),
              ),
              for (final c in _calificaciones.entries)
                ListTile(title: Text(c.value), onTap: () => Navigator.pop(ctx, c.key)),
            ],
          ),
        ),
      );
      if (calificacion == null) return;
    } else if (!await confirmar(
      context,
      titulo: 'Aprobar',
      texto: '¿Apruebas ${p.tipoTexto.toLowerCase()} de ${p.empleadoNombre}?',
      boton: 'Aprobar',
    )) {
      return;
    }
    await _hacer((api) => api.post('/permisos/${p.id}/aprobar', {'calificacion': ?calificacion}), 'Aprobado.');
  }

  Future<void> _rechazar(Permiso p) async {
    final motivo = await pedirTexto(
      context,
      titulo: 'Rechazar',
      ayuda: '${p.empleadoNombre} va a leer el motivo.',
      boton: 'Rechazar',
    );
    if (motivo == null) return;
    await _hacer((api) => api.post('/permisos/${p.id}/rechazar', {'motivo': motivo}), 'Rechazado.');
  }

  Future<void> _cancelar(Permiso p) async {
    if (!await confirmar(
      context,
      titulo: 'Cancelar la solicitud',
      texto: 'Se cancela y ya no la ve nadie para aprobar.',
      boton: 'Cancelarla',
    )) {
      return;
    }
    await _hacer((api) => api.post('/permisos/${p.id}/cancelar'), 'Solicitud cancelada.');
  }

  Future<void> _enviarMensaje(Permiso p) async {
    final t = _mensaje.text.trim();
    if (t.isEmpty) return;
    await _hacer((api) => api.post('/permisos/${p.id}/mensajes', {'cuerpo': t}), 'Mensaje enviado.');
    _mensaje.clear();
  }

  @override
  Widget build(BuildContext context) {
    final p = ref.watch(permisoProvider(widget.id));
    final u = ref.watch(usuarioProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Solicitud')),
      body: p.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(permisoProvider(widget.id))),
        data: (p) {
          final mio = u?.empleadoId == p.empleadoId;
          final rrhh = u?.tiene('permisos.gestionar') ?? false;
          final final_ = p.esAprobacionFinal && rrhh;
          final etapa1 = p.estado == 'solicitado' && p.tieneJefe && p.puedoAprobarEtapa1 && !mio;
          final puedeResolver = (final_ || etapa1) && !mio;
          final tono = switch (p.estado) {
            'aprobado' => 'bien',
            'rechazado' => 'mal',
            'cancelado' => 'neutro',
            _ => 'espera',
          };
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      p.tipoTexto,
                      style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Gx.navy),
                    ),
                  ),
                  Pildora.estado(p.estadoTexto, tono),
                ],
              ),
              if (!mio)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(p.empleadoNombre, style: const TextStyle(color: Gx.apagado)),
                ),
              const SizedBox(height: 14),
              Tarjeta(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _Dato('Cuándo', '${rango(p.desde, p.hasta)}${p.medioDia ? ' (medio día)' : ''}'),
                    if (p.diasHabiles != null) _Dato('Días hábiles', dias(p.diasHabiles!)),
                    if (p.pista != null) _Dato('De qué se trata', pistas[p.pista] ?? p.pista!),
                    _Dato('Motivo', p.motivo),
                    if (p.rechazoMotivo != null) _Dato('Motivo del rechazo', p.rechazoMotivo!),
                  ],
                ),
              ),
              const Seccion('Recorrido'),
              Tarjeta(
                child: Column(
                  children: [
                    _Paso('Pedido', p.creado.isNotEmpty ? hace(p.creado) : '', true),
                    if (p.tieneJefe)
                      _Paso(
                        'Jefe',
                        p.aprobadoJefePor != null
                            ? 'Aprobó ${p.aprobadoJefePor}'
                            : (p.estado == 'rechazado' && p.aprobadoJefeEn == null ? 'Rechazado' : 'Pendiente'),
                        p.aprobadoJefeEn != null,
                      ),
                    _Paso(
                      'RR.HH.',
                      p.aprobadoRrhhPor != null
                          ? 'Aprobó ${p.aprobadoRrhhPor}'
                          : (p.estado == 'rechazado' ? 'Rechazado' : 'Pendiente'),
                      p.aprobadoRrhhEn != null,
                    ),
                  ],
                ),
              ),
              if (puedeResolver) ...[
                const SizedBox(height: 16),
                if (final_ && p.tipo == 'permiso')
                  const Padding(
                    padding: EdgeInsets.only(bottom: 10),
                    child: Aviso('Al aprobar eliges si es con goce, sin goce, licencia médica o a cuenta de vacación.'),
                  ),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: _trabajando ? null : () => _rechazar(p),
                        child: const Text('Rechazar'),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: FilledButton(
                        onPressed: _trabajando ? null : () => _aprobar(p, final_),
                        child: Text(final_ ? 'Aprobar' : 'Aprobar (etapa 1)'),
                      ),
                    ),
                  ],
                ),
              ],
              if (mio && p.enTramite) ...[
                const SizedBox(height: 16),
                OutlinedButton(
                  onPressed: _trabajando ? null : () => _cancelar(p),
                  style: OutlinedButton.styleFrom(foregroundColor: Gx.peligro),
                  child: const Text('Cancelar la solicitud'),
                ),
              ],
              const Seccion('Conversación'),
              if (p.mensajes.isEmpty) const Text('Todavía no hay mensajes.', style: TextStyle(color: Gx.apagado)),
              for (final m in p.mensajes)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Tarjeta(
                    relleno: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('${m.de} · ${hace(m.creado)}', style: const TextStyle(color: Gx.apagado, fontSize: 12)),
                        const SizedBox(height: 4),
                        Text(m.cuerpo),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              TextField(
                controller: _mensaje,
                minLines: 1,
                maxLines: 4,
                decoration: InputDecoration(
                  labelText: 'Escribir un mensaje',
                  suffixIcon: IconButton(
                    icon: const Icon(Icons.send_rounded),
                    onPressed: _trabajando ? null : () => _enviarMensaje(p),
                  ),
                ),
              ),
              const SizedBox(height: 24),
            ],
          );
        },
      ),
    );
  }
}

class _Dato extends StatelessWidget {
  const _Dato(this.etiqueta, this.valor);
  final String etiqueta;
  final String valor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(etiqueta, style: const TextStyle(color: Gx.apagado, fontSize: 12)),
        Text(valor, style: const TextStyle(color: Gx.tinta, fontSize: 15)),
      ],
    ),
  );
}

class _Paso extends StatelessWidget {
  const _Paso(this.quien, this.detalle, this.hecho);
  final String quien;
  final String detalle;
  final bool hecho;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Row(
      children: [
        Icon(
          hecho ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
          color: hecho ? Gx.exito : Gx.borde,
          size: 22,
        ),
        const SizedBox(width: 10),
        SizedBox(
          width: 70,
          child: Text(quien, style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
        Expanded(
          child: Text(detalle, style: const TextStyle(color: Gx.apagado)),
        ),
      ],
    ),
  );
}
