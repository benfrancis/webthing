import NoSecurityScheme from './no-security-scheme.js';
import ComboSecurityScheme from './combo-security-scheme.js';
import BasicSecurityScheme from './basic-security-scheme.js';
import BearerSecurityScheme from './bearer-security-scheme.js';
import OAuth2SecurityScheme from './oauth2-security-scheme.js';
import APISecurityScheme from './api-security-scheme.js';

/** @typedef {import('./security-scheme.js').default} SecurityScheme */
/** @typedef {import('./basic-security-scheme.js').BasicAuthenticationOptions} BasicAuthenticationOptions */
/** @typedef {import('./bearer-security-scheme.js').JWTVerificationOptions} JWTVerificationOptions */

/**
 * @typedef {{
 *   basic?: BasicAuthenticationOptions,
 *   jwt?: JWTVerificationOptions,
 *   apiKey?: string
 * }} SecuritySchemeFactoryOptions
 */

class SecuritySchemeFactory {
  /** @type {Map<string, SecurityScheme>} */
  #securitySchemeCache = new Map();

  /**
   * @param {Record<string, import('./types.js').SecuritySchemeDescription>} securityDefinitions
   * @param {SecuritySchemeFactoryOptions} [options]
   */
  constructor(securityDefinitions, options = {}) {
    this.securityDefinitions = securityDefinitions;
    this.options = options;
  }

  /**
   * @param {string} name
   * @returns {SecurityScheme}
   */
  create(name) {
    return this.#create(name, new Set());
  }

  /**
   * @param {string} name
   * @param {Set<string>} ancestors
   * @returns {SecurityScheme}
   */
  #create(name, ancestors) {
    const cachedScheme = this.#securitySchemeCache.get(name);
    if (cachedScheme) {
      return cachedScheme;
    }
    if (ancestors.has(name)) {
      throw new TypeError(
        `Circular security scheme reference involving "${name}"`,
      );
    }

    const description = this.securityDefinitions[name];
    if (!description) {
      throw new TypeError(`Thing security scheme "${name}" is not defined`);
    }

    const childAncestors = new Set(ancestors);
    childAncestors.add(name);
    /** @type {SecurityScheme} */
    let securityScheme;
    switch (description.scheme) {
      case 'nosec':
        securityScheme = new NoSecurityScheme(description);
        break;
      case 'basic':
        securityScheme = new BasicSecurityScheme(
          description,
          this.options.basic,
        );
        break;
      case 'bearer':
        securityScheme = new BearerSecurityScheme(
          description,
          this.options.jwt,
        );
        break;
      case 'oauth2':
        securityScheme = new OAuth2SecurityScheme(
          description,
          this.options.jwt,
        );
        break;
      case 'apikey':
        securityScheme = new APISecurityScheme(
          description,
          this.options.apiKey,
        );
        break;
      case 'combo': {
        const referencedNames =
          ComboSecurityScheme.getReferencedNames(description);
        /** @type {Record<string, SecurityScheme>} */
        const referencedSchemes = Object.create(null);
        for (const referencedName of referencedNames) {
          referencedSchemes[referencedName] = this.#create(
            referencedName,
            childAncestors,
          );
        }
        securityScheme = new ComboSecurityScheme(
          description,
          referencedSchemes,
        );
        break;
      }
      default:
        throw new TypeError(
          `ThingServer does not support the "${description.scheme}" security scheme`,
        );
    }
    this.#securitySchemeCache.set(name, securityScheme);
    return securityScheme;
  }
}

export default SecuritySchemeFactory;
