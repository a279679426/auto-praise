import {
  HttpException,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Socket } from 'node:net';
import { NfcStore } from './nfc-store.js';
import { NfcIdentity } from './nfc-identity.js';
import { NfcLimiter } from './nfc-limiter.js';
import { id, iso } from './nfc-common.js';

@Injectable()
export class NfcNotices
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly ws = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
  });
  private server?: Server;
  private readonly clients = new Map<
    WebSocket,
    {
      terminalId: string;
      authorization: string;
      version: number;
      queue: number;
      ready: boolean;
      alive: boolean;
      expires: number;
    }
  >();
  private timer?: ReturnType<typeof setInterval>;
  private polling = false;
  private pending = 0;
  constructor(
    private readonly host: HttpAdapterHost,
    private readonly data: NfcStore,
    private readonly identity: NfcIdentity,
    private readonly limiter: NfcLimiter,
  ) {}
  onApplicationBootstrap() {
    this.server = this.host.httpAdapter.getHttpServer() as Server;
    this.server.on('upgrade', this.upgrade);
    this.timer = setInterval(() => {
      void this.poll();
    }, 2000);
    this.timer.unref();
  }
  private upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => undefined);
    if (req.url !== '/ws/nfc/terminal' || req.headers.origin) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    try {
      this.limiter.allow(req.socket.remoteAddress ?? 'unknown', 'ws', 30);
    } catch {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return;
    }
    if (this.clients.size + this.pending >= 100) {
      socket.end(
        'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n',
      );
      return;
    }
    this.pending++;
    (socket as Socket).setTimeout(5000, () => socket.destroy());
    void this.data
      .transaction((tx) =>
        this.identity.authenticate(tx, req.headers.authorization),
      )
      .then(({ terminal }) => {
        if (socket.destroyed) return;
        if (
          [...this.clients.values()].filter((c) => c.terminalId === terminal.id)
            .length >= 2
        ) {
          socket.end(
            'HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n',
          );
          return;
        }
        (socket as Socket).setTimeout(0);
        this.ws.handleUpgrade(req, socket, head, (client) => {
          const state = {
            terminalId: terminal.id,
            authorization: req.headers.authorization!,
            version: terminal.version,
            queue: -1,
            ready: false,
            alive: true,
            expires: Date.now() + 5000,
          };
          this.clients.set(client, state);
          client.on('error', () => undefined);
          client.on('close', () => this.clients.delete(client));
          client.on('pong', () => {
            state.alive = true;
          });
          client.on('message', (buffer) => {
            if (state.ready) {
              client.close(1008, 'REST only');
              return;
            }
            try {
              const bytes = Array.isArray(buffer)
                ? Buffer.concat(buffer)
                : Buffer.isBuffer(buffer)
                  ? buffer
                  : Buffer.from(buffer);
              const hello = JSON.parse(bytes.toString('utf8')) as Record<
                string,
                unknown
              >;
              if (
                hello.protocolVersion !== '1.0' ||
                Object.keys(hello).some((k) => k !== 'protocolVersion')
              )
                throw new Error();
              state.ready = true;
              this.send(client, state.terminalId, 'sync.required');
            } catch {
              client.close(1008, 'Protocol mismatch');
            }
          });
        });
      })
      .catch((error: unknown) => {
        if (!socket.destroyed)
          socket.end(
            error instanceof HttpException && error.getStatus() === 401
              ? 'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'
              : 'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n',
          );
      })
      .finally(() => {
        this.pending--;
      });
  };
  private send(client: WebSocket, terminalId: string, eventType: string) {
    if (client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > 16384) {
      client.close(1013, 'Sync via REST');
      return;
    }
    client.send(
      JSON.stringify({
        protocolVersion: '1.0',
        eventId: id(),
        eventType,
        terminalId,
        serverTime: iso(),
      }),
    );
  }
  private async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const [client, state] of this.clients) {
        if (!state.ready) {
          if (Date.now() > state.expires)
            client.close(1008, 'Handshake timeout');
          continue;
        }
        if (Date.now() > state.expires) {
          if (!state.alive) {
            client.terminate();
            continue;
          }
          state.alive = false;
          client.ping();
          state.expires = Date.now() + 15000;
        }
        try {
          const result = await this.data.transaction(async (tx) => {
            const { terminal } = await this.identity.authenticate(
              tx,
              state.authorization,
            );
            return {
              terminal,
              queue: await tx.nfcTask.count({
                where: { terminalId: terminal.id, status: 'QUEUED' },
              }),
            };
          });
          if (result.terminal.version !== state.version) {
            state.version = result.terminal.version;
            this.send(client, state.terminalId, 'task.changed');
          }
          if (result.queue !== state.queue) {
            state.queue = result.queue;
            this.send(client, state.terminalId, 'task.available');
          }
        } catch (error) {
          if (error instanceof HttpException && error.getStatus() === 401) {
            this.send(client, state.terminalId, 'terminal.revoked');
            client.close(4001, 'Credential unavailable');
          } else {
            this.send(client, state.terminalId, 'sync.required');
            client.close(1013, 'Sync later');
          }
        }
      }
    } finally {
      this.polling = false;
    }
  }
  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    this.server?.off('upgrade', this.upgrade);
    for (const client of this.clients.keys()) client.terminate();
    this.ws.close();
  }
}
