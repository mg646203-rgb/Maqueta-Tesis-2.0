export const LEGAL_VERSION = '2026.4';
export const LEGAL_UPDATED_AT = '26 de noviembre de 2026';

export const LEGAL_DOCUMENTS = {
  terms: {
    id: 'terms',
    title: 'Términos de Uso y Reglamento del Recinto',
    subtitle:
      'Normas de reserva, tarifas, acceso QR y cancelaciones (Ley N.° 19.496)',
    sections: [
      {
        heading: '1. Registro, Bloqueo Temporal y Transparencia de Precio',
        body: [
          'CanCha Smart-Complex gestiona las reservas en línea de la cancha de baby fútbol del recinto piloto en Chillán, aplicando las tarifas por franja horaria (valle y punta) que define el dueño del recinto.',
          'Al seleccionar un horario libre, el sistema bloquea temporalmente la franja por 15 minutos mientras completas el pago en la pasarela en línea. El precio final en CLP se informa antes de pagar y se emite comprobante digital al confirmarse la transacción (Ley N.° 19.496).',
        ],
      },
      {
        heading: '2. Calzado y Uso de Instalaciones',
        body: [
          'En todas las canchas de pasto sintético es obligatorio usar zapatillas de baby fútbol o suela turf de goma. No se permite el ingreso con estoperoles metálicos ni de aluminio.',
          'No está permitido fumar, encender fuego, ingresar envases de vidrio ni consumir bebidas alcohólicas dentro de la cancha o camarines.',
        ],
      },
      {
        heading: '3. Ingreso QR, Iluminación Automática y Respaldo',
        body: [
          'El código QR generado tras el pago habilita la cerradura electromagnética del recinto y activa el contactor de iluminación LED durante tu bloque horario. Los códigos QR vencidos o de otras reservas son rechazados por el controlador ESP32.',
          'Ante cortes de conectividad en el predio, el controlador opera con su lista local de respaldo sincronizada cada 15 minutos o con apertura manual asistida por el funcionario de turno.',
        ],
      },
      {
        heading: '4. Cancelaciones y Reprogramación',
        body: [
          'Puedes cancelar tu reserva desde la plataforma según las reglas definidas por el dueño del complejo (hasta 12 horas antes sin costo). Al anularse, la franja horaria queda liberada de inmediato para otros jugadores.',
        ],
      },
    ],
  },
  privacy: {
    id: 'privacy',
    title: 'Privacidad, Seguridad y Sensores IoT',
    subtitle:
      'Tratamiento de datos personales conforme a la Ley N.° 21.719 y alcance de sensores PIR',
    sections: [
      {
        heading: '1. Datos Personales y Cifrado (Ley N.° 21.719)',
        body: [
          'Recolectamos únicamente nombre completo, correo electrónico y teléfono de contacto para gestionar tus reservas, emitir comprobantes y habilitar tu pase de acceso QR.',
          'Toda comunicación viaja cifrada mediante TLS 1.2+ (HTTPS 443 y MQTT 8883), las contraseñas se protegen mediante hash seguro y los accesos administrativos del dueño cuentan con autenticación multifactor (MFA TOTP).',
        ],
      },
      {
        heading: '2. Alcance de los Sensores de Ocupación (PIR)',
        body: [
          'Las canchas incorporan dos sensores PIR de presencia conectados al controlador ESP32 en gabinete estanco IP65 exclusivamente para medir ocupación real por franja y calibrar la iluminación y tarificación.',
          'Estos sensores detectan presencia infrarroja pasiva sin grabar video, capturar audio ni realizar reconocimiento facial o biométrico.',
        ],
      },
      {
        heading: '3. Derechos del Titular y Contacto en Chillán',
        body: [
          'Puedes solicitar acceso, rectificación o eliminación de tus datos personales conforme a la Ley N.° 21.719 escribiendo a privacidad@canchasmart.cl o en la administración del complejo piloto en Chillán.',
        ],
      },
    ],
  },
};
