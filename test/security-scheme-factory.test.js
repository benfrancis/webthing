import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ComboSecurityScheme from '../src/combo-security-scheme.js';
import NoSecurityScheme from '../src/no-security-scheme.js';
import SecuritySchemeFactory from '../src/security-scheme-factory.js';

describe('SecuritySchemeFactory', () => {
  it('creates nested combo schemes and reuses cached references', () => {
    const factory = new SecuritySchemeFactory({
      nosec_sc: { scheme: 'nosec' },
      nested_sc: { scheme: 'combo', allOf: ['nosec_sc', 'nosec_sc'] },
      combined_sc: { scheme: 'combo', allOf: ['nested_sc', 'nosec_sc'] },
    });

    const scheme = factory.create('combined_sc');

    assert.ok(scheme instanceof ComboSecurityScheme);
    assert.ok(scheme.securitySchemes[0] instanceof ComboSecurityScheme);
    assert.ok(scheme.securitySchemes[1] instanceof NoSecurityScheme);
    assert.equal(
      scheme.securitySchemes[0].securitySchemes[0],
      scheme.securitySchemes[1],
    );
    assert.equal(factory.create('combined_sc'), scheme);
  });

  it('rejects references to undefined schemes', () => {
    const factory = new SecuritySchemeFactory({});

    assert.throws(
      () => factory.create('missing'),
      new TypeError('Thing security scheme "missing" is not defined'),
    );
  });

  it('rejects circular combo references', () => {
    const factory = new SecuritySchemeFactory({
      first_sc: { scheme: 'combo', allOf: ['second_sc', 'nosec_sc'] },
      second_sc: { scheme: 'combo', allOf: ['first_sc', 'nosec_sc'] },
      nosec_sc: { scheme: 'nosec' },
    });

    assert.throws(
      () => factory.create('first_sc'),
      new TypeError('Circular security scheme reference involving "first_sc"'),
    );
  });
});
