import { afterEach, describe, expect, test } from 'bun:test';

import { E2EServers } from '../servers.ts';

const stops: Array<() => void> = [];

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
});

describe('E2EServers.answers', () => {
  test('is true for a server that answers 200', async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response('ok') });
    stops.push(() => {
      void server.stop(true);
    });

    const answered = await E2EServers.answers({ url: `http://localhost:${server.port}/` });

    expect(answered).toBe(true);
  });

  test('is false for a port nothing listens on', async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response('ok') });
    const { port } = server;

    await server.stop(true);

    const answered = await E2EServers.answers({ url: `http://localhost:${port}/` });

    expect(answered).toBe(false);
  });

  test('is false for a server that resets the connection while it starts', async () => {
    const server = Bun.listen({
      hostname: 'localhost',
      port: 0,
      socket: {
        open: (socket) => {
          socket.terminate();
        },
        data: () => {},
      },
    });
    stops.push(() => {
      server.stop(true);
    });

    const answered = await E2EServers.answers({ url: `http://localhost:${server.port}/` });

    expect(answered).toBe(false);
  });

  test('throws for a failure that is not a server starting', async () => {
    await expect(E2EServers.answers({ url: 'not a url' })).rejects.toThrow();
  });
});
