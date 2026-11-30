// A WebSocket carries the UDP discovery datagrams and TCP streams of a virtual
// LAN. Emscripten synchronously proxies socket operations to the page thread.
addToLibrary({
  $H4RelaySockets: {
    ws: null,
    ip: 0,
    next: 1,
    sockets: null,
    pending: [],
    write(message) {
      const socket = this.ws;
      if (!socket || socket.readyState > WebSocket.OPEN) return false;
      const text = JSON.stringify(message);
      if (socket.readyState === WebSocket.CONNECTING) {
        if (this.pending.length >= 256) return false;
        this.pending.push(text);
      } else {
        if (socket.bufferedAmount > 32 * 1024 * 1024) return false;
        socket.send(text);
      }
      return true;
    },
    open() {
      this.sockets ??= new Map();
      if (this.ws && this.ws.readyState <= WebSocket.OPEN) return true;
      const url = new URLSearchParams(location.hash.slice(1)).get('relay');
      if (!url || !/^wss?:\/\//i.test(url)) {
        console.warn('ReHoMM4 multiplayer requires a WebSocket relay URL in #relay=');
        return false;
      }
      try {
        const connection = new WebSocket(url);
        this.ws = connection;
        this.pending = [];
        connection.onopen = () => {
          for (const text of this.pending) connection.send(text);
          this.pending = [];
        };
        connection.onmessage = ({data}) => {
          if (this.ws !== connection) return;
          const packet = JSON.parse(data);
          const socket = this.sockets.get(packet.fd);
          if (packet.op === 'address') this.ip = packet.ip;
          else if (!socket || socket.connection !== connection) return;
          else if (packet.op === 'connected') socket.connected = true;
          else if (packet.op === 'closed') socket.closed = true;
          else if (packet.op === 'accept') {
            this.sockets.set(packet.client, this.create(connection, socket.port, packet.ip, packet.port));
            socket.accepted.push(packet.client);
          } else if (packet.op === 'data') {
            const bytes = Uint8Array.from(atob(packet.data), c => c.charCodeAt(0));
            if (socket.queued + bytes.length > 32 * 1024 * 1024 || socket.queue.length >= 4096) {
              socket.closed = true;
              this.write({op: 'close', fd: packet.fd});
              return;
            }
            socket.queued += bytes.length;
            socket.queue.push({bytes, ip: packet.ip, port: packet.port});
          }
        };
        connection.onclose = () => {
          if (this.ws !== connection) return;
          this.ip = 0;
          for (const socket of this.sockets.values()) {
            if (socket.connection === connection) socket.closed = true;
          }
        };
        return true;
      } catch (error) {
        console.warn('ReHoMM4 could not open the multiplayer relay', error);
        return false;
      }
    },
    create(connection, port, peerIp = 0, peerPort = 0) {
      return {connection, port, peerIp, peerPort, connected: !!peerIp,
              queue: [], queued: 0, accepted: [], closed: false};
    },
    address(address, ip, port) {
      HEAPU16[address >> 1] = 2;
      HEAPU8[address + 2] = port >> 8;
      HEAPU8[address + 3] = port;
      HEAPU32[(address + 4) >> 2] = ip;
    },
  },
  h4_relay_call__deps: ['$H4RelaySockets', '$ERRNO_CODES'],
  h4_relay_call__proxy: 'sync',
  h4_relay_call(op, fd, data, size, address) {
    const relay = H4RelaySockets;
    const error = ERRNO_CODES;
    if (op === 13) {
      HEAPU32[data >> 2] = relay.ip || 0x0100007f;
      return 0;
    }
    if (op === 0) {
      if (!relay.open()) return -error.ENETUNREACH;
      const id = relay.next++;
      relay.sockets.set(id, relay.create(relay.ws, (fd ? 4377 : 49152) + id % 10000));
      return id;
    }
    const socket = relay.sockets.get(fd);
    if (!socket) return -error.EBADF;
    if (op === 9) {
      if (!socket.closed && socket.connection === relay.ws) relay.write({op: 'close', fd});
      relay.sockets.delete(fd);
      for (const pending of socket.accepted) {
        relay.write({op: 'close', fd: pending});
        relay.sockets.delete(pending);
      }
      return 0;
    }
    if ((op === 5 || op === 7) && socket.queue.length) {
      const message = socket.queue[0];
      const bytes = message.bytes.subarray(0, size);
      HEAPU8.set(bytes, data);
      socket.queued -= bytes.length;
      if (address) relay.address(address, message.ip, message.port);
      if (op === 5 && bytes.length < message.bytes.length) message.bytes = message.bytes.subarray(bytes.length);
      else {
        socket.queued -= message.bytes.length - bytes.length;
        socket.queue.shift();
      }
      return bytes.length;
    }
    if (socket.closed) return op === 5 ? 0 : -error.ECONNRESET;
    const ip = address ? HEAPU32[(address + 4) >> 2] : 0;
    const port = address ? (HEAPU8[address + 2] << 8) | HEAPU8[address + 3] : 0;
    switch (op) {
      case 1:
        if (port) socket.port = port;
        if (!port) return 0;
        return relay.write({op: 'bind', fd, port}) ? 0 : -error.ENETUNREACH;
      case 2:
        return relay.write({op: 'listen', fd, port: socket.port}) ? 0 : -error.ENETUNREACH;
      case 3:
        return socket.accepted.shift() ?? -error.EAGAIN;
      case 4:
        socket.peerIp = ip;
        socket.peerPort = port;
        return relay.write({op: 'connect', fd, ip, port, local: socket.port}) ?
          -error.EINPROGRESS : -error.ENETUNREACH;
      case 5:
      case 7:
        return -error.EAGAIN;
      case 6:
      case 8: {
        const count = Math.min(size, 32768);
        const base64 = btoa(String.fromCharCode(...HEAPU8.subarray(data, data + count)));
        const message = op === 6 ? {op: 'stream', fd, data: base64} :
          {op: 'datagram', fd, ip, port, local: socket.port, data: base64};
        return relay.write(message) ? count : -error.EAGAIN;
      }
      case 10:
        relay.address(address, relay.ip, socket.port);
        return 0;
      case 11:
        relay.address(address, socket.peerIp, socket.peerPort);
        return 0;
      case 12:
        return socket.connected ? 0 : -error.EAGAIN;
      default:
        return -error.EINVAL;
    }
  },
});
