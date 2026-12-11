// =====================================================================
// CanCha Smart-Complex · Firmware ESP32 (dispositivo físico opcional)
// Usa los MISMOS tópicos MQTT que el gemelo digital 3D, por lo que ambos
// pueden obedecer las órdenes de la API al mismo tiempo.
//
// Cableado (maqueta):
//   Servo de la puerta ........ GPIO13
//   LED amarillo indicador .... GPIO18
//   Módulo de 4 relés ......... GPIO25 (luces K1), GPIO26 (luces K2),
//                               GPIO27 (cerradura), GPIO14 (reserva)
//   Los relés se activan con LOW.
//
// Librerías: PubSubClient (Nick O'Leary) y ESP32Servo.
// =====================================================================
#include <WiFi.h>
#include <PubSubClient.h>
#include <ESP32Servo.h>

// ---------- Configuración (cambiar antes de cargar) ----------
const char* WIFI_SSID   = "TU_RED_WIFI";
const char* WIFI_PASS   = "TU_PASSWORD_WIFI";
const char* MQTT_HOST   = "192.168.1.100";   // IP del PC donde corre docker compose
const int   MQTT_PORT   = 1883;
const char* MQTT_USER   = "esp32";
const char* MQTT_PASS   = "esp32_dev_pass";
const char* CANCHA_ID   = "1";
const char* DEVICE_ID   = "ESP32-PILOTO-01";

// ---------- Pines ----------
const int PIN_SERVO     = 13;
const int PIN_LED       = 18;
const int PIN_RELE_K1   = 25;
const int PIN_RELE_K2   = 26;
const int PIN_RELE_LOCK = 27;
const int PIN_RELE_AUX  = 14;
const int RELE_ON  = LOW;
const int RELE_OFF = HIGH;

WiFiClient net;
PubSubClient mqtt(net);
Servo puerta;

String tCmd, tAck, tEstado, tOnline;
bool puertaAbierta = false;
bool lucesOn = false;
unsigned long cierreEn = 0;   // millis() en que la puerta debe cerrarse (0 = no programado)

// Extrae el valor de un campo de texto de un JSON simple: "campo":"valor"
String jsonStr(const String& json, const char* campo) {
  String clave = String("\"") + campo + "\":\"";
  int i = json.indexOf(clave);
  if (i < 0) return "";
  i += clave.length();
  int f = json.indexOf('"', i);
  return f < 0 ? "" : json.substring(i, f);
}

// Extrae un número: "campo":5
long jsonNum(const String& json, const char* campo) {
  String clave = String("\"") + campo + "\":";
  int i = json.indexOf(clave);
  if (i < 0) return 0;
  return json.substring(i + clave.length()).toInt();
}

void publicarEstado() {
  String e = String("{\"puerta\":\"") + (puertaAbierta ? "abierta" : "cerrada") +
             "\",\"luces\":\"" + (lucesOn ? "on" : "off") + "\",\"tipo\":\"ESP32\"}";
  mqtt.publish(tEstado.c_str(), e.c_str(), true);
}

void moverPuerta(bool abrir) {
  digitalWrite(PIN_RELE_LOCK, abrir ? RELE_ON : RELE_OFF);
  puerta.write(abrir ? 90 : 0);
  digitalWrite(PIN_LED, abrir ? HIGH : LOW);
  puertaAbierta = abrir;
}

void luces(bool on) {
  digitalWrite(PIN_RELE_K1, on ? RELE_ON : RELE_OFF);
  digitalWrite(PIN_RELE_K2, on ? RELE_ON : RELE_OFF);
  lucesOn = on;
}

void onMessage(char* topic, byte* payload, unsigned int length) {
  String msg;
  for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];
  String t = String(topic);
  String accion = jsonStr(msg, "accion");
  bool ok = true;

  if (t.endsWith("/cmd/puerta") && accion == "abrir") {
    moverPuerta(true);
    long seg = jsonNum(msg, "cierreAutoSeg");
    cierreEn = seg > 0 ? millis() + seg * 1000UL : 0;
  } else if (t.endsWith("/cmd/puerta") && accion == "cerrar") {
    moverPuerta(false);
    cierreEn = 0;
  } else if (t.endsWith("/cmd/luces")) {
    luces(accion == "encender");
  } else {
    ok = false;
  }

  // Confirmación a la API (permite medir la latencia de cada orden).
  String ack = String("{\"id\":\"") + jsonStr(msg, "id") + "\",\"dispositivo\":\"" + DEVICE_ID +
               "\",\"ok\":" + (ok ? "true" : "false") + "}";
  mqtt.publish(tAck.c_str(), ack.c_str());
  publicarEstado();
  Serial.println("Orden: " + t + " -> " + accion);
}

void conectarMqtt() {
  while (!mqtt.connected()) {
    Serial.print("Conectando a MQTT... ");
    // Last Will: si el ESP32 se desconecta, el broker publica online=0.
    if (mqtt.connect(DEVICE_ID, MQTT_USER, MQTT_PASS, tOnline.c_str(), 1, true, "0")) {
      Serial.println("ok");
      mqtt.subscribe(tCmd.c_str(), 1);
      mqtt.publish(tOnline.c_str(), "1", true);
      publicarEstado();
    } else {
      Serial.printf("fallo (rc=%d), reintento en 3 s\n", mqtt.state());
      delay(3000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  tCmd    = String("cancha/") + CANCHA_ID + "/cmd/#";
  tAck    = String("cancha/") + CANCHA_ID + "/ack";
  tEstado = String("cancha/") + CANCHA_ID + "/estado/" + DEVICE_ID;
  tOnline = String("cancha/") + CANCHA_ID + "/online/" + DEVICE_ID;

  int reles[] = {PIN_RELE_K1, PIN_RELE_K2, PIN_RELE_LOCK, PIN_RELE_AUX};
  for (int p : reles) { pinMode(p, OUTPUT); digitalWrite(p, RELE_OFF); }
  pinMode(PIN_LED, OUTPUT);
  puerta.attach(PIN_SERVO);
  moverPuerta(false);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Conectando a WiFi");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println(" ok, IP: " + WiFi.localIP().toString());

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setKeepAlive(30);
}

void loop() {
  if (!mqtt.connected()) conectarMqtt();
  mqtt.loop();

  // Cierre automático sin bloquear el loop (no se usa delay()).
  if (cierreEn && (long)(millis() - cierreEn) >= 0) {
    moverPuerta(false);
    cierreEn = 0;
    publicarEstado();
  }
}
