/**
 * Security Scheme Description
 *
 * @typedef {{
 *   '@type'?: string|Array<string>,
 *   description?: string,
 *   descriptions?: Record<string,string>,
 *   proxy?: string,
 *   scheme: string,
 *   authorization?: string,
 *   token?: string,
 *   refresh?: string,
 *   scopes?: string|Array<string>,
 *   flow?: string,
 *   name?: string,
 *   alg?: string,
 *   format?: string,
 *   in?: string,
 *   oneOf?: Array<string>,
 *   allOf?: Array<string>,
 * }} SecuritySchemeDescription
 */

/**
 * Expected Response
 *
 * @typedef {{
 *   contentType: string
 * }} ExpectedResponse
 */

/**
 * Additional Expected Response
 *
 * @typedef {{
 *   success?: boolean,
 *   contentType?: string,
 *   schema?: string
 * }} AdditionalExpectedResponse
 */

/**
 * Data Schema Description
 *
 * @typedef {{
 *   '@type'?: string|Array<string>,
 *   title?: string,
 *   titles?: Record<string,string>,
 *   description?: string,
 *   descriptions?: Record<string,string>,
 *   const?: any,
 *   default?: any,
 *   unit?: string,
 *   minimum?: number,
 *   maximum?: number,
 *   properties?: Record<string, DataSchemaDescription>,
 *   required?: Array<string>,
 *   items?: DataSchemaDescription,
 *   oneOf?: Array<DataSchemaDescription>,
 *   enum?: Array<any>,
 *   readOnly?: boolean,
 *   writeOnly?: boolean,
 *   format?: string,
 *   type?: 'object'|'array'|'string'|'number'|'integer'|'boolean'|'null'
 * }} DataSchemaDescription
 */

/**
 * Form
 *
 * @typedef {{
 *   href: string,
 *   contentType?: string,
 *   contentCoding?: string,
 *   security?: string|Array<string>,
 *   scopes?: string|Array<string>,
 *   response?: ExpectedResponse,
 *   additionalResponses?: Array<AdditionalExpectedResponse>,
 *   subprotocol?: string,
 *   op?: string|Array<string>
 * }} Form
 */
// TODO: Constrain set of possible values for op

/**
 * @typedef {{
 *   '@type'?: string|Array<string>,
 *   title?: string,
 *   description?: string
 * }} InteractionDescription
 */

/**
 * Property Description
 *
 * @typedef {InteractionDescription & DataSchemaDescription & {
 *   forms: Array<Form>,
 *   observable?: boolean|undefined
 * }} PropertyDescription
 */

/**
 * Partial Property Description
 *
 * Same as PropertyDescription but forms is optional
 *
 * @typedef {InteractionDescription & DataSchemaDescription & {
 *   forms?: Array<Form>,
 *   observable?: boolean|undefined
 * }} PartialPropertyDescription
 */

/**
 * Action Description
 *
 * @typedef { InteractionDescription & {
 *   forms: Array<Form>,
 *   input?: DataSchemaDescription,
 *   output?: DataSchemaDescription,
 *   safe?: boolean,
 *   idempotent?: boolean,
 *   synchronous?: boolean,
 * }} ActionDescription
 */

/**
 * Partial Action Description
 *
 * Same as ActionDescription but forms is optional
 *
 * @typedef { InteractionDescription & {
 *   forms?: Array<Form>,
 *   input?: DataSchemaDescription,
 *   output?: DataSchemaDescription,
 *   safe?: boolean,
 *   idempotent?: boolean,
 *   synchronous?: boolean,
 * }} PartialActionDescription
 */

/**
 * Event Description
 *
 * @typedef {InteractionDescription & {
 *   forms: Array<Form>,
 *   subscription?: DataSchemaDescription,
 *   data?: DataSchemaDescription,
 *   dataResponse?: DataSchemaDescription,
 *   cancellation?: DataSchemaDescription,
 * }} EventDescription
 */

/**
 * Partial Event Description
 *
 * @typedef {InteractionDescription & {
 *   forms?: Array<Form>,
 *   subscription?: DataSchemaDescription,
 *   data?: DataSchemaDescription,
 *   dataResponse?: DataSchemaDescription,
 *   cancellation?: DataSchemaDescription,
 * }} PartialEventDescription
 */

/**
 * Thing Description
 *
 * @typedef {{
 *   '@context': string|Array<string|Record<string, string>>,
 *   '@type'?: string|Array<string>,
 *   id?: string,
 *   title: string,
 *   description?: string,
 *   base?: string,
 *   properties?: Record<string, PropertyDescription>,
 *   actions?: Record<string, ActionDescription>,
 *   events?: Record<string, EventDescription>,
 *   forms?: Array<Form>,
 *   security: string|Array<string>,
 *   securityDefinitions: Record<string, SecuritySchemeDescription>
 * }} ThingDescription
 */

/**
 * Partial Thing Description
 *
 * Like a Thing Description but all members except title are optional and
 * property descriptions may be partial.
 *
 * @typedef {{
 *   '@context'?: string|Array<string|Record<string, string>>,
 *   '@type'?: string|Array<string>,
 *   id?: string,
 *   title: string,
 *   description?: string,
 *   base?: string,
 *   properties?: Record<string, PartialPropertyDescription>,
 *   actions?: Record<string, PartialActionDescription>,
 *   events?: Record<string, PartialEventDescription>,
 *   forms?: Array<Form>,
 *   security?: string|Array<string>,
 *   securityDefinitions?: Record<string, SecuritySchemeDescription>
 * }} PartialThingDescription
 */

/**
 * Action Status
 *
 * @typedef {{
 *   status: 'pending'|'running'|'completed'|'failed',
 *   href?: string,
 *   output?: any,
 *   error?: ProblemDetails,
 *   timeRequested?: string,
 *   timeEnded?: string
 * }} ActionStatus
 */

/**
 * Problem Details
 *
 * Conforming to RFC 9457 https://www.rfc-editor.org/info/rfc9457/
 *
 * @typedef {{
 *   type?: string,
 *   title?: string,
 *   status?: number,
 *   detail?: string,
 *   instance?: string
 * }} ProblemDetails
 */

/**
 * Web Thing Protocol Message
 *
 * @typedef {{
 *   thingID: string,
 *   messageID: string,
 *   messageType: 'request'|'response'|'notification',
 *   operation:
 *     'readproperty'|'writeproperty'|'observeproperty'|'unobserveproperty'|
 *     'invokeaction'|'queryaction'|'cancelaction'|'subscribeevent'|
 *     'unsubscribeevent'|'readallproperties'|'writeallproperties'|
 *     'readmultipleproperties'|'writemultipleproperties'|
 *     'observeallproperties'|'unobserveallproperties'|'subscribeallevents'|
 *     'unsubscribeallevents'|'queryallactions',
 *   name: string,
 *   timestamp?: string,
 *   correlationID?: string,
 *   value?: any,
 *   error?: ProblemDetails
 * }} WebThingProtocolMessage
 */
