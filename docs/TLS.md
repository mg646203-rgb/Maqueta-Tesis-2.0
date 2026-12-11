# Habilitar MQTT sobre TLS (puerto 8883)

En el prototipo el broker funciona dentro de la red local sin cifrado. Para una instalación real:

1. Generar una CA propia y el certificado del broker:

```bash
mkdir -p mosquitto/certs && cd mosquitto/certs
openssl req -x509 -newkey rsa:2048 -days 825 -nodes -keyout ca.key -out ca.crt -subj "/CN=CanCha Smart CA"
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=broker.local"
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 825
```

2. Descomentar el bloque `listener 8883` de `mosquitto/mosquitto.conf` y montar `mosquitto/certs` en `/mosquitto/certs`.
3. En la API: `MQTT_URL=mqtts://mosquitto:8883` y `MQTT_CA_FILE=/ruta/ca.crt`.
4. En el ESP32: usar `WiFiClientSecure` con `setCACert(ca_crt)` y puerto 8883.
5. Para el gemelo en el navegador se necesita WebSockets seguros (`wss://`) detrás de un proxy con certificado válido.

Nunca subir `ca.key` ni `server.key` al repositorio.
