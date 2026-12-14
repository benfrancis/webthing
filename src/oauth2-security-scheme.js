import BearerSecurityScheme from './bearer-security-scheme.js';
import SecurityScheme from './security-scheme.js';

/**
 * @typedef {import('./bearer-security-scheme.js').JWTVerificationOptions &
 *   {
 *     alg?: string
 *   }} OAuth2SecurityOptions
 */

class OAuth2SecurityScheme extends SecurityScheme {
  /**
   * Implementation of OAuth2SecurityScheme from WoT Thing Description.
   *
   * https://www.w3.org/TR/wot-thing-description/#oauth2securityscheme
   *
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @param {OAuth2SecurityOptions|undefined} options
   */
  constructor(description, options) {
    super(description);

    if (description.scheme !== 'oauth2') {
      throw new TypeError('OAuth2SecurityScheme requires the "oauth2" scheme');
    }
    if (!options) {
      throw new TypeError('OAuth2 options are required for OAuth2 security');
    }
    if (description.flow !== 'code' && description.flow !== 'client') {
      throw new TypeError('OAuth2 flow must be "code" or "client"');
    }
    if (
      description.flow === 'code' &&
      description.authorization === undefined
    ) {
      throw new TypeError(
        'OAuth2 authorization endpoint is required for the code flow',
      );
    }
    if (
      description.flow === 'client' &&
      description.authorization !== undefined
    ) {
      throw new TypeError(
        'OAuth2 authorization endpoint must not be set for the client flow',
      );
    }
    if (description.token === undefined) {
      throw new TypeError('OAuth2 token endpoint is required');
    }

    OAuth2SecurityScheme.#validateEndpoint(description.token, 'token');
    if (description.authorization !== undefined) {
      OAuth2SecurityScheme.#validateEndpoint(
        description.authorization,
        'authorization',
      );
    }
    if (description.refresh !== undefined) {
      OAuth2SecurityScheme.#validateEndpoint(description.refresh, 'refresh');
    }

    const scope = OAuth2SecurityScheme.#getSingleScope(description.scopes);
    const { issuer, audience, jwks, jwksUri } = options;
    this.accessTokenScheme = new BearerSecurityScheme(
      { scheme: 'bearer', format: 'jwt', alg: options.alg },
      { issuer, audience, jwks, jwksUri, requiredScope: scope },
    );
  }

  /**
   * @param {string} endpoint
   * @param {string} name
   */
  static #validateEndpoint(endpoint, name) {
    let url;
    try {
      if (typeof endpoint !== 'string') {
        throw new TypeError('Endpoint must be a string');
      }
      url = new URL(endpoint);
    } catch (cause) {
      throw new TypeError(`OAuth2 ${name} endpoint must be an absolute URL`, {
        cause,
      });
    }
    if (url.username || url.password) {
      throw new TypeError(
        `OAuth2 ${name} endpoint must not contain credentials`,
      );
    }
  }

  /**
   * @param {string|Array<string>|undefined} scopes
   * @returns {string|undefined}
   */
  static #getSingleScope(scopes) {
    if (scopes === undefined) {
      return undefined;
    }
    const scopeList = Array.isArray(scopes) ? scopes : [scopes];
    if (
      scopeList.length > 1 ||
      scopeList.some(
        (scope) =>
          typeof scope !== 'string' ||
          scope.trim().length === 0 ||
          /\s/.test(scope),
      )
    ) {
      throw new TypeError(
        'ThingServer supports at most one non-empty OAuth2 scope',
      );
    }
    return scopeList[0];
  }

  /**
   * Create middleware that authenticates OAuth2 JWT access tokens.
   *
   * @returns {import('express').RequestHandler}
   */
  createMiddleware() {
    return this.accessTokenScheme.createMiddleware();
  }
}

export default OAuth2SecurityScheme;
