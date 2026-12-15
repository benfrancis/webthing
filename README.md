# webthing

Work-in-progress Node.js implementation of the [Web Thing Protocol](https://w3c.github.io/web-thing-protocol/) - a universal application layer protocol for the [Web of Things](http://w3c.org/WoT) built on HTTP and WebSockets.

The library will include implementations of the [Web Thing Protocol WebSocket sub-protocol](https://w3c.github.io/web-thing-protocol/#websocket-connection) and proposed [Web Thing Protocol HTTP sub-protocol](https://w3c.github.io/web-thing-protocol/proposals/http-subprotocol/#http-subprotocol),
which enable you to monitor and control connected devices over the web. Things expose [WoT Thing Descriptions](https://www.w3.org/TR/wot-thing-description/) which describe their capabilities and how to interact with them, and will be discoverable using mechanisms defined in [WoT Discovery](https://www.w3.org/TR/wot-discovery/).

This library is intended as a replacement for the discontinued WebThings [webthing-node](http://github.com/WebThingsIO/webthing-node) library, which implemented the legacy [Web Thing API](https://webthings.io/api/).

## Example Web Thing

To run an example web thing representing a lamp:

`$ npm run example`

## Create Your Own Web Thing

Import the webthing library (once published):

```javascript
import { Thing, ThingServer } from 'webthing';
```

Create a partial Thing Description without Forms:

```javascript
const partialTD = {
  title: 'My Lamp',
  description: 'A web connected lamp',
  properties: {
    on: {
      type: 'boolean',
      title: 'On/Off',
      description: 'Whether the lamp is turned on',
    },
    level: {
      type: 'integer',
      title: 'Brightness',
      description: 'The level of light from 0-100',
      unit: 'percent',
      minimum: 0,
      maximum: 100,
    },
  },
  actions: {
    fade: {
      title: 'Fade',
      description: 'Fade the lamp to a given level',
      synchronous: false,
      input: {
        type: 'object',
        properties: {
          level: {
            title: 'Brightness',
            type: 'integer',
            minimum: 0,
            maximum: 100,
            unit: 'percent',
          },
          duration: {
            title: 'Duration',
            type: 'integer',
            minimum: 0,
            unit: 'milliseconds',
          },
        },
      },
    },
  },
  events: {
    overheated: {
      title: 'Overheated',
      data: {
        type: 'number',
        unit: 'degree celsius',
      },
      description: 'The lamp has exceeded its safe operating temperature',
    },
  },
};
```

Instantiate a Web Thing from the partial Thing Description:

```javascript
const thing = new Thing(partialTD);
```

### Properties

Set property read and write handlers for each property defined in the Thing Description:

```javascript
thing.setPropertyReadHandler('on', async function () {
  return true;
});

thing.setPropertyReadHandler('level', async function () {
  return 50;
});

thing.setPropertyWriteHandler('on', async function (value) {
  // Update the lamp on/off state.
});

thing.setPropertyWriteHandler('level', async function (value) {
  // Update the lamp level.
});
```

Property values must conform to the data schema defined in the Thing Description.

Property changes are emitted automatically when an observable property is written via its write handler, but for other property changes you should explicitly call `emitPropertyChange()` to notify active SSE observers:

```javascript
await thing.emitPropertyChange('on', true);
```

If the value argument is omitted then the current value is read using the read handler and that value is emitted:

```javascript
await thing.emitPropertyChange('on');
```

### Actions

Set action invoke handlers for each action defined in the Thing Description:

```javascript
thing.setActionInvokeHandler('fade', async (input, signal) => {
  // Check signal.aborted or listen for its "abort" event during long-running work.
});
```

Action inputs and outputs must conform to their respective data schemas defined in the Thing Description.

For synchronous actions set `synchronous` to `true` in the Thing Description. The invoke handler should accept the action input as an argument and return a promise which resolves with the action output.

For asynchronous actions set `synchronous` to `false` in the Thing Description. The invoke handler should accept the action input as its first argument, and an optional `AbortSignal` as a second argument so the action can be stopped if the request is cancelled.

### Events

Call `emitEvent()` whenever an event occurs for one of the
event affordances defined in the Thing Description, passing the event name and data payload (if any) as arguments:

```javascript
thing.emitEvent('overheated', 90);
```

Event payloads must conform to the event data schema defined in the Thing Description.

## Thing Server

Expose the Thing to the Web of Things by instantiating a Thing Server for the Thing, then calling start() to start its web server (providing a port number as an argument):

```javascript
const server = new ThingServer(thing);

server.start(8080);
```

To serve over HTTPS, provide Node.js HTTPS server options with your certificate and private key. The optional `domain` replaces the request host in the generated Thing Description:

```javascript
import { readFileSync } from 'node:fs';

const secureServer = new ThingServer(thing, {
  tls: {
    key: readFileSync('/path/to/private-key.pem'),
    cert: readFileSync('/path/to/certificate.pem'),
  },
  domain: 'thing.example.com',
});

secureServer.start(8443);
```

The certificate and key must be obtained and renewed by your deployment; do not commit private keys to your project. Without `tls` options, the server continues to use HTTP.

### WebSocket

The server exposes a shared WebSocket endpoint at `/`. Each property, action,
and event affordance includes a `webthingprotocol` Form pointing to that
endpoint in the Thing Description. Connect using the advertised `ws:` or
`wss:` URL and the `webthingprotocol` subprotocol.

At this stage the server establishes and authenticates WebSocket connections,
but does not yet process Web Thing Protocol messages.

### SecurityScheme

#### BasicSecurityScheme

To require HTTP Basic authentication, define a `basic` security scheme and configure the expected credentials on the server:

```javascript
const thing = new Thing({
  title: 'Private Thing',
  securityDefinitions: {
    basic_sc: { scheme: 'basic' },
  },
  security: 'basic_sc',
});

const server = new ThingServer(thing, {
  basic: {
    username: process.env.THING_USERNAME,
    password: process.env.THING_PASSWORD,
  },
});
```

Consumers must send `Authorization: Basic <base64(username:password)>` when accessing Thing interaction endpoints. `GET /` remains public so consumers can retrieve the Thing Description. Basic credentials should only be sent over HTTPS, either directly to the Thing Server or through a trusted TLS-terminating proxy.

#### APISecurityScheme

To require an API key, define an `apikey` security scheme with a parameter `name`. API keys are read from a named query parameter by default, or from a header when `in` is set to `header`:

```javascript
const thing = new Thing({
  title: 'Private Thing',
  securityDefinitions: {
    api_key_sc: {
      scheme: 'apikey',
      in: 'header',
      name: 'X-API-Key',
    },
  },
  security: 'api_key_sc',
});

const server = new ThingServer(thing, {
  apiKey: process.env.THING_API_KEY,
});
```

`name` is required. The server supports header and query parameter locations only. API keys should only be sent over HTTPS; query-string keys can be recorded in browser history, logs, and referrer headers, so header transport is preferred.

#### BearerSecurityScheme

To require JWT bearer authentication, define a bearer scheme in the partial Thing Description and configure trusted JWT verification keys when constructing the server:

```javascript
const partialTD = {
  title: 'Private Thing',
  securityDefinitions: {
    bearer_sc: {
      scheme: 'bearer',
      format: 'jwt',
      alg: 'RS256',
    },
  },
  security: 'bearer_sc',
};

const thing = new Thing(partialTD);
const server = new ThingServer(thing, {
  jwt: {
    issuer: 'https://issuer.example.com/',
    audience: 'my-thing',
    // Supply a static public JWKS, a JWKS URI, or both.
    jwksUri: 'https://issuer.example.com/.well-known/jwks.json',
  },
});
```

By default, consumers must send `Authorization: Bearer <JWT>` when accessing Thing interaction endpoints. Set `name` to use a custom header name; the header value must still use the `Bearer <JWT>` format. Set `in: 'query'` to accept a raw JWT in the query parameter named by `name` (required for query transport). `GET /` remains public so consumers can retrieve the Thing Description. Static keys can be supplied as a standard public JWKS using `jwt.jwks`; when both `jwks` and `jwksUri` are configured, static keys are checked first and remote keys are resolved on demand. The token signature, issuer, audience, and required expiration (`exp`) claim are verified. The server supports signed JWTs using asymmetric algorithms; if `alg` is omitted from the TD, the WoT default `ES256` is enforced. Remote JWKS URLs must use HTTPS, except for loopback addresses used in local development. Bearer JWTs should only be sent over HTTPS, either directly to the Thing Server or through a trusted TLS-terminating proxy. Query-string tokens can be recorded in browser history, logs, and referrer headers, so header transport is preferred.

#### OAuth2SecurityScheme

The Thing Description can describe either the OAuth2 authorization-code flow (`flow: 'code'`, with both `authorization` and `token` endpoints) or the client-credentials flow (`flow: 'client'`, with a `token` endpoint and no `authorization` endpoint). For example:

```javascript
const thing = new Thing({
  title: 'OAuth2 Protected Thing',
  securityDefinitions: {
    oauth2_sc: {
      scheme: 'oauth2',
      flow: 'code',
      authorization: 'https://issuer.example.com/authorize',
      token: 'https://issuer.example.com/token',
      scopes: ['read'],
    },
  },
  security: 'oauth2_sc',
});

const server = new ThingServer(thing, {
  jwt: {
    issuer: 'https://issuer.example.com/',
    audience: 'my-thing',
    jwksUri: 'https://issuer.example.com/.well-known/jwks.json',
  },
});
```

`ThingServer` does not run the OAuth2 authorization flow, exchange authorization codes, or refresh tokens. The consumer obtains an access token from the configured authorization server and sends it as `Authorization: Bearer <JWT>`. The server verifies that JWT's signature, issuer, audience, and expiration using the same `jwt` options as `BearerSecurityScheme`; set `jwt.alg` to the token's signing algorithm (defaults to `ES256`). The `scopes` metadata is not enforced by the server, and opaque OAuth2 access tokens are not supported. The same JWT validation applies to tokens obtained through either flow.

#### ComboSecurityScheme

A `combo` security scheme combines other schemes by referencing their names in
`securityDefinitions`. Use `allOf` to require every referenced scheme, or
`oneOf` to accept any one of them. A combination must reference at least two
defined schemes, and must specify exactly one of `allOf` or `oneOf`.

For example, this Thing requires both Basic authentication and an API key:

```javascript
const thing = new Thing({
  title: 'Private Thing',
  securityDefinitions: {
    basic_sc: { scheme: 'basic' },
    api_key_sc: {
      scheme: 'apikey',
      in: 'header',
      name: 'X-API-Key',
    },
    combined_sc: {
      scheme: 'combo',
      allOf: ['basic_sc', 'api_key_sc'],
    },
  },
  security: 'combined_sc',
});

const server = new ThingServer(thing, {
  basic: {
    username: process.env.THING_USERNAME,
    password: process.env.THING_PASSWORD,
  },
  apiKey: process.env.THING_API_KEY,
});
```

Replace `allOf` with `oneOf` if either credential is sufficient. Combo schemes
can reference other combo schemes, and each referenced scheme uses the same
server configuration as when used directly. `ThingServer` supports one
top-level security scheme; a combo can combine multiple schemes under that
single definition.

## Development

### Type Checking

You can type check this library against JSDoc annotations with:

`$ npm run typecheck`

### Fixing Formatting

`$ npm run format` (to write the changes)

`$ npm run format:check` (just to run checks without writing)

### Lint

Run the linter with:

`$ npm run lint`

### Running Tests

You can run tests with:

`$ npm test`
