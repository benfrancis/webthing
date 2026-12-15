import SecurityScheme from './security-scheme.js';
import BearerSecurityScheme from './bearer-security-scheme.js';

/**
 * Implementation of OAuth2SecurityScheme from WoT Thing Description.
 *
 * https://www.w3.org/TR/wot-thing-description/#oauth2securityscheme
 */
class OAuth2SecurityScheme extends SecurityScheme {
  /**
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @param {import('./bearer-security-scheme.js').JWTVerificationOptions|undefined} options
   */
  constructor(description, options) {
    super(description);

    if (description.scheme !== 'oauth2') {
      throw new TypeError('OAuth2SecurityScheme requires the "oauth2" scheme');
    }
    this.jwtOptions = options;

    if (typeof description.flow !== 'string' || description.flow.length === 0) {
      throw new TypeError(
        'OAuth2SecurityScheme requires a non-empty authorization flow',
      );
    }
    for (const endpoint of /** @type {Array<'authorization'|'token'|'refresh'>} */ ([
      'authorization',
      'token',
      'refresh',
    ])) {
      if (
        description[endpoint] !== undefined &&
        typeof description[endpoint] !== 'string'
      ) {
        throw new TypeError(
          `OAuth2SecurityScheme ${endpoint} endpoint must be a string`,
        );
      }
    }
    if (
      description.scopes !== undefined &&
      !(
        typeof description.scopes === 'string' ||
        (Array.isArray(description.scopes) &&
          description.scopes.every((scope) => typeof scope === 'string'))
      )
    ) {
      throw new TypeError(
        'OAuth2SecurityScheme scopes must be a string or an array of strings',
      );
    }

    if (description.flow === 'code') {
      if (!description.authorization || !description.token) {
        throw new TypeError(
          'OAuth2SecurityScheme code flow requires authorization and token endpoints',
        );
      }
    } else if (description.flow === 'client') {
      if (!description.token) {
        throw new TypeError(
          'OAuth2SecurityScheme client flow requires a token endpoint',
        );
      }
      if (description.authorization !== undefined) {
        throw new TypeError(
          'OAuth2SecurityScheme client flow must not include an authorization endpoint',
        );
      }
    }
  }

  /**
   * Create middleware that authenticates OAuth2 JWT access tokens.
   *
   * @returns {import('express').RequestHandler}
   */
  createMiddleware() {
    return new BearerSecurityScheme(
      {
        scheme: 'bearer',
        format: 'jwt',
        alg: this.jwtOptions?.alg ?? 'ES256',
      },
      this.jwtOptions,
    ).createMiddleware();
  }
}

export default OAuth2SecurityScheme;
