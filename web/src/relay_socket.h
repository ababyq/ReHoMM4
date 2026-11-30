#pragma once

#include <errno.h>
#include <netinet/in.h>
#include <sys/socket.h>

enum relay_operation {
    RELAY_SOCKET, RELAY_BIND, RELAY_LISTEN, RELAY_ACCEPT, RELAY_CONNECT,
    RELAY_RECV, RELAY_SEND, RELAY_RECVFROM, RELAY_SENDTO, RELAY_CLOSE,
    RELAY_SOCKNAME, RELAY_PEERNAME, RELAY_CONNECT_STATUS, RELAY_LOCAL_IP
};

int h4_relay_call(int operation, int fd, void *data, int size, void *address);

static inline int relay_result(int result)
{
    if (result >= 0) return result;
    errno = -result;
    return -1;
}

#define socket(domain, type, protocol) relay_result(h4_relay_call(RELAY_SOCKET, type == SOCK_STREAM, NULL, 0, NULL))
#define bind(fd, address, len) relay_result(h4_relay_call(RELAY_BIND, fd, NULL, 0, (void *)(address)))
#define listen(fd, limit) relay_result(h4_relay_call(RELAY_LISTEN, fd, NULL, 0, NULL))
#define accept(fd, address, len) relay_result(h4_relay_call(RELAY_ACCEPT, fd, NULL, 0, NULL))
#define connect(fd, address, len) relay_result(h4_relay_call(RELAY_CONNECT, fd, NULL, 0, (void *)(address)))
#define recv(fd, data, size, flags) relay_result(h4_relay_call(RELAY_RECV, fd, data, size, NULL))
#define send(fd, data, size, flags) relay_result(h4_relay_call(RELAY_SEND, fd, (void *)(data), size, NULL))
#define recvfrom(fd, data, size, flags, address, len) relay_result(h4_relay_call(RELAY_RECVFROM, fd, data, size, address))
#define sendto(fd, data, size, flags, address, len) relay_result(h4_relay_call(RELAY_SENDTO, fd, (void *)(data), size, (void *)(address)))
#define getsockname(fd, address, len) relay_result(h4_relay_call(RELAY_SOCKNAME, fd, NULL, 0, address))
#define getpeername(fd, address, len) relay_result(h4_relay_call(RELAY_PEERNAME, fd, NULL, 0, address))
#define setsockopt(fd, level, name, data, len) ((void)(fd), (void)(data), 0)

static inline int relay_wait_connected(int fd)
{
    return relay_result(h4_relay_call(RELAY_CONNECT_STATUS, fd, NULL, 0, NULL));
}
