import 'package:flutter_test/flutter_test.dart';
import 'package:gemmatex_asistencia/core/data/modelos.dart';
import 'package:gemmatex_asistencia/core/utils/fechas.dart';

void main() {
  group('fechas y montos en español de Bolivia', () {
    test('dias habiles: lunes a sabado, ambos incluidos', () {
      expect(habiles('2026-10-14', '2026-10-23'), 9);
      expect(habiles('2026-10-10', '2026-10-11'), 1);
      expect(habiles('2026-10-12', '2026-10-11'), -1);
    });

    test('bs: separador de miles con punto y sin centavos si son cero', () {
      expect(bs(1500), 'Bs 1.500');
      expect(bs(1234.5), 'Bs 1.234,50');
    });

    test('fechas cortas y largas', () {
      expect(diaCorto('2026-10-08'), 'jue 8 oct');
      expect(largaMayus('2026-10-08'), 'Jueves 8 de octubre');
      expect(rangoCorto('2026-10-08', '2026-10-11'), '8 – 11 oct');
      expect(horasTexto(8.8333), '8h 50m');
    });
  });

  group('modelos', () {
    test('iniciales y nombre corto', () {
      expect(iniciales('Jose Luis Gutierrez'), 'JL');
      expect(nombreCorto('Limbert Joel Laurel Mamani'), 'Limbert Joel L.');
    });

    test('un dia de asistencia: turno, llegada y retraso', () {
      final d = DiaAsistencia.desde({
        'fecha': '2026-10-08T00:00:00.000Z',
        'laborable': true,
        'nMarcas': 3,
        'retrasoMin': 12,
        'asignaciones': [
          {'rol': 'entrada_jornada', 'esperado': '08:40', 'marca': '08:52'},
          {'rol': 'salida_descanso', 'esperado': '13:00', 'marca': '13:02'},
          {'rol': 'entrada_descanso', 'esperado': '14:00', 'marca': '13:58'},
          {'rol': 'salida_jornada', 'esperado': '18:30', 'marca': null},
        ],
        'huerfanas': ['19:05:30'],
      });
      expect(d.llegada, '08:52');
      expect(d.turnoTexto, '08:40 – 13:00 · 14:00 – 18:30');
      expect(d.marcas, ['08:52', '13:02', '13:58', '19:05']);
      expect(d.conRetraso, isTrue);
    });
  });

  group('vacaciones: lo activo, lo prestado y las duodecimas por separado (ADR-106)', () {
    test('quien no ve el saldo completo: sus dias activos, sin duodecimas', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'saldoVisible': false,
        'resumen': {
          'diasActivos': 0,
          'adelanto': 4,
          'tomados': 4,
          'tomadosPrevios': 0,
          'enCurso': {'numero': 1, 'hasta': '2027-01-10', 'ganados': 15},
        },
      });
      expect(v.activosVisible, isTrue);
      expect(v.puedePedir, -4);
      expect(v.total, 0);
      expect(v.notas.length, 2);
      expect(v.notas.first, startsWith('Prestados o anticipo: 4.'));
      expect(v.notas.last, 'Activación de vacaciones: el 10/01/2027 se activan 15 días.');
    });

    test('RR.HH.: tambien las duodecimas del anio en curso', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'resumen': {
          'diasActivos': 15,
          'adelanto': 0,
          'proporcionalEnCurso': 7.5,
          'tomados': 0,
          'tomadosPrevios': 0,
          'enCurso': {'numero': 2, 'hasta': '2027-03-03', 'ganados': 15},
        },
      });
      expect(v.activos, 15);
      expect(v.total, 15);
      expect(v.notas.first, contains('Duodécimas del año en curso (no activas)'));
    });

    test('una API anterior no manda los dias activos: no se muestran', () {
      final v = Vacaciones.desde({
        'vinculado': true,
        'saldoVisible': false,
        'resumen': {'tomados': 2, 'tomadosPrevios': 0},
      });
      expect(v.activosVisible, isFalse);
      expect(v.notas, isEmpty);
      expect(v.usados, 2);
    });
  });
}
