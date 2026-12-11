# CanCha Smart-Complex

Plataforma de **gestión integral** para el recinto piloto (cancha de baby fútbol, Club Deportivo Chillán Oriente):
reservas en línea, ticket QR, validación en el acceso, control de puerta e iluminación por **MQTT**, y panel para el dueño.
El prototipo de hardware es un **gemelo digital 3D** que se comporta como el controlador del recinto: recibe las órdenes MQTT de la API, las ejecuta y las confirma.
Opcionalmente, el **ESP32** (`firmware/`) puede obedecer las mismas órdenes al mismo tiempo.

## Arquitectura

```
 Jugador (PWA)          Funcionario / Dueño (PWA)
   reserva + paga          lector QR · operación · panel
        │                         │
        └────────── HTTPS/REST ───┴──── SSE (eventos en vivo)
                        │
                 API Node.js + Express ──── PostgreSQL 16
                        │  publica órdenes / recibe ack
                        ▼
               Broker MQTT (Mosquitto)
                ├── WebSockets :9001 ──► Gemelo digital 3D (navegador)
                └── TCP :1883 ─────────► ESP32 (opcional, maqueta física)
```

| Componente | Carpeta | Tecnología |
|---|---|---|
| Plataforma web (PWA) | `src/`, `index.html` | React 19 + Vite |
| Gemelo digital 3D | `gemelo.html`, `src/gemelo/` | Three.js + MQTT.js |
| API REST | `backend/` | Node.js 20, Express, pg, mqtt |
| Base de datos | `database/schema.sql` | PostgreSQL 16 |
| Broker MQTT | `mosquitto/` | Eclipse Mosquitto 2 (usuarios + ACL) |
| Firmware | `firmware/` | ESP32 (Arduino), PubSubClient |
| Pruebas | `tests/` | `node:test` contra la API real |

## Cómo ejecutarlo

### Opción A · Todo con Docker (recomendada)

```bash
docker compose up --build
```

- Web: http://localhost:5173
- Gemelo 3D: http://localhost:5173/gemelo.html
- Estado de la API: http://localhost:5173/api/v1/health

Desde un **celular** en la misma WiFi se usa `https://IP-DEL-PC:5174` (certificado de prueba: aceptar el aviso una vez). El https es necesario para que el lector QR use la cámara en vivo.

La web reenvía `/api` a la API y `/mqtt` al broker (proxy de Vite), así el navegador usa un solo puerto (5173) para todo.

La primera vez, el log de la API muestra la **clave MFA del dueño**: agrégala a Google Authenticator
(“Ingresar clave de configuración”) para poder entrar al panel del dueño.

```bash
docker compose logs api | grep -A2 "Clave MFA"
```

### Opción B · Sin Docker para la web

```bash
docker compose up -d postgres mosquitto api   # base de datos, broker y API
npm install
npm run dev                                   # web en http://localhost:5173
```

### Cuentas de prueba

| Rol | Correo | Contraseña |
|---|---|---|
| Jugador | jugador@canchasmart.cl | Jugador2026! |
| Funcionario | funcionario@canchasmart.cl | Staff2026! |
| Dueño (con MFA) | dueno@canchasmart.cl | Dueno2026! + código de la app |

> Cambiar estas contraseñas y los secretos de `.env.example` antes de cualquier instalación real.

## Desplegar en un servidor con dirección fija

`bash deploy/instalar.sh [dominio]` en un servidor Linux con Docker: claves aleatorias, base de datos y broker sin puertos expuestos y https automático. Guía completa en `docs/DESPLIEGUE_SERVIDOR.md`.

## Publicar en internet gratis (para la demostración)

Con el sistema encendido, en Windows: `scripts/windows/PUBLICAR_EN_INTERNET.bat`.
Usa un *Cloudflare Quick Tunnel* (sin cuenta ni costo): entrega una dirección pública
`https://….trycloudflare.com` con certificado válido, accesible desde cualquier celular,
y abre una página con un QR (`/#/celular`) para que los asistentes entren escaneándolo.
La dirección cambia cada vez y el equipo que ejecuta el sistema debe permanecer encendido.
La arquitectura de producción definida en el informe es una máquina virtual en Google Cloud.

## Flujo de la demostración

1. Abrir el **gemelo 3D** en una pestaña (debe decir “Conectado al broker MQTT”).
2. Entrar como **jugador** → *Reservar* → elegir el horario actual → *Pagar*.
3. Ir a *Mi ticket QR* (en el celular, o en la misma pantalla).
4. En otra ventana entrar como **funcionario** → *Lector QR* → activar la cámara y mostrar el QR (o pegar el código).
5. La API valida el ticket, publica `cancha/1/cmd/puerta` y `cancha/1/cmd/luces`, el gemelo abre la puerta, enciende las luces
   y confirma (ack). El lector muestra la latencia medida.
6. En *Operación* se ve el registro (accesos + órdenes MQTT con su ack) y en el *Panel del dueño* los indicadores del día.
7. Al terminar el horario de la reserva, la API apaga las luces automáticamente y la reserva pasa a *Finalizada*
   (o a *No asistió* si nunca ingresó).

## Pruebas automáticas (evidencia de los casos de prueba)

Con la API, la base de datos y el broker encendidos:

```bash
npm run test:api
```

| Prueba | Qué demuestra |
|---|---|
| CP-01 | 20 solicitudes simultáneas por el mismo horario → solo 1 se confirma (índice único parcial en PostgreSQL) |
| CP-02 | El dueño no puede guardar tarifas inválidas |
| CP-03 | QR válido en su horario → puerta y luces confirmadas por MQTT (mide la latencia) |
| CP-04 | QR falsificado o alterado → rechazado (firma HMAC-SHA256) |
| CP-05 | QR de otra fecha → rechazado |
| CP-06 | Un jugador no puede validar accesos ni controlar la puerta (roles) |
| Seguridad | El dueño necesita MFA (TOTP); bloqueo de cuenta tras 5 intentos fallidos |
| Pago | Un pago rechazado libera el horario |

CP-03 necesita que exista un bloque libre en la hora actual, por lo que se debe ejecutar en horario de atención (08:00–23:00).

## Decisiones técnicas que conviene saber explicar

- **Dobles reservas:** el índice único parcial `uq_reserva_bloque_vigente` impide que dos reservas vigentes ocupen el mismo bloque.
  Aunque lleguen solicitudes simultáneas, PostgreSQL acepta solo una y la API responde 409 a las demás. Esto reemplaza a Redis.
- **Bloqueo durante el pago:** la reserva queda en `pendiente_pago` por 10 minutos; si no se paga, expira y el horario se libera.
- **Ticket QR:** `CS1.<código>.<firma>`. La firma HMAC impide falsificarlo; el horario y el estado se validan en la base de datos.
  Se puede ingresar desde 15 minutos antes (configurable por el dueño) hasta el fin del bloque, y se permite reingresar dentro del horario.
- **MQTT con confirmación:** cada orden lleva un `id`; el dispositivo responde un ack con ese `id` y la API guarda la latencia en `comando_iot`.
  Si nadie confirma en 3 s, queda registrado como “sin confirmar”.
- **Presencia de dispositivos:** cada dispositivo publica `online=1` y deja un *Last Will* `online=0`, así la web sabe si está conectado.
- **Mínimo privilegio en el broker:** usuarios separados (`api`, `esp32`, `gemelo`) con ACL; un dispositivo no puede publicar órdenes.
- **Pago:** la pasarela es **simulada** en el prototipo (se guarda en la tabla `pago` como `pasarela_simulada`).
  La integración real con Webpay Plus (ambiente de integración de Transbank) queda como trabajo de implementación.
- **TLS:** en desarrollo el broker usa TCP/WebSockets sin cifrar dentro de la red local; ver `docs/TLS.md` para habilitar MQTT sobre TLS.

## Tópicos MQTT

| Tópico | Sentido | Contenido |
|---|---|---|
| `cancha/{id}/cmd/puerta` | API → dispositivos | `{id, accion: abrir/cerrar, cierreAutoSeg, reserva}` |
| `cancha/{id}/cmd/luces` | API → dispositivos | `{id, accion: encender/apagar, reserva}` |
| `cancha/{id}/ack` | dispositivo → API | `{id, dispositivo, ok}` |
| `cancha/{id}/estado/{disp}` | dispositivo → API (retenido) | `{puerta, luces, tipo}` |
| `cancha/{id}/online/{disp}` | dispositivo → API (retenido, LWT) | `1` / `0` |

## Nota sobre GitHub Pages

El workflow `deploy.yml` publica solo la parte web estática. Sin la API, la base de datos y el broker, esa versión no puede iniciar sesión.
Para la demostración se usa `docker compose up`.
