#!/usr/bin/env python3
"""A private virtual LAN for ReHoMM4's browser clients."""

import argparse
import asyncio
import base64
import hmac
import json
import os
import secrets
import ssl
from dataclasses import dataclass, field

from websockets.asyncio.server import ServerConnection, serve
from websockets.exceptions import ConnectionClosed


DISCOVERY_PORT = 47624
LOOPBACK = 0x0100007F
BROADCAST = 0xFFFFFFFF
MAX_CLIENTS = 16
MAX_SOCKETS = 64


@dataclass(eq=False)
class Client:
    ws: ServerConnection
    ip: int
    udp: dict[int, int] = field(default_factory=dict)
    listeners: dict[int, int] = field(default_factory=dict)
    streams: dict[int, tuple["Client", int]] = field(default_factory=dict)

    async def send(self, op, **values):
        try:
            await self.ws.send(json.dumps({"op": op, **values}, separators=(",", ":")))
        except ConnectionClosed:
            pass


class Relay:
    def __init__(self, token):
        self.token = token
        self.clients = {}
        self.next_stream = 65536

    async def close_socket(self, client, fd):
        client.udp.pop(fd, None)
        client.listeners.pop(fd, None)
        stream = client.streams.pop(fd, None)
        if stream:
            peer, remote_fd = stream
            peer.streams.pop(remote_fd, None)
            await peer.send("closed", fd=remote_fd)

    async def dispatch(self, client, message):
        if not isinstance(message, dict):
            return
        op, fd = message.get("op"), message.get("fd")
        if type(fd) is not int or not 0 < fd < 2**31:
            return
        if op == "close":
            await self.close_socket(client, fd)
            return
        if op == "stream":
            stream = client.streams.get(fd)
            data = message.get("data")
            if stream and isinstance(data, str) and 0 < len(data) <= 43692:
                # Validate base64 before forwarding it to the receiving client.
                base64.b64decode(data, validate=True)
                peer, remote_fd = stream
                await peer.send("data", fd=remote_fd, data=data)
            return
        ip, port, local = (message.get(key, 0) for key in ("ip", "port", "local"))
        if any(type(value) is not int for value in (ip, port, local)):
            return
        if not 1 <= port <= 65535 or not 0 <= local <= 65535:
            return
        if op == "bind" and port == DISCOVERY_PORT and len(client.udp) < MAX_SOCKETS:
            client.udp[fd] = port
        elif op == "listen" and len(client.listeners) < MAX_SOCKETS:
            client.listeners[fd] = port
        elif op == "connect":
            peer = client if ip == LOOPBACK else self.clients.get(ip)
            listener = next((key for key, value in peer.listeners.items() if value == port), None) if peer else None
            if (listener is None or fd in client.streams or len(client.streams) >= MAX_SOCKETS
                    or len(peer.streams) >= MAX_SOCKETS):
                await client.send("closed", fd=fd)
                return
            remote_fd = self.next_stream
            self.next_stream += 1
            client.streams[fd] = (peer, remote_fd)
            peer.streams[remote_fd] = (client, fd)
            await peer.send("accept", fd=listener, client=remote_fd, ip=client.ip, port=local)
            await client.send("connected", fd=fd)
        elif op == "datagram":
            data = message.get("data")
            if not isinstance(data, str) or len(data) > 4096:
                return
            packet = base64.b64decode(data, validate=True)
            if packet == b"CDPQ" and port == DISCOVERY_PORT and local >= 49152:
                if fd not in client.udp and len(client.udp) >= MAX_SOCKETS:
                    return
                client.udp[fd] = local
            elif not packet.startswith(b"CDPR") or client.udp.get(fd) != DISCOVERY_PORT:
                return
            target = client if ip == LOOPBACK else self.clients.get(ip)
            peers = tuple(self.clients.values()) if ip == BROADCAST else (target,)
            for peer in peers:
                if peer is None:
                    continue
                for remote_fd, remote_port in tuple(peer.udp.items()):
                    if remote_port == port:
                        await peer.send("data", fd=remote_fd, data=data, ip=client.ip, port=client.udp[fd])

    async def handle(self, websocket):
        if not hmac.compare_digest(websocket.request.path.encode(), b"/" + self.token.encode()):
            await websocket.close(1008, "Invalid room")
            return
        ip = next((0x4D0A + (index << 24) for index in range(1, MAX_CLIENTS + 1)
                   if 0x4D0A + (index << 24) not in self.clients), None)
        if ip is None:
            await websocket.close(1013, "Room full")
            return
        client = self.clients[ip] = Client(websocket, ip)
        try:
            await client.send("address", ip=ip)
            async for raw in websocket:
                try:
                    await self.dispatch(client, json.loads(raw))
                except (ValueError, TypeError):
                    await websocket.close(1003, "Invalid relay message")
                    break
        finally:
            await asyncio.gather(*(self.close_socket(client, fd) for fd in tuple(client.streams)))
            del self.clients[ip]


async def run(args):
    token = os.environ.get("H4_RELAY_TOKEN") or secrets.token_urlsafe(24)
    if not token.isascii() or not all(char.isalnum() or char in "-_" for char in token):
        raise SystemExit("H4_RELAY_TOKEN must contain only ASCII letters, digits, - and _")
    tls = None
    if args.cert:
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.load_cert_chain(args.cert, args.key)
    relay = Relay(token)
    async with serve(relay.handle, args.bind, args.port, ssl=tls,
                     origins=args.origin, max_size=65536, compression=None):
        print(f"Relay listening on port {args.port}, room path /{token}", flush=True)
        await asyncio.Future()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--origin", action="append", default=None)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    args = parser.parse_args()
    args.origin = args.origin or ["https://evilhazzard.github.io"]
    if bool(args.cert) != bool(args.key):
        parser.error("--cert and --key must be used together")
    if args.bind != "127.0.0.1" and not args.cert:
        parser.error("a network-facing relay requires --cert and --key")
    try:
        asyncio.run(run(args))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
