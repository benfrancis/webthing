import InteractionAffordance from './interaction-affordance.js';
import ValidationError from './validation-error.js';
import DataSchema from './data-schema.js';

/** @import {DataSchemaDescription, EventDescription, PartialEventDescription} from "./types.js" */

/**
 * Event Affordance
 *
 * Represents an EventAffordance from the W3C WoT Thing Description 1.1
 * specification https://www.w3.org/TR/wot-thing-description/#eventaffordance
 */
class EventAffordance extends InteractionAffordance {
  /**
   * Raw data schema description.
   *
   * @type {DataSchemaDescription|undefined}
   */
  data;

  /**
   * Parsed data schema used for validation.
   *
   * @type {DataSchema}
   */
  dataSchema;

  /**
   * Create a new Event Affordance.
   *
   * @param {string} name The name of the EventAffordance from its key in an
   *   events Map.
   * @param {PartialEventDescription} metadata Metadata describing an
   *   EventAffordance from a partial Thing Description.
   */
  constructor(name, metadata) {
    super(name, metadata);

    // Parse data member
    this.#parseDataMember(metadata.data);
    this.dataSchema = new DataSchema(this.data, `events.${this.name}.data`);
  }

  /**
   * Parse data member.
   *
   * @param {DataSchemaDescription|undefined} data
   */
  #parseDataMember(data) {
    if (!(data === undefined || typeof data === 'object')) {
      throw new ValidationError([
        {
          field: `events.${this.name}.data`,
          description: 'data member is not valid',
        },
      ]);
    }
    this.data = data;
  }

  /**
   * @param {string} [webSocketHref]
   * @returns {EventDescription}
   */
  getMetadata(webSocketHref = '/') {
    const metadata = /** @type {EventDescription} */ (super.getMetadata());
    if (this.data !== undefined) {
      metadata.data = this.data;
    }
    metadata.forms = [
      {
        href: `events/${encodeURIComponent(this.name)}`,
        op: ['subscribeevent', 'unsubscribeevent'],
        contentType: 'application/json',
        subprotocol: 'sse',
      },
      {
        href: webSocketHref,
        op: ['subscribeevent', 'unsubscribeevent'],
        subprotocol: 'webthingprotocol',
      },
    ];
    return metadata;
  }
}

export default EventAffordance;
