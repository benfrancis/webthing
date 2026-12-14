import { timingSafeEqual } from 'node:crypto';
import SecurityScheme from './security-scheme.js';

class APISecurityScheme extends SecurityScheme {
  /**
   * Implementation of APISecurityScheme from WoT Thing Description.
   *
   * https://www.w3.org/TR/wot-thing-description/#apikeysecurityscheme
   *
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @param {string|undefined} apiKey
   */
  constructor(description, apiKey) {
    super(description);

    if (description.scheme !== 'apikey') {
      throw new TypeError('APISecurityScheme requires the "apikey" scheme');
    }
    const keyLocation = description.in ?? 'query';
    if (!['header', 'query'].includes(keyLocation)) {
      throw new TypeError(
        'ThingServer API keys must be provided in the header or query',
      );
    }
    if (typeof description.name !== 'string' || description.name.length === 0) {
      throw new TypeError(
        'ThingServer API key parameter name must be a non-empty string',
      );
    }
    if (typeof apiKey !== 'string' || apiKey.length === 0) {
      throw new TypeError('An API key is required for API key security');
    }

    this.apiKey = Buffer.from(apiKey, 'utf8');
    this.keyLocation = keyLocation;
    this.parameterName = description.name;
  }

  /**
   * Create middleware that authenticates API keys.
   *
   * @returns {import('express').RequestHandler}
   */
  createMiddleware() {
    return (request, response, next) => {
      let suppliedKey;
      if (this.keyLocation === 'header') {
        suppliedKey = request.get(this.parameterName);
      } else {
        const queryValues = new URL(
          request.originalUrl,
          'http://localhost',
        ).searchParams.getAll(this.parameterName);
        if (queryValues.length === 1) {
          suppliedKey = queryValues[0];
        }
      }

      if (typeof suppliedKey !== 'string') {
        response.status(401).send();
        return;
      }

      const suppliedKeyBuffer = Buffer.from(suppliedKey, 'utf8');
      const sameLength = suppliedKeyBuffer.length === this.apiKey.length;
      const matches = timingSafeEqual(
        this.apiKey,
        sameLength ? suppliedKeyBuffer : this.apiKey,
      );
      if (!sameLength || !matches) {
        response.status(401).send();
        return;
      }

      next();
    };
  }
}

export default APISecurityScheme;
