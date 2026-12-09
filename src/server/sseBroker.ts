import type { Response } from 'express';

interface SseClient {
  userId: string;
  res: Response;
}

class SseBroker {
  private clients = new Set<SseClient>();

  subscribe(userId: string, res: Response): () => void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: SseClient = { userId, res };
    this.clients.add(client);

    // Send initial connection confirmation
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        this.clients.delete(client);
        clearInterval(heartbeat);
      }
    }, 25000);

    return () => {
      clearInterval(heartbeat);
      this.clients.delete(client);
    };
  }

  emitToUser(userId: string, eventName: string, payload: unknown): void {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.clients) {
      if (client.userId === userId) {
        try {
          client.res.write(frame);
        } catch {
          this.clients.delete(client);
        }
      }
    }
  }

  emitToAllUsers(eventName: string, payload: unknown): void {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.clients) {
      try {
        client.res.write(frame);
      } catch {
        this.clients.delete(client);
      }
    }
  }
}

export const sseBroker = new SseBroker();
