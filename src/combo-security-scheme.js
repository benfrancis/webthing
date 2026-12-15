import SecurityScheme from './security-scheme.js';

/**
 * Implementation of ComboSecurityScheme from WoT Thing Description.
 *
 * https://www.w3.org/TR/wot-thing-description/#combosecurityscheme
 */
class ComboSecurityScheme extends SecurityScheme {
  /**
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @returns {Array<string>}
   */
  static getReferencedNames(description) {
    if (description.scheme !== 'combo') {
      throw new TypeError('ComboSecurityScheme requires the "combo" scheme');
    }

    const hasOneOf = Object.hasOwn(description, 'oneOf');
    const hasAllOf = Object.hasOwn(description, 'allOf');
    if (hasOneOf === hasAllOf) {
      throw new TypeError(
        'ComboSecurityScheme requires exactly one of "oneOf" or "allOf"',
      );
    }

    const combination = hasOneOf ? description.oneOf : description.allOf;
    if (
      !Array.isArray(combination) ||
      combination.length < 2 ||
      !combination.every((name) => typeof name === 'string' && name.length > 0)
    ) {
      throw new TypeError(
        'ComboSecurityScheme combination must contain at least two scheme names',
      );
    }
    return combination;
  }

  /**
   * @param {import('./types.js').SecuritySchemeDescription} description
   * @param {Record<string, SecurityScheme>} securitySchemes
   */
  constructor(description, securitySchemes) {
    super(description);

    const combination = ComboSecurityScheme.getReferencedNames(description);

    if (
      !securitySchemes ||
      typeof securitySchemes !== 'object' ||
      Array.isArray(securitySchemes)
    ) {
      throw new TypeError(
        'ComboSecurityScheme requires its referenced security schemes',
      );
    }

    this.combinationType = Object.hasOwn(description, 'oneOf')
      ? 'oneOf'
      : 'allOf';
    this.securitySchemes = combination.map((name) => {
      const scheme = Object.hasOwn(securitySchemes, name)
        ? securitySchemes[name]
        : undefined;
      if (!(scheme instanceof SecurityScheme)) {
        throw new TypeError(
          `ComboSecurityScheme references an unavailable security scheme "${name}"`,
        );
      }
      return scheme;
    });
  }

  /**
   * Create middleware that enforces the combined security schemes.
   *
   * @returns {import('express').RequestHandler}
   */
  createMiddleware() {
    const middlewares = this.securitySchemes.map((scheme) =>
      scheme.createMiddleware(),
    );

    if (this.combinationType === 'allOf') {
      return (request, response, next) => {
        /** @param {number} index */
        const run = (index) => {
          if (index === middlewares.length) {
            next();
            return;
          }
          middlewares[index](request, response, (error) => {
            if (error) {
              next(error);
              return;
            }
            run(index + 1);
          });
        };
        run(0);
      };
    }

    return (request, response, next) => {
      /** @param {number} index */
      const run = (index) => {
        let statusCode = response.statusCode;
        const headers = new Map();
        /** @type {import('express').Response} */
        let responseProxy;
        responseProxy = new Proxy(response, {
          get(target, property) {
            if (property === 'status') {
              /** @param {number} code */
              return (code) => {
                statusCode = code;
                return responseProxy;
              };
            }
            if (property === 'set' || property === 'header') {
              /**
               * @param {string|Record<string, string|string[]>} name
               * @param {string|string[]|undefined} value
               */
              return (name, value) => {
                if (typeof name === 'string') {
                  headers.set(name, value);
                } else {
                  for (const [header, headerValue] of Object.entries(name)) {
                    headers.set(header, headerValue);
                  }
                }
                return responseProxy;
              };
            }
            if (property === 'send' || property === 'end') {
              /** @param {unknown[]} args */
              return (...args) => {
                if (statusCode === 401 && index + 1 < middlewares.length) {
                  run(index + 1);
                  return responseProxy;
                }
                for (const [name, value] of headers) {
                  target.set(name, value);
                }
                target.status(statusCode);
                return Reflect.apply(
                  Reflect.get(target, property),
                  target,
                  args,
                );
              };
            }

            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          },
          set(target, property, value, receiver) {
            if (property === 'statusCode') {
              statusCode = value;
              return true;
            }
            return Reflect.set(target, property, value, receiver);
          },
        });

        middlewares[index](request, responseProxy, (error) => {
          if (error) {
            next(error);
            return;
          }
          next();
        });
      };
      run(0);
    };
  }
}

export default ComboSecurityScheme;
