import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:local_auth/local_auth.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../app/theme.dart';
import '../../core/actualizacion.dart';
import '../../core/data/api.dart';
import '../../core/data/modelos.dart';
import '../../core/data/repos.dart';
import '../../core/data/sesion.dart';
import '../../core/notificaciones_locales.dart';
import '../../core/preferencias.dart';
import '../../core/widgets/widgets.dart';
import '../shell/shell_page.dart';
import 'cuenta_sheet.dart';
import 'finanzas_config.dart';

/// Configuracion (seccion 7.11), por secciones: foto, datos personales,
/// notificaciones, asistencia, seguridad, preferencias y acerca de.
class ConfigPage extends ConsumerStatefulWidget {
  const ConfigPage({super.key});
  @override
  ConsumerState<ConfigPage> createState() => _ConfigPageState();
}

class _ConfigPageState extends ConsumerState<ConfigPage> {
  final _correo = TextEditingController();
  final _celular = TextEditingController();
  final _emergencia = TextEditingController();
  final _telEmergencia = TextEditingController();
  /// Lo que la persona tocó en los interruptores de avisos, antes de que la API confirme.
  AvisosPush? _avisos;
  bool _cargado = false;
  bool _guardando = false;

  void _cargar(MiFicha f) {
    if (_cargado) return;
    _cargado = true;
    _correo.text = f.campo('emailPersonal') ?? '';
    _celular.text = f.campo('telefono') ?? '';
    final c = f.contactos.firstOrNull;
    _emergencia.text = [texto(c?['nombre']), texto(c?['parentesco'])].whereType<String>().where((s) => s.isNotEmpty).join(' · ');
    _telEmergencia.text = texto(c?['telefono']) ?? '';
  }

  Future<void> _guardar(MiFicha f) async {
    setState(() => _guardando = true);
    try {
      final partes = _emergencia.text.split('·').map((s) => s.trim()).toList();
      final contactos = f.contactos.map((c) => Map<String, dynamic>.from(c)).toList();
      if (_emergencia.text.trim().isNotEmpty) {
        final nuevo = {
          'orden': 1,
          'nombre': partes.first,
          if (partes.length > 1) 'parentesco': partes[1],
          if (_telEmergencia.text.trim().isNotEmpty) 'telefono': _telEmergencia.text.trim(),
        };
        if (contactos.isEmpty) {
          contactos.add(nuevo);
        } else {
          contactos[0] = {...contactos[0], ...nuevo};
        }
      }
      await ref.read(apiProvider).put('/mi-ficha', {
        if (!f.bloqueado('emailPersonal')) 'emailPersonal': _correo.text.trim(),
        if (!f.bloqueado('telefono')) 'telefono': _celular.text.trim(),
        if (!f.bloqueado('contactos')) 'contactos': [for (final c in contactos) {for (final e in c.entries) if (e.value != null && e.key != 'id') e.key: e.value}],
      });
      ref.invalidate(miFichaProvider);
      if (mounted) mostrarToast(context, 'Datos guardados');
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _guardando = false);
    }
  }

  /// Un interruptor de avisos: se ve al instante y se guarda en la cuenta; si falla, vuelve.
  Future<void> _fijarAviso(String clave, bool v, AvisosPush antes) async {
    setState(() => _avisos = antes.con(clave, v));
    try {
      await ref.read(apiProvider).put<Object?>('/notificaciones/avisos', {clave: v});
      ref.invalidate(avisosPushProvider);
    } catch (e) {
      if (!mounted) return;
      setState(() => _avisos = antes);
      mostrarToast(context, describirError(e, 'No se pudo guardar. Revisa tu conexión.'));
    }
  }

  Future<void> _cambiarClave() async {
    final actual = TextEditingController();
    final nueva = TextEditingController();
    await mostrarHoja<void>(
      context,
      titulo: 'Cambiar contraseña',
      constructor: (ctx) => _CambiarClave(actual: actual, nueva: nueva, ref: ref),
    );
  }

  Future<bool> _puedeHuella() async {
    try {
      final a = LocalAuthentication();
      return await a.isDeviceSupported() && (await a.getAvailableBiometrics()).isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final prefs = ref.watch(preferenciasProvider);
    final u = ref.watch(usuarioProvider);
    final ficha = ref.watch(miFichaProvider).value;
    final cel = ref.watch(celularProvider).value;
    final md = ref.watch(miDiaProvider).value;
    final api = ref.watch(apiProvider);
    final avisos = _avisos ?? ref.watch(avisosPushProvider).value ?? const AvisosPush();
    final aprueba = u != null && (u.tiene('permisos.aprobar') || u.tiene('permisos.gestionar') || u.tiene('adelantos.aprobar'));
    if (ficha != null) _cargar(ficha);
    final nombre = ficha?.nombre ?? u?.nombre ?? '';
    final entrada = md?.entradaEsperada;
    final salida = md?.salidaEsperada;
    return PaginaConBarra(
      titulo: 'Configuración',
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 84 + 24),
        children: [
          // Foto
          Padding(
            padding: const EdgeInsets.fromLTRB(0, 14, 0, 6),
            child: Row(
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
                        InitialsAvatar(nombre, tam: 84, fotoUrl: ficha?.fotoUrl, api: api, fondo: AppColors.blueBg, tinta: AppColors.blue),
                        Positioned(
                          right: -2,
                          bottom: -2,
                          child: Container(
                            width: 26,
                            height: 26,
                            decoration: BoxDecoration(color: AppColors.blue, shape: BoxShape.circle, border: Border.all(color: AppColors.surface, width: 2)),
                            child: const Icon(Icons.photo_camera_outlined, size: 16, color: Colors.white),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(nombre, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900), maxLines: 1, overflow: TextOverflow.ellipsis),
                      const SizedBox(height: 4),
                      Text('La foto se ve en el muro, la agenda y las solicitudes.', style: AppText.secundario.copyWith(fontSize: 13)),
                      const SizedBox(height: 8),
                      Boton('Cambiar foto', primario: true, mini: true, alTocar: () => cambiarFoto(context, ref)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          // Datos personales
          const _H3('Datos personales'),
          _Caja(
            children: [
              _CampoFila(etiqueta: 'Nombre', valor: nombre, soloLectura: true),
              _CampoFila(etiqueta: 'Correo personal', controlador: _correo, teclado: TextInputType.emailAddress, soloLectura: ficha?.bloqueado('emailPersonal') ?? false),
              _CampoFila(etiqueta: 'Celular', controlador: _celular, teclado: TextInputType.phone, soloLectura: ficha?.bloqueado('telefono') ?? false),
              _CampoFila(etiqueta: 'Contacto de emergencia', controlador: _emergencia, hint: 'Nombre · parentesco', soloLectura: ficha?.bloqueado('contactos') ?? false),
              _CampoFila(etiqueta: 'Teléfono del contacto', controlador: _telEmergencia, teclado: TextInputType.phone, soloLectura: ficha?.bloqueado('contactos') ?? false),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                child: Align(alignment: Alignment.centerLeft, child: Boton('Guardar cambios', primario: true, mini: true, cargando: _guardando, alTocar: ficha == null || _guardando ? null : () => _guardar(ficha))),
              ),
            ],
          ),
          // Notificaciones
          const _H3('Notificaciones'),
          _Caja(
            children: [
              _Sw('Recordar marcar entrada', entrada != null ? '5 minutos antes de las $entrada' : 'Cuando tengas turno', prefs.recordarEntrada, (v) {
                ref.read(preferenciasProvider.notifier).fijar(recordarEntrada: v);
                programarRecordatorios(ref);
              }),
              _Sw('Recordar marcar salida', salida != null ? 'A las $salida si no marcaste' : 'A la hora de salida', prefs.recordarSalida, (v) {
                ref.read(preferenciasProvider.notifier).fijar(recordarSalida: v);
                programarRecordatorios(ref);
              }),
              // Los que manda la API (ADR-092): se guardan en la cuenta, valen en todos los celulares.
              if (aprueba) _Sw('Solicitudes por aprobar', 'Cuando alguien de tu equipo pide permiso', avisos.solicitudes, (v) => _fijarAviso('solicitudes', v, avisos)),
              _Sw('Anuncios nuevos', 'Comunicados de RR.HH. y Gerencia', avisos.anuncios, (v) => _fijarAviso('anuncios', v, avisos)),
              _Sw('Cumpleaños del equipo', 'El mismo día, a las 09:00', avisos.cumpleanos, (v) => _fijarAviso('cumpleanos', v, avisos)),
            ],
          ),
          // Asistencia
          const _H3('Asistencia'),
          _Caja(
            children: [
              const _Texto('Permiso de ubicación', 'Se usa solo al marcar: la ubicación va con la marca para que tu jefe la revise.'),
              _Lk('Dispositivo registrado', cel?.nombre ?? 'Este celular', sub: cel?.estadoTexto, alTocar: () => mostrarToast(context, 'Para cambiar de celular, pide marcar desde el nuevo en la hoja de Marcar')),
              _Sw('Confirmar marca con huella', 'Evita que otra persona marque por ti', prefs.huellaAlMarcar, (v) async {
                if (v && !await _puedeHuella()) {
                  if (context.mounted) mostrarToast(context, 'Este celular no tiene huella ni rostro configurados');
                  return;
                }
                ref.read(preferenciasProvider.notifier).fijar(huellaAlMarcar: v);
              }),
              _Lk('Sucursal asignada', ficha?.sucursal ?? '—', alTocar: () => mostrarToast(context, 'La sucursal la asigna RR.HH.')),
            ],
          ),
          // Seguridad
          const _H3('Seguridad'),
          _Caja(
            children: [
              _Sw('Ingresar con huella o rostro', 'Al abrir la app y al volver después de 5 minutos', prefs.huellaAlEntrar, (v) async {
                if (v && !await _puedeHuella()) {
                  if (context.mounted) mostrarToast(context, 'Este celular no tiene huella ni rostro configurados');
                  return;
                }
                ref.read(preferenciasProvider.notifier).fijar(huellaAlEntrar: v);
              }),
              _Lk('Cambiar contraseña', '', alTocar: _cambiarClave),
              _Lk('Cerrar sesión en este celular', '', alTocar: () async {
                await ref.read(sesionProvider.notifier).salir();
                if (context.mounted) context.go('/login');
              }),
            ],
          ),
          // Prestamos y anticipos (RR.HH. con el permiso finanzas.reglas, ADR-074)
          if (u != null && u.tiene('finanzas.reglas')) ...[
            const _H3('Préstamos y anticipos · RR.HH.'),
            const ReglasFinanzasSeccion(),
          ],
          // Preferencias
          const _H3('Preferencias'),
          _Caja(
            children: [
              _Seg('Tema', const ['Claro', 'Oscuro', 'Sistema'], prefs.tema, (v) {
                ref.read(preferenciasProvider.notifier).fijar(tema: v);
                if (v == 'Oscuro') mostrarToast(context, 'El modo oscuro estará en una próxima versión');
              }),
              _Seg('Tamaño de letra', const ['Pequeña', 'Normal', 'Grande'], prefs.letra, (v) => ref.read(preferenciasProvider.notifier).fijar(letra: v)),
              _Lk('Idioma', 'Español', alTocar: () => mostrarToast(context, 'Por ahora solo en español')),
            ],
          ),
          // Acerca de
          const _H3('Acerca de'),
          _Caja(
            children: [
              _Lk('Términos y privacidad', 'Qué hace la app con tus datos', alTocar: () => context.push('/terminos?leer=1')),
              _Lk('Ayuda y soporte', '', alTocar: () => mostrarToast(context, 'Escribe a sistemas@gemmatex.com.bo')),
              FutureBuilder(
                future: PackageInfo.fromPlatform(),
                builder: (_, s) {
                  // Con una version nueva publicada (ADR-113), la fila lo dice y abre la hoja.
                  final nueva = ref.watch(versionNuevaProvider).value;
                  return _Lk(
                    'Versión',
                    '${s.data?.version ?? ''}${nueva != null ? ' · hay una nueva' : ''}',
                    alTocar: () => nueva != null ? mostrarVersionNueva(context, nueva) : mostrarToast(context, 'Estás en la última versión'),
                  );
                },
              ),
            ],
          ),
          const SizedBox(height: 18),
          Boton(
            'Cerrar sesión',
            alto: 44,
            ancho: double.infinity,
            color: const Color(0xFFFDECEC),
            colorTexto: const Color(0xFFC62828),
            icono: const Icon(Icons.logout_rounded),
            alTocar: () async {
              await ref.read(sesionProvider.notifier).salir();
              if (context.mounted) context.go('/login');
            },
          ),
        ],
      ),
    );
  }
}

class _CambiarClave extends StatefulWidget {
  const _CambiarClave({required this.actual, required this.nueva, required this.ref});
  final TextEditingController actual;
  final TextEditingController nueva;
  final WidgetRef ref;
  @override
  State<_CambiarClave> createState() => _CambiarClaveState();
}

class _CambiarClaveState extends State<_CambiarClave> {
  bool _enviando = false;

  Future<void> _cambiar() async {
    if (widget.nueva.text.length < 8) {
      mostrarToast(context, 'La contraseña nueva necesita al menos 8 caracteres');
      return;
    }
    setState(() => _enviando = true);
    try {
      await widget.ref.read(apiProvider).post('/auth/cambiar-password', {'actual': widget.actual.text, 'nueva': widget.nueva.text});
      if (mounted) {
        Navigator.of(context).pop();
        mostrarToast(context, 'Contraseña cambiada. Las otras sesiones se cerraron.');
      }
    } catch (e) {
      if (mounted) mostrarToast(context, describirError(e));
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Campo(etiqueta: 'Contraseña actual', child: Entrada(controlador: widget.actual, oculto: true, autofocus: true)),
      const SizedBox(height: 12),
      Campo(etiqueta: 'Contraseña nueva (8 o más)', child: Entrada(controlador: widget.nueva, oculto: true)),
      const SizedBox(height: 16),
      Boton('Cambiar', primario: true, alto: 50, ancho: double.infinity, cargando: _enviando, alTocar: _enviando ? null : _cambiar),
    ],
  );
}

class _H3 extends StatelessWidget {
  const _H3(this.t);
  final String t;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(0, 22, 0, 8),
    child: Text(t.toUpperCase(), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, letterSpacing: .8, color: AppColors.mute)),
  );
}

class _Caja extends StatelessWidget {
  const _Caja({required this.children});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(color: AppColors.surface, borderRadius: BorderRadius.circular(16), border: Border.all(color: AppColors.line)),
    clipBehavior: Clip.antiAlias,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < children.length; i++)
          Container(decoration: BoxDecoration(border: i > 0 ? const Border(top: BorderSide(color: AppColors.line)) : null), child: children[i]),
      ],
    ),
  );
}

class _Sw extends StatelessWidget {
  const _Sw(this.titulo, this.sub, this.valor, this.alCambiar);
  final String titulo;
  final String sub;
  final bool valor;
  final ValueChanged<bool> alCambiar;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    child: Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              if (sub.isNotEmpty) Text(sub, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute)),
            ],
          ),
        ),
        Interruptor(valor: valor, etiqueta: titulo, alCambiar: alCambiar),
      ],
    ),
  );
}

class _Lk extends StatelessWidget {
  const _Lk(this.titulo, this.valor, {this.sub, required this.alTocar});
  final String titulo;
  final String valor;
  final String? sub;
  final VoidCallback alTocar;
  @override
  Widget build(BuildContext context) => InkWell(
    onTap: alTocar,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                if (sub != null && sub!.isNotEmpty) Text(sub!, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute)),
              ],
            ),
          ),
          Text(valor, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.mute)),
          const SizedBox(width: 6),
          const Icon(Icons.chevron_right_rounded, size: 16, color: AppColors.faint),
        ],
      ),
    ),
  );
}

class _Texto extends StatelessWidget {
  const _Texto(this.titulo, this.sub);
  final String titulo;
  final String sub;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
        Text(sub, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.mute, height: 1.4)),
      ],
    ),
  );
}

class _Seg extends StatelessWidget {
  const _Seg(this.titulo, this.opciones, this.valor, this.alElegir);
  final String titulo;
  final List<String> opciones;
  final String valor;
  final ValueChanged<String> alElegir;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(titulo, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Segmentado(opciones: opciones, indice: opciones.indexOf(valor).clamp(0, opciones.length - 1), alto: 32, alElegir: (i) => alElegir(opciones[i])),
      ],
    ),
  );
}

class _CampoFila extends StatelessWidget {
  const _CampoFila({required this.etiqueta, this.controlador, this.valor, this.teclado, this.soloLectura = false, this.hint});
  final String etiqueta;
  final TextEditingController? controlador;
  final String? valor;
  final TextInputType? teclado;
  final bool soloLectura;
  final String? hint;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(etiqueta, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.mute)),
        if (soloLectura)
          Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text(valor ?? controlador?.text ?? '', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: AppColors.mute)))
        else
          TextField(
            controller: controlador,
            keyboardType: teclado,
            style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, fontFamily: AppText.familia),
            decoration: InputDecoration(
              isDense: true,
              filled: false,
              hintText: hint,
              border: InputBorder.none,
              enabledBorder: InputBorder.none,
              focusedBorder: InputBorder.none,
              contentPadding: const EdgeInsets.symmetric(vertical: 6),
            ),
          ),
      ],
    ),
  );
}
