# Despliegue en un servidor Linux

Guía para instalar CanCha Smart-Complex en un servidor (VPS o máquina propia) con dirección fija y https.

## Requisitos
- Linux (Ubuntu 22.04/24.04 o Debian 12 recomendados), con acceso SSH y `sudo`.
- 2 GB de RAM libres como mínimo (el informe define 2 vCPU y 4 GB para la etapa piloto).
- **Puertos 80 y 443** abiertos hacia internet y sin otro servicio usándolos (ver "Si ya hay un proxy" más abajo).
- Docker (el script lo instala si no está).

## Instalación (un comando)

```bash
git clone -b integracion-real https://github.com/fabian2024-code/proyecto-de-tesis-2.0.git cancha-smart
cd cancha-smart
bash deploy/instalar.sh                      # sin dominio: usa <IP>.sslip.io
# o bien:
bash deploy/instalar.sh canchasmart.midominio.cl   # con dominio propio (registro DNS tipo A apuntando al servidor)
```

> Cuando el Pull Request se fusione, clonar desde `https://github.com/mg646203-rgb/proyecto-de-tesis-2.0.git` (rama `main`).

El script:
1. Instala Docker si falta.
2. Crea `.env` con **claves aleatorias** (base de datos, JWT, firma de QR y usuarios MQTT). Este archivo no se sube a GitHub.
3. Construye y levanta: PostgreSQL, Mosquitto, API y la web servida por **Caddy con https automático (Let's Encrypt)**.
4. Muestra la dirección final y la clave MFA del dueño.

## Qué queda expuesto a internet
| Servicio | Expuesto | Cómo |
|---|---|---|
| Web y gemelo 3D | Sí | Caddy, https 443 |
| API REST | Sí, solo `/api/*` | A través de Caddy (https) |
| Broker MQTT | Solo WebSockets `/mqtt` | A través de Caddy (wss); con usuario y contraseña + ACL |
| PostgreSQL | **No** | Solo red interna de Docker |
| MQTT TCP 1883 | **No** | Solo red interna de Docker |

## Comandos útiles
```bash
docker compose -f docker-compose.prod.yml ps          # estado
docker compose -f docker-compose.prod.yml logs -f     # logs en vivo
docker compose -f docker-compose.prod.yml down        # detener (los datos quedan)
git pull && bash deploy/instalar.sh                   # actualizar a la última versión
```

Ver los datos guardados:
```bash
docker compose -f docker-compose.prod.yml exec postgres psql -U cancha_admin -d cancha_smart -c "SELECT codigo, fecha, hora_inicio, estado FROM reserva;"
```

## Si ya hay un proxy (Nginx, Caddy, Traefik) usando 80/443
Editar `.env` y cambiar:
```
SITE_ADDRESS=:80
HTTP_PORT=8088
HTTPS_PORT=8443
```
Luego `bash deploy/instalar.sh` y en el proxy existente agregar un subdominio que reenvíe a `http://localhost:8088`
(con soporte de WebSockets para `/mqtt` y sin buffer para `/api/v1/stream`). En Nginx:
```nginx
location / {
    proxy_pass http://127.0.0.1:8088;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_buffering off;
}
```

## Cuentas de demostración
Los botones de prueba del login usan las contraseñas `SEED_*_PASSWORD` de `.env`
(por defecto las mismas del README). Para una instalación real, cambiarlas **antes** de la primera ejecución.
