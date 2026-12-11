// Canal de eventos en vivo hacia la web (Server-Sent Events).
const clients = new Set();

export function addClient(res, user) {
  const client = { res, user };
  clients.add(client);
  return () => clients.delete(client);
}

// type: 'dispositivo' | 'acceso' | 'comando' | 'reserva'
export function broadcast(type, data, { onlyStaff = false } = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) {
    if (onlyStaff && c.user.role === 'player') continue;
    c.res.write(msg);
  }
}

setInterval(() => {
  for (const c of clients) c.res.write(': ping\n\n');
}, 25000).unref();
