#!/bin/sh
# Genera el archivo de contraseñas del broker a partir de las variables de entorno.
set -e
PASSWD=/mosquitto/data/passwd
rm -f "$PASSWD"
touch "$PASSWD"
mosquitto_passwd -b "$PASSWD" api "$MQTT_API_PASSWORD"
mosquitto_passwd -b "$PASSWD" gemelo "$MQTT_GEMELO_PASSWORD"
mosquitto_passwd -b "$PASSWD" esp32 "$MQTT_ESP32_PASSWORD"
chown mosquitto:mosquitto "$PASSWD" 2>/dev/null || true
chmod 0700 "$PASSWD"
exec mosquitto -c /mosquitto/config/mosquitto.conf
