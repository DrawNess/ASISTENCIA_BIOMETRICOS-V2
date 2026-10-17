import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Preferencias simples de la app (Configuracion): recordatorios, huella,
/// tema y tamano de letra. Viven en el celular.
class Preferencias {
  const Preferencias({
    this.recordarEntrada = true,
    this.recordarSalida = true,
    this.huellaAlMarcar = false,
    this.huellaAlEntrar = true,
    this.huellaPreguntada = false,
    this.tema = 'Sistema',
    this.letra = 'Normal',
    this.cargadas = false,
  });

  final bool recordarEntrada;
  final bool recordarSalida;
  final bool huellaAlMarcar;

  /// "Ingresar con huella o rostro" (7.0a): prendido por defecto.
  final bool huellaAlEntrar;

  /// Si ya se pregunto, despues del primer ingreso, si quiere entrar con la huella.
  final bool huellaPreguntada;
  final String tema;
  final String letra;
  final bool cargadas;

  double get escalaLetra => switch (letra) {
    'Pequeña' => .92,
    'Grande' => 1.12,
    _ => 1,
  };

  Preferencias copiar({
    bool? recordarEntrada,
    bool? recordarSalida,
    bool? huellaAlMarcar,
    bool? huellaAlEntrar,
    bool? huellaPreguntada,
    String? tema,
    String? letra,
    bool? cargadas,
  }) => Preferencias(
    recordarEntrada: recordarEntrada ?? this.recordarEntrada,
    recordarSalida: recordarSalida ?? this.recordarSalida,
    huellaAlMarcar: huellaAlMarcar ?? this.huellaAlMarcar,
    huellaAlEntrar: huellaAlEntrar ?? this.huellaAlEntrar,
    huellaPreguntada: huellaPreguntada ?? this.huellaPreguntada,
    tema: tema ?? this.tema,
    letra: letra ?? this.letra,
    cargadas: cargadas ?? this.cargadas,
  );
}

class PreferenciasNotifier extends Notifier<Preferencias> {
  @override
  Preferencias build() {
    _cargar();
    return const Preferencias();
  }

  Future<void> _cargar() async {
    final p = await SharedPreferences.getInstance();
    state = Preferencias(
      recordarEntrada: p.getBool('pref.recordarEntrada') ?? true,
      recordarSalida: p.getBool('pref.recordarSalida') ?? true,
      huellaAlMarcar: p.getBool('pref.huellaAlMarcar') ?? false,
      huellaAlEntrar: p.getBool('pref.huellaAlEntrar') ?? true,
      huellaPreguntada: p.getBool('pref.huellaPreguntada') ?? false,
      tema: p.getString('pref.tema') ?? 'Sistema',
      letra: p.getString('pref.letra') ?? 'Normal',
      cargadas: true,
    );
  }

  Future<void> fijar({
    bool? recordarEntrada,
    bool? recordarSalida,
    bool? huellaAlMarcar,
    bool? huellaAlEntrar,
    bool? huellaPreguntada,
    String? tema,
    String? letra,
  }) async {
    state = state.copiar(
      recordarEntrada: recordarEntrada,
      recordarSalida: recordarSalida,
      huellaAlMarcar: huellaAlMarcar,
      huellaAlEntrar: huellaAlEntrar,
      huellaPreguntada: huellaPreguntada,
      tema: tema,
      letra: letra,
    );
    final p = await SharedPreferences.getInstance();
    await p.setBool('pref.recordarEntrada', state.recordarEntrada);
    await p.setBool('pref.recordarSalida', state.recordarSalida);
    await p.setBool('pref.huellaAlMarcar', state.huellaAlMarcar);
    await p.setBool('pref.huellaAlEntrar', state.huellaAlEntrar);
    await p.setBool('pref.huellaPreguntada', state.huellaPreguntada);
    await p.setString('pref.tema', state.tema);
    await p.setString('pref.letra', state.letra);
  }
}

final preferenciasProvider = NotifierProvider<PreferenciasNotifier, Preferencias>(PreferenciasNotifier.new);

/// Que historias ya vi: guarda la "firma" de lo que mostraba cada una. Si
/// cambia (llego otro cumpleanos), el anillo vuelve a colorearse.
class HistoriasVistas extends Notifier<Map<String, String>> {
  static const _prefijo = 'historia.';

  @override
  Map<String, String> build() {
    _cargar();
    return const {};
  }

  Future<void> _cargar() async {
    final p = await SharedPreferences.getInstance();
    state = {for (final k in p.getKeys().where((k) => k.startsWith(_prefijo))) k.substring(_prefijo.length): p.getString(k) ?? ''};
  }

  bool vista(String clave, String firma) => state[clave] == firma;

  Future<void> marcar(String clave, String firma) async {
    state = {...state, clave: firma};
    final p = await SharedPreferences.getInstance();
    await p.setString('$_prefijo$clave', firma);
  }
}

final historiasVistasProvider = NotifierProvider<HistoriasVistas, Map<String, String>>(HistoriasVistas.new);
