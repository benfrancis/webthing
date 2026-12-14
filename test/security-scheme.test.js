import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import NoSecurityScheme from '../src/no-security-scheme.js';
import SecurityScheme from '../src/security-scheme.js';

describe('SecurityScheme', () => {
  it('requires subclasses to implement middleware', () => {
    const scheme = new SecurityScheme({ scheme: 'basic' });

    assert.throws(
      () => scheme.createMiddleware(),
      new TypeError(
        'No middleware is implemented for the "basic" security scheme',
      ),
    );
  });
});

describe('NoSecurityScheme', () => {
  it('allows requests to continue', () => {
    const scheme = new NoSecurityScheme({ scheme: 'nosec' });
    let continued = false;

    scheme.createMiddleware()({}, {}, () => {
      continued = true;
    });

    assert.equal(continued, true);
  });

  it('rejects descriptions for other security schemes', () => {
    assert.throws(
      () => new NoSecurityScheme({ scheme: 'basic' }),
      new TypeError('NoSecurityScheme requires the "nosec" scheme'),
    );
  });
});
