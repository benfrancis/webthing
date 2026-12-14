import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

function createAPIKeyThing(
  securityScheme = { scheme: 'apikey', name: 'X-API-Key' },
) {
  const thing = new Thing({
    title: 'Protected Thing',
    securityDefinitions: {
      api_key_sc: securityScheme,
    },
    security: 'api_key_sc',
    properties: {
      status: { type: 'string' },
    },
  });
  thing.setPropertyReadHandler('status', async () => 'ready');
  return thing;
}

async function listen(server) {
  const httpServer = server.app.listen(0, '127.0.0.1');
  server.server = httpServer;
  await once(httpServer, 'listening');
  const address = httpServer.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
}

async function closeServer(server) {
  if (server.server) {
    await new Promise((resolve, reject) => {
      server.server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }
}

describe('API key security', () => {
  it('authenticates requests with an API key in a header', async () => {
    const server = new ThingServer(
      createAPIKeyThing({
        scheme: 'apikey',
        in: 'header',
        name: 'X-API-Key',
      }),
      { apiKey: 'secret' },
    );

    try {
      const baseUrl = await listen(server);
      const missingKeyResponse = await fetch(`${baseUrl}/properties/status`);
      assert.equal(missingKeyResponse.status, 401);

      const invalidKeyResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { 'X-API-Key': 'wrong' },
      });
      assert.equal(invalidKeyResponse.status, 401);

      const validKeyResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { 'X-API-Key': 'secret' },
      });
      assert.equal(validKeyResponse.status, 200);
      assert.equal(await validKeyResponse.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('authenticates requests with an API key in a named query parameter', async () => {
    const server = new ThingServer(
      createAPIKeyThing({
        scheme: 'apikey',
        name: 'key',
      }),
      { apiKey: 'secret' },
    );

    try {
      const baseUrl = await listen(server);
      const validKeyResponse = await fetch(
        `${baseUrl}/properties/status?key=secret`,
      );
      assert.equal(validKeyResponse.status, 200);

      const duplicateKeyResponse = await fetch(
        `${baseUrl}/properties/status?key=secret&key=secret`,
      );
      assert.equal(duplicateKeyResponse.status, 401);
    } finally {
      await closeServer(server);
    }
  });

  it('requires a name and a configured API key', () => {
    assert.throws(
      () =>
        new ThingServer(createAPIKeyThing({ scheme: 'apikey' }), {
          apiKey: 'secret',
        }),
      {
        name: 'TypeError',
        message:
          'ThingServer API key parameter name must be a non-empty string',
      },
    );
    assert.throws(() => new ThingServer(createAPIKeyThing()), {
      name: 'TypeError',
      message: 'An API key is required for API key security',
    });
  });

  it('rejects unsupported API key locations', () => {
    assert.throws(
      () =>
        new ThingServer(
          createAPIKeyThing({
            scheme: 'apikey',
            in: 'cookie',
            name: 'key',
          }),
          { apiKey: 'secret' },
        ),
      {
        name: 'TypeError',
        message: 'ThingServer API keys must be provided in the header or query',
      },
    );
  });
});
