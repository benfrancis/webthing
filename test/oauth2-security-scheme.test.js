import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { exportJWK, SignJWT } from 'jose';
import OAuth2SecurityScheme from '../src/oauth2-security-scheme.js';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

const issuer = 'https://issuer.example.com/';
const audience = 'my-thing';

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

describe('OAuth2SecurityScheme', () => {
  it('accepts a code flow with authorization and token endpoints', () => {
    const description = {
      scheme: 'oauth2',
      flow: 'code',
      authorization: 'https://auth.example.com/authorize',
      token: 'https://auth.example.com/token',
      refresh: 'https://auth.example.com/refresh',
      scopes: ['read', 'write'],
    };

    assert.equal(
      new OAuth2SecurityScheme(description).description,
      description,
    );
  });

  it('accepts a client flow with a token endpoint and no authorization endpoint', () => {
    assert.doesNotThrow(
      () =>
        new OAuth2SecurityScheme({
          scheme: 'oauth2',
          flow: 'client',
          token: 'https://auth.example.com/token',
          scopes: 'read',
        }),
    );
  });

  it('rejects a different scheme and a missing flow', () => {
    assert.throws(
      () => new OAuth2SecurityScheme({ scheme: 'bearer' }),
      /requires the "oauth2" scheme/,
    );
    assert.throws(
      () => new OAuth2SecurityScheme({ scheme: 'oauth2' }),
      /requires a non-empty authorization flow/,
    );
  });

  it('enforces the endpoint requirements of the defined flows', () => {
    assert.throws(
      () => new OAuth2SecurityScheme({ scheme: 'oauth2', flow: 'code' }),
      /code flow requires authorization and token endpoints/,
    );
    assert.throws(
      () =>
        new OAuth2SecurityScheme({
          scheme: 'oauth2',
          flow: 'client',
          authorization: 'https://auth.example.com/authorize',
          token: 'https://auth.example.com/token',
        }),
      /client flow must not include an authorization endpoint/,
    );
  });

  it('rejects invalid endpoint and scopes types', () => {
    assert.throws(
      () =>
        new OAuth2SecurityScheme({
          scheme: 'oauth2',
          flow: 'client',
          token: 42,
        }),
      /token endpoint must be a string/,
    );
    assert.throws(
      () =>
        new OAuth2SecurityScheme({
          scheme: 'oauth2',
          flow: 'client',
          token: 'https://auth.example.com/token',
          scopes: ['read', 42],
        }),
      /scopes must be a string or an array of strings/,
    );
  });

  it('authenticates OAuth2 JWT access tokens through ThingServer', async () => {
    const signingKey = await createKeyPair();
    const thing = new Thing({
      title: 'Protected Thing',
      securityDefinitions: {
        oauth2_sc: {
          scheme: 'oauth2',
          flow: 'client',
          token: 'https://issuer.example.com/token',
        },
      },
      security: 'oauth2_sc',
      properties: { status: { type: 'string' } },
    });
    thing.setPropertyReadHandler('status', async () => 'ready');
    const server = new ThingServer(thing, {
      jwt: {
        issuer,
        audience,
        alg: 'RS256',
        jwks: { keys: [signingKey.jwk] },
      },
    });

    try {
      const baseUrl = await listen(server);
      const descriptionResponse = await fetch(`${baseUrl}/`);
      assert.equal(descriptionResponse.status, 200);
      assert.equal((await descriptionResponse.json()).security, 'oauth2_sc');

      const missingTokenResponse = await fetch(`${baseUrl}/properties/status`);
      assert.equal(missingTokenResponse.status, 401);
      assert.equal(
        missingTokenResponse.headers.get('www-authenticate'),
        'Bearer',
      );

      const token = await new SignJWT({})
        .setProtectedHeader({ alg: 'RS256', kid: 'oauth2-key' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(signingKey.privateKey);
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('requires JWT verification options for middleware authentication', () => {
    assert.throws(
      () =>
        new OAuth2SecurityScheme({
          scheme: 'oauth2',
          flow: 'client',
          token: 'https://auth.example.com/token',
        }).createMiddleware(),
      {
        name: 'TypeError',
        message: 'JWT verification options are required for bearer security',
      },
    );
  });
});
