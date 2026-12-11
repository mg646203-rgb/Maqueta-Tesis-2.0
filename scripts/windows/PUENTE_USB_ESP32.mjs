import net from 'node:net';
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const MQTT_HOST = process.env.MQTT_HOST || '127.0.0.1';
const MQTT_PORT = Number(process.env.MQTT_PORT || 1883);
const MQTT_USER = process.env.MQTT_USER || 'esp32';
const MQTT_PASS = process.env.MQTT_PASS || 'esp32_dev_pass';
const CANCHA_ID = process.env.CANCHA_ID || '1';
const DEVICE_ID = process.env.DEVICE_ID || 'ESP32-PILOTO-01';
const COM_PORT = process.env.COM_PORT || 'COM3';

const T = {
  cmd: `cancha/${CANCHA_ID}/cmd/#`,
  ack: `cancha/${CANCHA_ID}/ack`,
  estado: `cancha/${CANCHA_ID}/estado/${DEVICE_ID}`,
  online: `cancha/${CANCHA_ID}/online/${DEVICE_ID}`,
};

function encStr(str) {
  const b = Buffer.from(String(str), 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length, 0);
  return Buffer.concat([len, b]);
}

function encRemLen(n) {
  const out = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return Buffer.from(out);
}

function pkt(typeAndFlags, body) {
  return Buffer.concat([Buffer.from([typeAndFlags]), encRemLen(body.length), body]);
}

function buildConnect() {
  const vh = Buffer.concat([
    encStr('MQTT'),
    Buffer.from([0x04, 0xee, 0x00, 0x1e]), // v3.1.1, user+pass+willRetain+willQoS1+will+clean, keepalive 30s
  ]);
  const payload = Buffer.concat([
    encStr(DEVICE_ID),
    encStr(T.online),
    encStr('0'),
    encStr(MQTT_USER),
    encStr(MQTT_PASS),
  ]);
  return pkt(0x10, Buffer.concat([vh, payload]));
}

function buildSubscribe(packetId, topicFilter) {
  const pid = Buffer.alloc(2);
  pid.writeUInt16BE(packetId, 0);
  return pkt(0x82, Buffer.concat([pid, encStr(topicFilter), Buffer.from([0x01])]));
}

function buildPublish(topic, payloadStr, retain = false) {
  const flags = retain ? 0x31 : 0x30;
  return pkt(flags, Buffer.concat([encStr(topic), Buffer.from(String(payloadStr), 'utf8')]));
}

let serialSock = null;
let serialBuf = '';
let localState = { puerta: 'cerrada', luces: 'off', tipo: 'ESP32' };
let mqttSock = null;
let mqttConnected = false;

function mqttPublish(topic, payload, retain = false) {
  if (!mqttSock || !mqttConnected) return;
  mqttSock.write(buildPublish(topic, payload, retain));
}

function sendSerial(ch) {
  if (!serialSock || serialSock.destroyed) return false;
  serialSock.write(String(ch));
  return true;
}

function handleMqttMessage(topic, payloadText) {
  let cmd;
  try {
    cmd = JSON.parse(payloadText);
  } catch {
    return;
  }
  const accion = cmd.accion || '';
  let ok = true;

  if (topic.endsWith('/cmd/puerta') && accion === 'abrir') {
    const seg = Number(cmd.cierreAutoSeg || 0);
    ok = sendSerial(seg > 0 ? 'P' : 'O');
    localState.puerta = 'abierta';
  } else if (topic.endsWith('/cmd/puerta') && accion === 'cerrar') {
    ok = sendSerial('C');
    localState.puerta = 'cerrada';
  } else if (topic.endsWith('/cmd/luces') && accion === 'encender') {
    ok = sendSerial('L');
    localState.luces = 'on';
  } else if (topic.endsWith('/cmd/luces') && accion === 'apagar') {
    ok = sendSerial('A');
    localState.luces = 'off';
  } else {
    ok = false;
  }

  console.log(`[WEB -> ESP32] ${topic} (${accion}) -> ${ok ? 'OK' : 'ERROR'}`);
  mqttPublish(T.ack, JSON.stringify({ id: cmd.id || '', dispositivo: DEVICE_ID, ok }), false);
  mqttPublish(T.estado, JSON.stringify(localState), true);
}

function connectMqtt() {
  let rx = Buffer.alloc(0);
  let pingTimer = null;

  mqttSock = net.createConnection({ host: MQTT_HOST, port: MQTT_PORT }, () => {
    mqttSock.write(buildConnect());
  });

  mqttSock.on('data', (chunk) => {
    rx = Buffer.concat([rx, chunk]);
    while (rx.length >= 2) {
      const header = rx[0];
      let mult = 1;
      let remLen = 0;
      let pos = 1;
      let complete = true;
      let b;
      do {
        if (pos >= rx.length) {
          complete = false;
          break;
        }
        b = rx[pos++];
        remLen += (b & 127) * mult;
        mult *= 128;
      } while ((b & 128) !== 0);

      if (!complete || rx.length < pos + remLen) break;

      const body = rx.subarray(pos, pos + remLen);
      rx = rx.subarray(pos + remLen);

      const type = header >> 4;
      if (type === 2) {
        if (body[1] === 0) {
          mqttConnected = true;
          console.log(`[MQTT] Conectado a ${MQTT_HOST}:${MQTT_PORT} como ${DEVICE_ID}`);
          mqttSock.write(buildSubscribe(1, T.cmd));
          mqttPublish(T.online, '1', true);
          mqttPublish(T.estado, JSON.stringify(localState), true);
          pingTimer = setInterval(() => {
            if (mqttSock && mqttConnected) mqttSock.write(Buffer.from([0xc0, 0x00]));
          }, 15000);
        } else {
          console.error(`[MQTT] Conexion rechazada (codigo ${body[1]})`);
        }
      } else if (type === 3) {
        const qos = (header >> 1) & 0x03;
        const topicLen = body.readUInt16BE(0);
        let p = 2;
        const topic = body.subarray(p, p + topicLen).toString('utf8');
        p += topicLen;
        if (qos > 0) {
          const pid = body.subarray(p, p + 2);
          p += 2;
          mqttSock.write(Buffer.concat([Buffer.from([0x40, 0x02]), pid]));
        }
        const payloadText = body.subarray(p).toString('utf8');
        handleMqttMessage(topic, payloadText);
      }
    }
  });

  mqttSock.on('close', () => {
    mqttConnected = false;
    if (pingTimer) clearInterval(pingTimer);
    console.log('[MQTT] Desconectado, reintentando en 3 s...');
    setTimeout(connectMqtt, 3000);
  });

  mqttSock.on('error', (err) => {
    console.error(`[MQTT] Error: ${err.message}`);
  });
}

// Puente TCP local sin buffering hacia COM3 (PowerShell SerialPort)
const serialBridgeServer = net.createServer((sock) => {
  serialSock = sock;
  sock.setNoDelay(true);
  console.log(`[COM] ${COM_PORT} abierto y enlazado sin buffering.`);

  sock.on('data', (chunk) => {
    serialBuf += chunk.toString('utf8');
    let idx;
    while ((idx = serialBuf.indexOf('\n')) >= 0) {
      const line = serialBuf.slice(0, idx).replace(/\r$/, '');
      serialBuf = serialBuf.slice(idx + 1);
      if (line.startsWith('ESTADO:')) {
        try {
          localState = JSON.parse(line.slice(7));
          mqttPublish(T.estado, JSON.stringify(localState), true);
        } catch {}
      }
      if (line.trim() && !line.startsWith('Conectando a MQTT') && !line.startsWith('Sin WiFi, reintentando') && !line.startsWith('fallo (codigo')) {
        console.log(`[ESP32] ${line}`);
      }
    }
  });
});

serialBridgeServer.listen(0, '127.0.0.1', () => {
  const { port: tcpPort } = serialBridgeServer.address();
  console.log(`[PUENTE] Abriendo ${COM_PORT} a 115200 baudios...`);

  const psScript = `
$port = New-Object System.IO.Ports.SerialPort '${COM_PORT}',115200,None,8,One
$port.ReadTimeout = 20
$port.DtrEnable = $false
$port.RtsEnable = $false
$port.Open()
$tcp = New-Object System.Net.Sockets.TcpClient('127.0.0.1', ${tcpPort})
$tcp.NoDelay = $true
$stream = $tcp.GetStream()
$buf = New-Object byte[] 256
try {
  while ($tcp.Connected) {
    if ($stream.DataAvailable) {
      $n = $stream.Read($buf, 0, $buf.Length)
      if ($n -gt 0) {
        $s = [System.Text.Encoding]::UTF8.GetString($buf, 0, $n)
        $port.Write($s)
      }
    }
    if ($port.BytesToRead -gt 0) {
      $txt = $port.ReadExisting()
      if ($txt) {
        $b = [System.Text.Encoding]::UTF8.GetBytes($txt)
        $stream.Write($b, 0, $b.Length)
        $stream.Flush()
      }
    }
    Start-Sleep -Milliseconds 15
  }
} finally {
  if ($port.IsOpen) { $port.Close() }
  if ($tcp) { $tcp.Close() }
}
`;

  const ps = spawn('powershell.exe', ['-NoProfile', '-Command', psScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  ps.stderr.on('data', (d) => {
    const msg = d.toString('utf8').trim();
    if (msg) console.error(`[COM ERROR] ${msg}`);
  });
  ps.on('exit', (code) => {
    console.error(`[COM] Proceso serial terminado (codigo ${code}).`);
    process.exit(code || 1);
  });

  connectMqtt();
});

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log('Controles manuales en esta ventana: 1=Todo, O=Abrir, C=Cerrar, L=Luces ON, A=Luces OFF');
rl.on('line', (line) => {
  const ch = line.trim()[0];
  if (ch) sendSerial(ch);
});

process.on('SIGINT', () => {
  try {
    mqttPublish(T.online, '0', true);
    serialSock?.destroy();
  } catch {}
  setTimeout(() => process.exit(0), 200);
});
