import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { exportJWK, SignJWT } from 'jose';
import Thing from '../src/thing.js';
import ThingServer from '../src/thing-server.js';

const issuer = 'https://issuer.example.com/';
const audience = 'my-thing';

async function createKeyPair(kid) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = await exportJWK(publicKey);
  return {
    privateKey,
    jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' },
  };
}

async function createToken(privateKey, claims = {}) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: claims.kid })
    .setIssuer(claims.issuer ?? issuer)
    .setAudience(claims.audience ?? audience)
    .setIssuedAt()
    .setExpirationTime(claims.expirationTime ?? '5m')
    .sign(privateKey);
}

function createBearerThing(
  securityScheme = {
    scheme: 'bearer',
    format: 'jwt',
    alg: 'RS256',
  },
) {
  const thing = new Thing({
    title: 'Protected Thing',
    securityDefinitions: {
      bearer_sc: securityScheme,
    },
    security: 'bearer_sc',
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

describe('Bearer JWT security', () => {
  it('preserves the supplied security definition in the Thing Description', () => {
    const thing = createBearerThing();
    const td = thing.getThingDescription();

    assert.deepEqual(td.securityDefinitions, {
      bearer_sc: { scheme: 'bearer', format: 'jwt', alg: 'RS256' },
    });
    assert.equal(td.security, 'bearer_sc');
  });

  it('authenticates interactions with static and remote JWKS while leaving the TD public', async () => {
    const staticKeys = await createKeyPair('static-key');
    const remoteKeys = await createKeyPair('remote-key');
    let remoteFetches = 0;
    const jwksServer = createServer((_request, response) => {
      remoteFetches += 1;
      response.writeHead(200, {
        'Cache-Control': 'public, max-age=300',
        'Content-Type': 'application/json',
      });
      response.end(JSON.stringify({ keys: [remoteKeys.jwk] }));
    });
    jwksServer.listen(0, '127.0.0.1');
    await once(jwksServer, 'listening');
    const jwksAddress = jwksServer.address();
    assert.ok(jwksAddress && typeof jwksAddress !== 'string');

    const server = new ThingServer(createBearerThing(), {
      jwt: {
        issuer,
        audience,
        jwks: { keys: [staticKeys.jwk] },
        jwksUri: `http://127.0.0.1:${jwksAddress.port}/jwks`,
      },
    });

    try {
      const baseUrl = await listen(server);
      const descriptionResponse = await fetch(`${baseUrl}/`);
      assert.equal(descriptionResponse.status, 200);
      assert.equal((await descriptionResponse.json()).security, 'bearer_sc');

      const missingTokenResponse = await fetch(`${baseUrl}/properties/status`);
      assert.equal(missingTokenResponse.status, 401);
      assert.equal(
        missingTokenResponse.headers.get('www-authenticate'),
        'Bearer',
      );

      const unauthenticatedBodyResponse = await fetch(
        `${baseUrl}/properties/status`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: '{',
        },
      );
      assert.equal(unauthenticatedBodyResponse.status, 401);

      const invalidTokenResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: 'Bearer not-a-jwt' },
      });
      assert.equal(invalidTokenResponse.status, 401);

      const unauthenticatedEventResponse = await fetch(
        `${baseUrl}/events/reset`,
        { headers: { Accept: 'text/event-stream' } },
      );
      assert.equal(unauthenticatedEventResponse.status, 401);

      const staticToken = await createToken(staticKeys.privateKey, {
        kid: 'static-key',
      });
      const staticTokenResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${staticToken}` },
      });
      assert.equal(staticTokenResponse.status, 200);
      assert.equal(await staticTokenResponse.json(), 'ready');
      assert.equal(remoteFetches, 0);

      const remoteToken = await createToken(remoteKeys.privateKey, {
        kid: 'remote-key',
      });
      const remoteTokenResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${remoteToken}` },
      });
      assert.equal(remoteTokenResponse.status, 200);
      assert.equal(await remoteTokenResponse.json(), 'ready');
      assert.equal(remoteFetches, 1);

      const wrongAudienceToken = await createToken(staticKeys.privateKey, {
        kid: 'static-key',
        audience: 'another-thing',
      });
      const wrongAudienceResponse = await fetch(
        `${baseUrl}/properties/status`,
        {
          headers: { Authorization: `Bearer ${wrongAudienceToken}` },
        },
      );
      assert.equal(wrongAudienceResponse.status, 401);

      const tokenWithoutExpiration = await new SignJWT({})
        .setProtectedHeader({ alg: 'RS256', kid: 'static-key' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt()
        .sign(staticKeys.privateKey);
      const missingExpirationResponse = await fetch(
        `${baseUrl}/properties/status`,
        {
          headers: { Authorization: `Bearer ${tokenWithoutExpiration}` },
        },
      );
      assert.equal(missingExpirationResponse.status, 401);

      const expiredToken = await createToken(staticKeys.privateKey, {
        kid: 'static-key',
        expirationTime: Math.floor(Date.now() / 1000) - 10,
      });
      const expiredTokenResponse = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(expiredTokenResponse.status, 401);
    } finally {
      await closeServer(server);
      await new Promise((resolve, reject) => {
        jwksServer.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  });

  it('authenticates a JWT supplied in a named query parameter', async () => {
    const signingKey = await createKeyPair('query-token');
    const server = new ThingServer(
      createBearerThing({
        scheme: 'bearer',
        format: 'jwt',
        alg: 'RS256',
        in: 'query',
        name: 'token',
      }),
      {
        jwt: {
          issuer,
          audience,
          jwks: { keys: [signingKey.jwk] },
        },
      },
    );

    try {
      const baseUrl = await listen(server);
      const token = await createToken(signingKey.privateKey, {
        kid: 'query-token',
      });
      const response = await fetch(
        `${baseUrl}/properties/status?token=${encodeURIComponent(token)}`,
      );
      assert.equal(response.status, 200);
      assert.equal(await response.json(), 'ready');

      const duplicateTokenResponse = await fetch(
        `${baseUrl}/properties/status?token=${encodeURIComponent(token)}&token=${encodeURIComponent(token)}`,
      );
      assert.equal(duplicateTokenResponse.status, 401);
    } finally {
      await closeServer(server);
    }
  });

  it('authenticates a JWT supplied in a custom header', async () => {
    const signingKey = await createKeyPair('custom-header');
    const server = new ThingServer(
      createBearerThing({
        scheme: 'bearer',
        format: 'jwt',
        alg: 'RS256',
        in: 'header',
        name: 'X-Thing-Token',
      }),
      {
        jwt: {
          issuer,
          audience,
          jwks: { keys: [signingKey.jwk] },
        },
      },
    );

    try {
      const baseUrl = await listen(server);
      const token = await createToken(signingKey.privateKey, {
        kid: 'custom-header',
      });
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { 'X-Thing-Token': `Bearer ${token}` },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('requires JWT verification options when bearer security is enabled', () => {
    assert.throws(() => new ThingServer(createBearerThing()), {
      name: 'TypeError',
      message: 'JWT verification options are required for bearer security',
    });
  });

  it('requires a name when bearer tokens are provided in the query', () => {
    assert.throws(
      () =>
        new ThingServer(createBearerThing({ scheme: 'bearer', in: 'query' })),
      {
        name: 'TypeError',
        message: 'ThingServer bearer JWT query parameter name is required',
      },
    );
  });

  it('rejects unsupported bearer token locations', () => {
    assert.throws(
      () =>
        new ThingServer(createBearerThing({ scheme: 'bearer', in: 'auto' })),
      {
        name: 'TypeError',
        message:
          'ThingServer bearer JWTs must be provided in the header or query',
      },
    );
  });

  it('accepts a static JWKS without requiring a remote JWKS URI', async () => {
    const signingKey = await createKeyPair('static-only');
    const server = new ThingServer(createBearerThing(), {
      jwt: {
        issuer,
        audience,
        jwks: { keys: [signingKey.jwk] },
      },
    });

    try {
      const baseUrl = await listen(server);
      const token = await createToken(signingKey.privateKey, {
        kid: 'static-only',
      });
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.json(), 'ready');
    } finally {
      await closeServer(server);
    }
  });

  it('uses the TD default ES256 algorithm when alg is omitted', async () => {
    const signingKey = await createKeyPair('default-algorithm');
    const server = new ThingServer(createBearerThing({ scheme: 'bearer' }), {
      jwt: {
        issuer,
        audience,
        jwks: { keys: [signingKey.jwk] },
      },
    });

    try {
      const baseUrl = await listen(server);
      const token = await createToken(signingKey.privateKey, {
        kid: 'default-algorithm',
      });
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 401);
    } finally {
      await closeServer(server);
    }
  });

  it('returns a service error when the remote JWKS endpoint fails', async () => {
    const signingKey = await createKeyPair('remote-only');
    const jwksServer = createServer((_request, response) => {
      response.writeHead(503);
      response.end();
    });
    jwksServer.listen(0, '127.0.0.1');
    await once(jwksServer, 'listening');
    const jwksAddress = jwksServer.address();
    assert.ok(jwksAddress && typeof jwksAddress !== 'string');

    const server = new ThingServer(createBearerThing(), {
      jwt: {
        issuer,
        audience,
        jwksUri: `http://127.0.0.1:${jwksAddress.port}/jwks`,
      },
    });

    try {
      const baseUrl = await listen(server);
      const token = await createToken(signingKey.privateKey, {
        kid: 'remote-only',
      });
      const response = await fetch(`${baseUrl}/properties/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 503);
    } finally {
      await closeServer(server);
      await new Promise((resolve, reject) => {
        jwksServer.close((error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });
    }
  });
});
