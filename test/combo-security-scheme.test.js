import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import ComboSecurityScheme from '../src/combo-security-scheme.js';
import SecurityScheme from '../src/security-scheme.js';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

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

class TestSecurityScheme extends SecurityScheme {
  /**
   * @param {string} scheme
   * @param {(request: object, response: object, next: Function) => void} authenticate
   */
  constructor(scheme, authenticate) {
    super({ scheme });
    this.authenticate = authenticate;
  }

  createMiddleware() {
    return this.authenticate;
  }
}

const response = () => ({
  statusCode: 200,
  headers: {},
  body: undefined,
  set(name, value) {
    this.headers[name] = value;
    return this;
  },
  status(code) {
    this.statusCode = code;
    return this;
  },
  send(body) {
    this.body = body;
    return this;
  },
});

describe('ComboSecurityScheme', () => {
  const securitySchemes = {
    first: new TestSecurityScheme('first', (_request, _response, next) =>
      next(),
    ),
    second: new TestSecurityScheme('second', (_request, _response, next) =>
      next(),
    ),
  };

  it('requires the combo scheme and exactly one valid combination', () => {
    assert.throws(
      () =>
        new ComboSecurityScheme(
          { scheme: 'basic', allOf: ['first', 'second'] },
          securitySchemes,
        ),
      /requires the "combo" scheme/,
    );
    assert.throws(
      () =>
        new ComboSecurityScheme(
          {
            scheme: 'combo',
            allOf: ['first', 'second'],
            oneOf: ['first', 'second'],
          },
          securitySchemes,
        ),
      /exactly one of/,
    );
    assert.throws(
      () =>
        new ComboSecurityScheme(
          { scheme: 'combo', allOf: ['first'] },
          securitySchemes,
        ),
      /at least two scheme names/,
    );
  });

  it('requires all referenced schemes to be available', () => {
    assert.throws(
      () =>
        new ComboSecurityScheme(
          { scheme: 'combo', allOf: ['first', 'missing'] },
          securitySchemes,
        ),
      /unavailable security scheme "missing"/,
    );
  });

  it('requires every allOf scheme to authenticate', () => {
    let secondCalled = false;
    const scheme = new ComboSecurityScheme(
      { scheme: 'combo', allOf: ['first', 'second'] },
      {
        first: securitySchemes.first,
        second: new TestSecurityScheme(
          'second',
          (_request, _response, next) => {
            secondCalled = true;
            next();
          },
        ),
      },
    );
    let continued = false;

    scheme.createMiddleware()({}, response(), () => {
      continued = true;
    });

    assert.equal(secondCalled, true);
    assert.equal(continued, true);
  });

  it('tries another oneOf scheme after an authentication rejection', () => {
    let secondCalled = false;
    const scheme = new ComboSecurityScheme(
      { scheme: 'combo', oneOf: ['first', 'second'] },
      {
        first: new TestSecurityScheme('first', (_request, res) => {
          res.set('WWW-Authenticate', 'First').status(401).send();
        }),
        second: new TestSecurityScheme(
          'second',
          (_request, _response, next) => {
            secondCalled = true;
            next();
          },
        ),
      },
    );
    let continued = false;

    scheme.createMiddleware()({}, response(), () => {
      continued = true;
    });

    assert.equal(secondCalled, true);
    assert.equal(continued, true);
  });

  it('returns the last authentication rejection when every oneOf scheme fails', () => {
    const scheme = new ComboSecurityScheme(
      { scheme: 'combo', oneOf: ['first', 'second'] },
      {
        first: new TestSecurityScheme('first', (_request, res) => {
          res.set('WWW-Authenticate', 'First').status(401).send();
        }),
        second: new TestSecurityScheme('second', (_request, res) => {
          res.set('WWW-Authenticate', 'Second').status(401).send();
        }),
      },
    );
    const res = response();
    let continued = false;

    scheme.createMiddleware()({}, res, () => {
      continued = true;
    });

    assert.equal(continued, false);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers['WWW-Authenticate'], 'Second');
  });

  it('resolves and applies nested combo definitions in ThingServer', async () => {
    const thing = new Thing({
      title: 'Protected Thing',
      securityDefinitions: {
        nosec_sc: { scheme: 'nosec' },
        basic_sc: { scheme: 'basic' },
        api_sc: { scheme: 'apikey', in: 'header', name: 'X-API-Key' },
        nested_sc: { scheme: 'combo', allOf: ['basic_sc', 'api_sc'] },
        combined_sc: { scheme: 'combo', allOf: ['nested_sc', 'nosec_sc'] },
      },
      security: 'combined_sc',
      properties: { status: { type: 'string' } },
    });
    thing.setPropertyReadHandler('status', async () => 'ready');
    const server = new ThingServer(thing, {
      basic: { username: 'device', password: 'secret' },
      apiKey: 'api-secret',
    });

    try {
      const baseUrl = await listen(server);
      const missingCredentials = await fetch(`${baseUrl}/properties/status`);
      assert.equal(missingCredentials.status, 401);

      const missingApiKey = await fetch(`${baseUrl}/properties/status`, {
        headers: {
          Authorization: `Basic ${Buffer.from('device:secret').toString('base64')}`,
        },
      });
      assert.equal(missingApiKey.status, 401);

      const authorized = await fetch(`${baseUrl}/properties/status`, {
        headers: {
          Authorization: `Basic ${Buffer.from('device:secret').toString('base64')}`,
          'X-API-Key': 'api-secret',
        },
      });
      assert.equal(authorized.status, 200);
      assert.equal(await authorized.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('allows any oneOf definition to authenticate through ThingServer', async () => {
    const thing = new Thing({
      title: 'Protected Thing',
      securityDefinitions: {
        basic_sc: { scheme: 'basic' },
        api_sc: { scheme: 'apikey', in: 'header', name: 'X-API-Key' },
        combined_sc: { scheme: 'combo', oneOf: ['basic_sc', 'api_sc'] },
      },
      security: 'combined_sc',
      properties: { status: { type: 'string' } },
    });
    thing.setPropertyReadHandler('status', async () => 'ready');
    const server = new ThingServer(thing, {
      basic: { username: 'device', password: 'secret' },
      apiKey: 'api-secret',
    });

    try {
      const baseUrl = await listen(server);
      const authorized = await fetch(`${baseUrl}/properties/status`, {
        headers: { 'X-API-Key': 'api-secret' },
      });
      assert.equal(authorized.status, 200);
      assert.equal(await authorized.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });
});
