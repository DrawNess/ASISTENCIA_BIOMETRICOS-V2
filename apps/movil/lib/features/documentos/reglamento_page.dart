import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

import '../../app/tema.dart';
import '../../core/api.dart';
import '../../core/modelos.dart';
import '../../core/sesion.dart';
import '../../core/widgets.dart';
import '../historias/historias.dart';

/// El reglamento y los documentos de la empresa. El PDF está protegido por la
/// sesión: se baja con el token y se abre con el visor del celular.
class ReglamentoPage extends ConsumerStatefulWidget {
  const ReglamentoPage({super.key});
  @override
  ConsumerState<ReglamentoPage> createState() => _ReglamentoPageState();
}

class _ReglamentoPageState extends ConsumerState<ReglamentoPage> {
  int? _abriendo;

  Future<void> _abrir(Documento d) async {
    if (kIsWeb) {
      avisar(context, 'Los documentos se abren desde la app del celular o la web.');
      return;
    }
    setState(() => _abriendo = d.id);
    try {
      final api = ref.read(apiProvider);
      final r = await api.dio.get<List<int>>(
        '/documentos/${d.id}/archivo',
        options: Options(responseType: ResponseType.bytes),
      );
      final dir = await getTemporaryDirectory();
      final nombre = d.nombreArchivo.replaceAll(RegExp(r'[^\w.\- ]'), '_');
      final f = File('${dir.path}/$nombre');
      await f.writeAsBytes(r.data ?? const []);
      final res = await OpenFilex.open(f.path);
      if (res.type != ResultType.done && mounted) {
        avisar(context, 'No hay una app para abrir PDF en este celular.', error: true);
      }
    } catch (e) {
      if (mounted) avisar(context, describirError(e), error: true);
    } finally {
      if (mounted) setState(() => _abriendo = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final docs = ref.watch(documentosProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Reglamento y documentos')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(documentosProvider),
        child: docs.when(
          loading: () => const Cargando(),
          error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(documentosProvider)),
          data: (xs) => xs.isEmpty
              ? ListView(
                  children: const [Vacio('Todavía no hay documentos publicados.', icono: Icons.article_outlined)],
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: xs.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final d = xs[i];
                    return Tarjeta(
                      alTocar: _abriendo == null ? () => _abrir(d) : null,
                      relleno: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          Container(
                            width: 44,
                            height: 44,
                            decoration: BoxDecoration(color: Gx.amarilloFondo, borderRadius: BorderRadius.circular(12)),
                            child: const Icon(Icons.picture_as_pdf_outlined, color: Gx.cafe),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(d.titulo, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                                Text(
                                  [d.categoriaTexto, if (d.tamano > 0) '${(d.tamano / 1024).ceil()} KB'].join(' · '),
                                  style: const TextStyle(color: Gx.apagado, fontSize: 12.5),
                                ),
                                if (d.descripcion != null && d.descripcion!.isNotEmpty)
                                  Padding(
                                    padding: const EdgeInsets.only(top: 4),
                                    child: Text(
                                      d.descripcion!,
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(fontSize: 13),
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          if (_abriendo == d.id)
                            const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))
                          else
                            const Icon(Icons.open_in_new_rounded, color: Gx.apagado, size: 20),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ),
    );
  }
}

final _requisitosProvider = FutureProvider.autoDispose<Json>((ref) async {
  final u = ref.watch(usuarioProvider);
  if (u?.empleadoId == null) return const {};
  return ref.watch(apiProvider).get<Json>('/empleados/${u!.empleadoId}/requisitos');
});

/// Mis documentos: los requisitos de mi legajo (recibido, pendiente, no aplica).
class DocumentosPage extends ConsumerWidget {
  const DocumentosPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final r = ref.watch(_requisitosProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Mis documentos')),
      body: r.when(
        loading: () => const Cargando(),
        error: (e, _) => ErrorConReintento(e, alReintentar: () => ref.invalidate(_requisitosProvider)),
        data: (j) {
          final xs = lista(j['requisitos']);
          if (xs.isEmpty) {
            return const Vacio('Tu legajo todavía no tiene requisitos cargados.', icono: Icons.folder_shared_outlined);
          }
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Text(
                '${entero(j['recibidos'])} de ${entero(j['total'])} recibidos',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
              ),
              Text(
                'Lo que RR.HH. tiene de tu legajo. Si falta algo, se entrega en RR.HH.${texto(j['origen']) == 'erp' ? ' (viene del ERP)' : ''}',
                style: const TextStyle(color: Gx.apagado),
              ),
              const SizedBox(height: 12),
              for (final x in xs)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    switch (texto(x['estado'])) {
                      'Recibido' => Icons.check_circle_rounded,
                      'No aplica' => Icons.remove_circle_outline_rounded,
                      _ => Icons.radio_button_unchecked_rounded,
                    },
                    color: switch (texto(x['estado'])) {
                      'Recibido' => Gx.verde,
                      'No aplica' => Gx.tenue,
                      _ => Gx.naranja,
                    },
                  ),
                  title: Text(texto(x['requisito']) ?? '', style: const TextStyle(fontWeight: FontWeight.w700)),
                  trailing: Text(texto(x['estado']) ?? '', style: const TextStyle(color: Gx.apagado, fontSize: 12.5)),
                ),
            ],
          );
        },
      ),
    );
  }
}
