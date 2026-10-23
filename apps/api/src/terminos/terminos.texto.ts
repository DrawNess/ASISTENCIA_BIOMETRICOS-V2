import type { TerminosTexto } from '@asistencia/shared';

/**
 * El texto vigente de los términos de uso y el aviso de privacidad (ADR-084).
 * Lenguaje sencillo, en segunda persona. Para cambiarlo: se edita aquí y se
 * sube la `version` (la fecha del texto): a todos les vuelve a aparecer para
 * aceptarlo. Lo revisan RR.HH. y los administradores (docs/33).
 */
export const TERMINOS: TerminosTexto = {
  version: '2026-10-23',
  titulo: 'Términos de uso y aviso de privacidad',
  intro:
    'Gemmatex Asistencia es la aplicación del personal de GEMMATEX TEXBOL S.R.L. Aquí dice qué hace con tus datos, qué no hace, quién los ve y qué esperamos de ti al usarla.',
  responsable: 'GEMMATEX TEXBOL S.R.L.',
  contacto: 'sistemas@gemmatex.com.bo',
  secciones: [
    {
      titulo: '1. Qué es Gemmatex Asistencia',
      parrafos: [
        'Es la aplicación de GEMMATEX TEXBOL S.R.L. para el personal: en el celular y en la web. Sirve para registrar tu asistencia, pedir permisos, vacaciones, anticipos, préstamos y horas extra, ver los anuncios y la agenda de la empresa, y llevar tu credencial digital.',
        'Cabe recalcar que en el respeto por las normas y la protección de la imagen y uso de datos personales enmarcados en la Constitución Política del Estado y las Leyes, la presente aplicación no constituye un mecanismo de vigilancia personal de la vida del colaborador sino el uso de una tecnología que solo tendrá acceso a materia laboral dentro de la vinculación contractual con el colaborador.',
      ],
    },
    {
      titulo: '2. Tu cuenta',
      items: [
        'Entras con tu correo de la empresa y una contraseña que solo tú conoces. No la compartas con nadie: lo que se haga con tu cuenta cuenta como hecho por ti.',
        'La app registra un celular por persona. Si cambias de celular, lo pides desde la app y RR.HH. lo aprueba.',
        'Si dejas de trabajar en la empresa, tu cuenta se desactiva.',
      ],
    },
    {
      titulo: '3. Qué datos usa y para qué',
      tabla: {
        cabecera: ['Dato', 'Para qué', 'Cuándo se toma'],
        filas: [
          ['Tu nombre, cargo, área, sucursal, jefe y foto de perfil', 'Para identificarte en la app y en la web, y en tu credencial', 'Los carga RR.HH.; la foto la pones tú'],
          ['Tus marcas de entrada y salida (del reloj biométrico y del celular), con fecha y hora', 'Para calcular tu asistencia, atrasos, horas extra y descuentos', 'Cada vez que marcas'],
          ['Tu ubicación, su precisión y si el celular avisa que es simulada', 'Para que tu jefe vea dónde marcaste y acepte la marca cuando marcas fuera de la oficina', 'Solo en el momento en que tocas Marcar. Nunca en segundo plano ni con la app cerrada'],
          ['Tu foto al marcar fuera de la oficina', 'Para confirmar que eres tú quien marca', 'Solo cuando marcas afuera'],
          ['Tus solicitudes (permisos, vacaciones, anticipos, préstamos, horas extra) y sus respuestas', 'Para tramitarlas con tu jefe y RR.HH.', 'Cuando las envías'],
          ['Tus comentarios, reacciones y respuestas a encuestas en Anuncios', 'Para que funcionen los anuncios', 'Cuando participas'],
          ['Qué pantallas abres en la app y en la web, y cuándo', 'Para saber qué se usa y mejorar la app. Nunca se guarda lo que escribes', 'Mientras usas la app'],
          ['Modelo del celular, versión de la app y un identificador que crea la propia app', 'Para registrar tu celular y mandarte notificaciones', 'Al instalar y al entrar'],
        ],
      },
    },
    {
      titulo: '4. Lo que la app no hace',
      items: [
        'No usa tu ubicación en segundo plano ni cuando la app está cerrada.',
        'No lee tus contactos, mensajes, llamadas, archivos ni fotos. Solo usa la foto que tú eliges o tomas.',
        'No usa el micrófono.',
        'No recibe ni guarda tu huella: la verifica tu propio celular y la app solo recibe un "sí" o un "no".',
        'No vende ni entrega tus datos a nadie fuera de la empresa.',
      ],
    },
    {
      titulo: '5. Quién ve tus datos',
      items: [
        'Tú: todo lo tuyo, en Mi perfil y en la app.',
        'Tu jefe (y la cadena de mando por encima): tus marcas, tus marcas de afuera con la foto y la ubicación, y tus solicitudes.',
        'RR.HH. y administración: lo mismo, más tu ficha, tus vacaciones y tus descuentos, para la planilla.',
        'Sistemas: acceso técnico para soporte y respaldos.',
        'El sistema de planilla de la empresa (ERP): recibe tus marcas, permisos, vacaciones y lo aprobado para pagarte. Recibe la ubicación de tus marcas de afuera; la foto no.',
        'Fuera de la empresa, nadie, salvo que una autoridad lo pida por ley.',
      ],
    },
    {
      titulo: '6. Cuánto tiempo se guardan',
      items: [
        'La foto al marcar afuera: 90 días. Después se borra sola.',
        'El registro de qué pantallas abres: un año.',
        'Tus marcas, solicitudes, vacaciones y descuentos: mientras trabajes en la empresa y, después, el tiempo que exija la ley laboral.',
      ],
    },
    {
      titulo: '7. Tu foto de perfil',
      items: [
        'Es tuya y la pones tú, desde la app o desde la web.',
        'Debe ser una foto tuya, reciente, de frente y con la cara visible, con un estilo profesional o corporativo: la ven tus compañeros en los anuncios, en el equipo y en tu credencial.',
        'RR.HH. puede pedirte que la cambies si no cumple con esto.',
      ],
    },
    {
      titulo: '8. Buen uso',
      items: [
        'Marcas tú, por ti. Nadie marca por otra persona.',
        'No uses aplicaciones que simulen la ubicación ni fotos de otra foto. La app lo detecta y avisa a quien revisa.',
        'Lo que escribes en Anuncios respeta a los demás: nada de ofensas ni datos ajenos.',
        'El mal uso se trata según el reglamento interno de la empresa.',
      ],
    },
    {
      titulo: '9. Tus derechos',
      items: [
        'Ver y corregir tus datos: en Mi perfil, o pidiéndolo a RR.HH.',
        'Pedir una copia de tus marcas y solicitudes a RR.HH.',
        'Preguntar cualquier duda a RR.HH. o a Sistemas: sistemas@gemmatex.com.bo.',
      ],
    },
    {
      titulo: '10. Cambios en estos términos',
      parrafos: [
        'Si cambian, te los mostramos de nuevo al entrar para que los vuelvas a aceptar. La versión vigente siempre está en Mi perfil, en "Términos y privacidad".',
      ],
    },
    {
      titulo: '11. Aceptación',
      parrafos: [
        'Al tocar "Acepto y continuar" queda registrado que leíste y aceptaste estos términos, con la fecha, la hora y desde dónde lo hiciste (web o app). Lo aceptas una sola vez; RR.HH. puede ver que lo aceptaste.',
      ],
    },
  ],
};
