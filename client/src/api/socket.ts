import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

export function connectSocket(serverUrl: string, token?: string | null): Socket {
  if (socket?.connected) {
    socket.disconnect();
  }

  socket = io(serverUrl, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionAttempts: Infinity,
    ...(token ? { auth: { token } } : {}),
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getSocket(): Socket | null {
  return socket;
}
