import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

function createBasicThing() {
  const thing = new Thing({
    title: 'Protected Thing',
    securityDefinitions: {
      basic_sc: { scheme: 'basic' },
    },
    security: 'basic_sc',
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

describe('Basic security', () => {
  it('authenticates WebSocket connections after upgrade', async () => {
    const server = new ThingServer(createBasicThing(), {
      basic: { username: 'device', password: 'secret' },
    });

    try {
      server.start(0);
      await once(server.server, 'listening');
      const address = server.server.address();
      assert.ok(address && typeof address !== 'string');
      const webSocketUrl = `ws://127.0.0.1:${address.port}/`;
      const rejectedSocket = new WebSocket(webSocketUrl, 'webthingprotocol');
      const rejectedClose = once(rejectedSocket, 'close');
      await once(rejectedSocket, 'open');
      await rejectedClose;

      const webSocket = new WebSocket(webSocketUrl, 'webthingprotocol', {
        headers: {
          Authorization: `Basic ${Buffer.from('device:secret').toString('base64')}`,
        },
      });
      await once(webSocket, 'open');
      assert.equal(webSocket.protocol, 'webthingprotocol');
      webSocket.close();
      await once(webSocket, 'close');
    } finally {
      server.stop();
    }
  });

  it('authenticates interactions without exposing credentials in the TD', async () => {
    const server = new ThingServer(createBasicThing(), {
      basic: { username: 'device', password: 'secret' },
    });

    try {
      const baseUrl = await listen(server);
      const descriptionResponse = await fetch(`${baseUrl}/`);
      assert.equal(descriptionResponse.status, 200);
      assert.deepEqual((await descriptionResponse.json()).securityDefinitions, {
        basic_sc: { scheme: 'basic' },
      });

      const missingCredentialsResponse = await fetch(
        `${baseUrl}/properties/status`,
      );
      assert.equal(missingCredentialsResponse.status, 401);
      assert.equal(
        missingCredentialsResponse.headers.get('www-authenticate'),
        'Basic',
      );

      const invalidCredentialsResponse = await fetch(
        `${baseUrl}/properties/status`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from('device:wrong').toString('base64')}`,
          },
        },
      );
      assert.equal(invalidCredentialsResponse.status, 401);

      const validCredentialsResponse = await fetch(
        `${baseUrl}/properties/status`,
        {
          headers: {
            Authorization: `Basic ${Buffer.from('device:secret').toString('base64')}`,
          },
        },
      );
      assert.equal(validCredentialsResponse.status, 200);
      assert.equal(await validCredentialsResponse.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('requires valid Basic authentication options', () => {
    assert.throws(() => new ThingServer(createBasicThing()), {
      name: 'TypeError',
      message: 'Basic authentication options are required for basic security',
    });
    assert.throws(
      () =>
        new ThingServer(createBasicThing(), {
          basic: { username: 'invalid:name', password: 'secret' },
        }),
      {
        name: 'TypeError',
        message:
          'Basic authentication options must include a valid username and password',
      },
    );
  });
});
