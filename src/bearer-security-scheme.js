import { createLocalJWKSet, createRemoteJWKSet, errors, jwtVerify } from 'jose';
import SecurityScheme from './security-scheme.js';

/**
 * @import {
 *   JSONWebKeySet,
 *   JWTHeaderParameters,
 *   FlattenedJWSInput,
 *   JWK
 * } from 'jose'
 */

const publicKeyJWTAlgorithms = new Set([
  'ES256',
  'ES384',
  'ES512',
  'EdDSA',
  'Ed25519',
  'PS256',
  'PS384',
  'PS512',
  'RS256',
  'RS384',
  'RS512',
]);

/**
 * @typedef {{
 *   issuer: string|Array<string>,
 *   audience: string|Array<string>,
 *   jwks?: JSONWebKeySet,
 *   jwksUri?: string|URL,
 *   requiredScope?: string
 * }} JWTVerificationOptions
 */

class JWTKeySourceError extends Error {
  /**
   * @param {unknown} cause
   */
  constructor(cause) {
    super('Failed to resolve a JWT verification key', { cause });
  }
}

class BearerSecurityScheme extends SecurityScheme {
  /**
   * Implementation of BearerSecurityScheme from WoT Thing Description.
   *
   * https://www.w3.org/TR/wot-thing-description/#bearersecurityscheme
   *
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @param {JWTVerificationOptions|undefined} options
   */
  constructor(description, options) {
    super(description);

    if (description.format && description.format !== 'jwt') {
      throw new TypeError('ThingServer only supports bearer JWT tokens');
    }
    const tokenLocation = description.in ?? 'header';
    if (!['header', 'query'].includes(tokenLocation)) {
      throw new TypeError(
        'ThingServer bearer JWTs must be provided in the header or query',
      );
    }
    if (
      description.name !== undefined &&
      (typeof description.name !== 'string' || description.name.length === 0)
    ) {
      throw new TypeError(
        'ThingServer bearer JWT parameter name must be a non-empty string',
      );
    }
    if (tokenLocation === 'query' && description.name === undefined) {
      throw new TypeError(
        'ThingServer bearer JWT query parameter name is required',
      );
    }
    if (!options) {
      throw new TypeError(
        'JWT verification options are required for bearer security',
      );
    }
    const algorithm = description.alg ?? 'ES256';
    if (!publicKeyJWTAlgorithms.has(algorithm)) {
      throw new TypeError(
        'ThingServer only supports signed JWTs using asymmetric algorithms',
      );
    }
    this.verifyJWT = this.#createJWTVerifier(options, algorithm);
    this.requiredScope = options.requiredScope;
    this.tokenLocation = tokenLocation;
    this.parameterName = description.name ?? 'Authorization';
  }

  /**
   * @param {JWTVerificationOptions} options
   * @param {string} algorithm
   * @returns {(token: string) => Promise<import('jose').JWTPayload>}
   */
  #createJWTVerifier(options, algorithm) {
    /** @param {string|Array<string>} value */
    const isNonEmptyValue = (value) =>
      typeof value === 'string'
        ? value.trim().length > 0
        : Array.isArray(value) &&
          value.length > 0 &&
          value.every(
            (item) => typeof item === 'string' && item.trim().length > 0,
          );
    if (
      !isNonEmptyValue(options.issuer) ||
      !isNonEmptyValue(options.audience)
    ) {
      throw new TypeError('JWT options must include an issuer and audience');
    }
    if (!options.jwks && !options.jwksUri) {
      throw new TypeError('JWT options must include a JWKS or JWKS URI');
    }
    if (
      options.jwks &&
      (!Array.isArray(options.jwks.keys) || options.jwks.keys.length === 0)
    ) {
      throw new TypeError('Static JWKS must include a non-empty keys array');
    }
    if (options.jwks?.keys.some((key) => !key || typeof key !== 'object')) {
      throw new TypeError('Static JWKS must contain public JWK objects');
    }
    if (
      options.jwks?.keys.some((key) => BearerSecurityScheme.#isPrivateJWK(key))
    ) {
      throw new TypeError('Static JWKS must contain public asymmetric keys');
    }

    const localKeySet = options.jwks
      ? createLocalJWKSet(options.jwks)
      : undefined;
    const jwksUrl = options.jwksUri
      ? options.jwksUri instanceof URL
        ? options.jwksUri
        : new URL(options.jwksUri)
      : undefined;
    if (
      jwksUrl &&
      jwksUrl.protocol !== 'https:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(jwksUrl.hostname)
    ) {
      throw new TypeError('Remote JWKS URLs must use HTTPS');
    }
    if (jwksUrl && (jwksUrl.username || jwksUrl.password)) {
      throw new TypeError('Remote JWKS URLs must not contain credentials');
    }
    const remoteKeySet = jwksUrl ? createRemoteJWKSet(jwksUrl) : undefined;

    /**
     * @param {JWTHeaderParameters} protectedHeader
     * @param {FlattenedJWSInput} token
     */
    const getKey = async (protectedHeader, token) => {
      if (localKeySet) {
        try {
          return await localKeySet(protectedHeader, token);
        } catch (error) {
          if (error instanceof errors.JWKSNoMatchingKey && remoteKeySet) {
            // A static key miss can be satisfied by the remote JWKS.
          } else if (error instanceof errors.JWKSNoMatchingKey) {
            throw error;
          } else {
            throw new JWTKeySourceError(error);
          }
        }
      }
      if (remoteKeySet) {
        try {
          return await remoteKeySet(protectedHeader, token);
        } catch (error) {
          if (error instanceof errors.JWKSNoMatchingKey) {
            throw error;
          }
          throw new JWTKeySourceError(error);
        }
      }
      throw new errors.JWKSNoMatchingKey();
    };

    const verifyOptions = {
      issuer: options.issuer,
      audience: options.audience,
      requiredClaims: ['exp'],
      algorithms: [algorithm],
    };

    return async (token) => {
      const { payload } = await jwtVerify(token, getKey, verifyOptions);
      return payload;
    };
  }

  /**
   * @param {JWK} key
   */
  static #isPrivateJWK(key) {
    return (
      key.kty === 'oct' ||
      'd' in key ||
      'p' in key ||
      'q' in key ||
      'dp' in key ||
      'dq' in key ||
      'qi' in key ||
      'oth' in key ||
      'k' in key
    );
  }

  /**
   * Create middleware that authenticates bearer JWTs.
   *
   * @returns {import('express').RequestHandler}
   */
  createMiddleware() {
    return async (request, response, next) => {
      let token;
      if (this.tokenLocation === 'header') {
        token = request
          .get(this.parameterName)
          ?.match(/^Bearer\s+(\S+)$/i)?.[1];
      } else {
        const queryValues = new URL(
          request.originalUrl,
          'http://localhost',
        ).searchParams.getAll(this.parameterName);
        if (queryValues.length === 1 && queryValues[0].length > 0) {
          token = queryValues[0];
        }
      }

      if (!token) {
        response.set('WWW-Authenticate', 'Bearer').status(401).send();
        return;
      }

      try {
        const payload = await this.verifyJWT(token);
        if (
          this.requiredScope &&
          (typeof payload.scope !== 'string' ||
            !payload.scope.split(/\s+/).includes(this.requiredScope))
        ) {
          response.set('WWW-Authenticate', 'Bearer').status(401).send();
          return;
        }
      } catch (error) {
        if (error instanceof JWTKeySourceError) {
          console.error('Error verifying bearer JWT:', error.cause);
          response.status(503).send();
          return;
        }
        if (
          error instanceof errors.JOSEError &&
          !(error instanceof errors.JWKSTimeout)
        ) {
          response.set('WWW-Authenticate', 'Bearer').status(401).send();
          return;
        }
        console.error('Error verifying bearer JWT:', error);
        response.status(503).send();
        return;
      }
      next();
    };
  }
}

export default BearerSecurityScheme;
