import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { exportJWK, SignJWT } from 'jose';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

async function createKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = await exportJWK(publicKey);
  return {
    privateKey,
    jwk: { ...jwk, kid: 'oauth2-key', alg: 'RS256', use: 'sig' },
  };
}

async function createToken(privateKey, scope) {
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', kid: 'oauth2-key' })
    .setIssuer('https://issuer.example.com/')
    .setAudience('my-thing')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

function createThing(
  description = {
    scheme: 'oauth2',
    flow: 'code',
    authorization: 'https://issuer.example.com/authorize',
    token: 'https://issuer.example.com/token',
    refresh: 'https://issuer.example.com/refresh',
    scopes: ['thing:access'],
  },
) {
  const thing = new Thing({
    title: 'OAuth2 Thing',
    securityDefinitions: { oauth2: description },
    security: 'oauth2',
    properties: { status: { type: 'string' } },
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

describe('OAuth2 security', () => {
  it('advertises code-flow endpoints and authenticates a JWT with the Thing scope', async () => {
    const keyPair = await createKeyPair();
    const server = new ThingServer(createThing(), {
      oauth2: {
        issuer: 'https://issuer.example.com/',
        audience: 'my-thing',
        jwks: { keys: [keyPair.jwk] },
        alg: 'RS256',
      },
    });

    try {
      const baseUrl = await listen(server);
      const descriptionResponse = await fetch(`${baseUrl}/`);
      assert.equal(descriptionResponse.status, 200);
      assert.deepEqual(
        (await descriptionResponse.json()).securityDefinitions.oauth2,
        {
          scheme: 'oauth2',
          flow: 'code',
          authorization: 'https://issuer.example.com/authorize',
          token: 'https://issuer.example.com/token',
          refresh: 'https://issuer.example.com/refresh',
          scopes: ['thing:access'],
        },
      );

      const missingTokenResponse = await fetch(`${baseUrl}/properties/status`);
      assert.equal(missingTokenResponse.status, 401);

      const wrongScopeToken = await createToken(
        keyPair.privateKey,
        'thing:admin',
      );
      const wrongScopeResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${wrongScopeToken}` },
      });
      assert.equal(wrongScopeResponse.status, 401);

      const token = await createToken(keyPair.privateKey, 'thing:access');
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('supports client flow without an authorization endpoint', () => {
    const server = new ThingServer(
      createThing({
        scheme: 'oauth2',
        flow: 'client',
        token: 'https://issuer.example.com/token',
      }),
      {
        oauth2: {
          issuer: 'https://issuer.example.com/',
          audience: 'my-thing',
          jwksUri: 'https://issuer.example.com/jwks',
        },
      },
    );

    assert.equal(server.securityScheme.description.flow, 'client');
    assert.equal(server.securityScheme.description.authorization, undefined);
  });

  it('enforces required endpoints and forbids authorization in client flow', () => {
    const verificationOptions = {
      issuer: 'https://issuer.example.com/',
      audience: 'my-thing',
      jwksUri: 'https://issuer.example.com/jwks',
    };

    assert.throws(
      () =>
        new ThingServer(
          createThing({
            scheme: 'oauth2',
            flow: 'code',
            token: 'https://example.com/token',
          }),
          {
            oauth2: {
              ...verificationOptions,
            },
          },
        ),
      /authorization endpoint is required for the code flow/,
    );
    assert.throws(
      () =>
        new ThingServer(
          createThing({
            scheme: 'oauth2',
            flow: 'client',
            token: 'https://example.com/token',
            authorization: 'https://example.com/authorize',
          }),
          {
            oauth2: {
              ...verificationOptions,
            },
          },
        ),
      /authorization endpoint must not be set for the client flow/,
    );
    assert.throws(
      () =>
        new ThingServer(
          createThing({
            scheme: 'oauth2',
            flow: 'device',
            token: 'https://example.com/token',
          }),
          {
            oauth2: {
              ...verificationOptions,
            },
          },
        ),
      /OAuth2 flow must be "code" or "client"/,
    );
    assert.throws(
      () =>
        new ThingServer(createThing({ scheme: 'oauth2', flow: 'client' }), {
          oauth2: verificationOptions,
        }),
      /OAuth2 token endpoint is required/,
    );
  });

  it('rejects multiple scopes until per-operation scope mapping is supported', () => {
    assert.throws(
      () =>
        new ThingServer(
          createThing({
            scheme: 'oauth2',
            flow: 'client',
            token: 'https://example.com/token',
            scopes: ['read', 'write'],
          }),
          {
            oauth2: {
              issuer: 'https://issuer.example.com/',
              audience: 'my-thing',
              jwksUri: 'https://issuer.example.com/jwks',
            },
          },
        ),
      /at most one non-empty OAuth2 scope/,
    );
  });
});
