import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import EventAffordance from '../src/event-affordance.js';
import DataSchema from '../src/data-schema.js';
import ValidationError from '../src/validation-error.js';

describe('EventAffordance', () => {
  describe('constructor', () => {
    it('should parse event metadata and its data schema', () => {
      const event = new EventAffordance('overheated', {
        title: 'Overheated',
        description: 'The device has overheated',
        data: { type: 'number', minimum: 0 },
      });

      assert.equal(event.name, 'overheated');
      assert.equal(event.title, 'Overheated');
      assert.equal(event.description, 'The device has overheated');
      assert.deepEqual(event.data, { type: 'number', minimum: 0 });
      assert.ok(event.dataSchema instanceof DataSchema);
      assert.equal(event.dataSchema.validate(42), true);
      assert.equal(event.dataSchema.validate('hot'), false);
    });

    it('should reject invalid data member types', () => {
      assert.throws(
        () => new EventAffordance('invalid', { data: 'not-an-object' }),
        (error) => {
          assert.ok(error instanceof ValidationError);
          assert.equal(error.validationErrors[0].field, 'events.invalid.data');
          assert.equal(
            error.validationErrors[0].description,
            'data member is not valid',
          );
          return true;
        },
      );
    });
  });

  describe('getMetadata', () => {
    it('should include event data and generate an encoded SSE form', () => {
      const event = new EventAffordance('door/open', {
        title: 'Door opened',
        data: { type: 'string' },
      });

      assert.deepEqual(event.getMetadata(), {
        title: 'Door opened',
        data: { type: 'string' },
        forms: [
          {
            href: 'events/door%2Fopen',
            op: ['subscribeevent', 'unsubscribeevent'],
            contentType: 'application/json',
            subprotocol: 'sse',
          },
          {
            href: '/',
            op: ['subscribeevent', 'unsubscribeevent'],
            subprotocol: 'webthingprotocol',
          },
        ],
      });
    });

    it('should omit data when no event data schema is provided', () => {
      const event = new EventAffordance('heartbeat', {});

      assert.deepEqual(event.getMetadata(), {
        forms: [
          {
            href: 'events/heartbeat',
            op: ['subscribeevent', 'unsubscribeevent'],
            contentType: 'application/json',
            subprotocol: 'sse',
          },
          {
            href: '/',
            op: ['subscribeevent', 'unsubscribeevent'],
            subprotocol: 'webthingprotocol',
          },
        ],
      });
    });
  });
});
