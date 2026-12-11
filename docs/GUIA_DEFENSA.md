# Guía para la defensa · qué cambió y cómo explicarlo

## Qué cambió respecto de la versión anterior del repositorio

| Antes | Ahora |
|---|---|
| Todo se guardaba en el `localStorage` del navegador; el frontend nunca llamaba a la API | La web usa la API REST para todo; los datos viven en PostgreSQL |
| La API guardaba datos en arreglos en memoria y no usaba PostgreSQL | La API usa PostgreSQL (`pg`), aplica `schema.sql` al iniciar y crea los datos iniciales |
| “MQTT conectado” era un texto en pantalla, sin conexión real | La API publica órdenes reales en Mosquitto y espera el ack del dispositivo |
| Horarios ocupados generados al azar | La disponibilidad sale de las reservas reales |
| QR “rotativo” aleatorio que nadie verificaba | Ticket firmado con HMAC, validado contra la base de datos y el horario |
| MFA con un código fijo (482910) | TOTP real (RFC 6238) con Google Authenticator |
| Contraseñas en texto plano en el navegador | Contraseñas con `scrypt` en PostgreSQL, JWT con expiración, bloqueo tras 5 intentos |
| Varios recintos de Ñuble (modelo multi-cliente) | Un solo recinto: el cliente piloto (Modalidad A) |
| VAN con la inversión de la cancha ($60 M) dentro de la web | Se quitó; la evaluación económica va en la planilla Excel del informe |
| Gemelo 3D con botones propios, sin conexión | El gemelo es un dispositivo MQTT: solo se mueve cuando la API lo ordena |

## Preguntas probables de la comisión y cómo responder

**¿Cómo evitan las dobles reservas sin Redis?**
Con un índice único parcial en PostgreSQL sobre (cancha, fecha, hora) para los estados vigentes. Si dos personas reservan a la vez,
la base de datos acepta una sola inserción y la otra recibe error 23505, que la API traduce a 409. Lo demuestra la prueba CP-01
(20 solicitudes simultáneas → 1 creada, 19 rechazadas).

**¿Qué pasa si alguien copia o modifica un QR?**
El QR lleva una firma HMAC-SHA256 calculada con un secreto que solo conoce el servidor. Si se altera, la firma no calza (CP-04).
Si se copia, solo sirve dentro del horario de esa reserva (desde 15 min antes hasta el fin del bloque) y queda registrado cada ingreso.

**¿Cómo saben que la puerta realmente se abrió?**
Cada orden MQTT lleva un identificador; el dispositivo responde un ack con ese mismo identificador. La API guarda la hora de envío,
la de confirmación y la latencia en la tabla `comando_iot`. Si nadie confirma en 3 segundos queda marcado como “sin confirmar”.

**¿Por qué un gemelo digital y no la maqueta?**
El gemelo usa exactamente el mismo protocolo, tópicos y permisos que el ESP32 (el firmware está en `firmware/`). Para la API no hay
diferencia entre uno y otro: ambos son dispositivos suscritos a `cancha/1/cmd/#`. Esto permite validar toda la integración
reserva → QR → API → MQTT → actuador sin depender del montaje físico. [Confirmar con el profesor que acepta el prototipo digital.]

**¿Qué pasa si se cae internet o la plataforma?**
El dueño mencionó que ya cuenta con un modo manual (WhatsApp y atención presencial). El sistema tiene control manual de respaldo
en la pantalla *Operación* (abrir/cerrar puerta y luces) y registra quién lo usó.

**¿El pago es real?**
No: en el prototipo la pasarela es simulada y se indica así en la pantalla y en la base de datos. La integración con Webpay Plus
se haría en el ambiente de integración de Transbank como parte de la implementación.

**¿Cómo responde a la preocupación del dueño por perder clientes?**
La tolerancia de ingreso (minutos antes de la hora) es configurable por el dueño; dentro del horario se permite reingresar,
y el funcionario puede abrir manualmente si un cliente llega sin QR.

## Sugerencia para repartir los commits

Para que el repositorio muestre el trabajo de cada integrante, pueden subir los cambios en partes, por ejemplo:

1. Base de datos y API (`database/`, `backend/`)
2. Broker MQTT, gemelo 3D y firmware (`mosquitto/`, `gemelo.html`, `src/gemelo/`, `firmware/`)
3. Páginas de la web (`src/pages/`, `src/services/`, `src/components/`)
4. Docker, pruebas y documentación (`docker-compose.yml`, `Dockerfile.api`, `tests/`, `docs/`, `README.md`)

Cada integrante debería poder ejecutar el proyecto y explicar su parte sin leer el código.

## Uso de IA (para la declaración que pide el profesor)

Este código se desarrolló con apoyo de un asistente de IA (Claude) y fue ejecutado y probado por el equipo.
Registren en la matriz de prompts qué se pidió, qué se revisó y qué se modificó.
