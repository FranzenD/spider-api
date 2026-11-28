type Schema = Record<string, unknown>;

const ref = (name: string) => ({ $ref: '#/components/schemas/' + name });
const json = (schema: Schema) => ({ content: { 'application/json': { schema } } });
const response = (description: string, schema: Schema) => ({ description, ...json(schema) });
const error = (description: string) => response(description, ref('Error'));

const string = { type: 'string' };
const timestamp = { type: 'string', format: 'date-time' };
const areaId = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$', example: '740065516' };
const stopName = { type: 'string', maxLength: 200 };
const stops = { type: 'array', items: ref('StopLocation') };
const areaIdParameter = {
  name: 'areaId',
  in: 'query',
  description: 'Override the active stop with a stop group ID returned by stop search.',
  schema: areaId,
};

const trafficErrors = {
  '500': error('Failed to load the configuration or fetch traffic data.'),
  '502': error('Trafiklab returned invalid departure data.'),
  '504': error('Trafiklab did not respond in time.'),
};

export const openApiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Spider API',
    version: '1.0.0',
    description: 'Live public transport departures and stop configuration.',
  },
  paths: {
    '/api/traffic': {
      get: {
        tags: ['Traffic'],
        summary: 'Get departures',
        description:
          'By default, returns the next upcoming, non-cancelled departure toward the saved destination. Supply all=true or an areaId to get departures in all directions.',
        parameters: [
          {
            name: 'all',
            in: 'query',
            description: 'Set to true to get departures in all directions at the active stop.',
            schema: { type: 'boolean', default: false },
          },
          areaIdParameter,
        ],
        responses: {
          '200': response('One departure or a list of departures.', {
            oneOf: [ref('SingleDeparture'), ref('Departures')],
          }),
          '400': error('Invalid areaId.'),
          '404': error('No upcoming departure toward the saved destination.'),
          '409': error('The active stop has no saved destination.'),
          ...trafficErrors,
        },
      },
    },
    '/api/traffic/{direction}': {
      get: {
        tags: ['Traffic'],
        summary: 'Get the first departure matching a direction',
        parameters: [
          {
            name: 'direction',
            in: 'path',
            required: true,
            description: 'Direction to match, ignoring case and surrounding whitespace.',
            schema: { type: 'string', example: 'Stockholm' },
          },
          areaIdParameter,
        ],
        responses: {
          '200': response(
            'First matching departure in the Trafiklab response.',
            ref('SingleDeparture')
          ),
          '400': error('Invalid areaId or no departure matching the requested direction.'),
          ...trafficErrors,
        },
      },
    },
    '/api/stops/search': {
      get: {
        tags: ['Stops'],
        summary: 'Search for stop groups',
        parameters: [
          {
            name: 'query',
            in: 'query',
            required: true,
            description: 'Stop name or location, 2–100 characters after trimming.',
            schema: { type: 'string', minLength: 2, maxLength: 100 },
          },
        ],
        responses: {
          '200': response('Matching stop groups.', {
            type: 'object',
            required: ['stops'],
            properties: { stops: { type: 'array', items: ref('StopGroup') } },
          }),
          '400': error('Invalid search query.'),
          '500': error('The server has no Trafiklab API key configured.'),
          '502': error('Stop search failed or Trafiklab returned invalid data.'),
          '504': error('Trafiklab did not respond in time.'),
        },
      },
    },
    '/api/stops/config': {
      get: {
        tags: ['Stops'],
        summary: 'Read the active stop configuration',
        responses: {
          '200': response('Active stop and any saved destination.', ref('StopConfiguration')),
          '500': error('Failed to read the configuration.'),
        },
      },
      put: {
        tags: ['Stops'],
        summary: 'Set the active stop',
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['areaId'],
            properties: { areaId, stopName, stops },
          }),
        },
        responses: {
          '200': response(
            'Active stop and any previously saved destination.',
            ref('StopConfiguration')
          ),
          '400': error('Invalid areaId, stop name or stop locations.'),
          '500': error('Failed to save the configuration.'),
        },
      },
    },
    '/api/stops/config/destination': {
      put: {
        tags: ['Stops'],
        summary: 'Save the destination for the active stop',
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['areaId', 'destination'],
            properties: {
              areaId,
              destination: {
                type: 'string',
                description:
                  'Direction from the current departures, 1–200 characters after trimming.',
                minLength: 1,
                maxLength: 200,
                example: 'Stockholm',
              },
            },
          }),
        },
        responses: {
          '200': response('Active stop with the saved destination.', ref('StopConfiguration')),
          '400': error('Invalid areaId or destination.'),
          '409': error('The requested stop is no longer active.'),
          '422': error('The direction is missing from the current departures.'),
          '500': error('Failed to load departures or save the destination.'),
          '502': error('Trafiklab returned invalid departure data.'),
          '504': error('Trafiklab did not respond in time.'),
        },
      },
    },
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Check whether the backend is running',
        responses: {
          '200': response('Backend status.', {
            type: 'object',
            required: ['status', 'timestamp', 'version'],
            properties: {
              status: { type: 'string', enum: ['OK'] },
              timestamp,
              version: { type: 'string', example: '1.0.0' },
            },
          }),
        },
      },
    },
  },
  components: {
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: { error: string, message: string },
      },
      StopLocation: {
        type: 'object',
        required: ['id', 'name', 'lat', 'lon'],
        properties: { id: string, name: string, lat: { type: 'number' }, lon: { type: 'number' } },
      },
      StopGroup: {
        type: 'object',
        required: ['id', 'name', 'stops'],
        properties: {
          id: areaId,
          name: string,
          stops,
          transport_modes: { type: 'array', items: string },
          area_type: string,
          average_daily_stop_times: { type: 'number' },
        },
      },
      StopConfiguration: {
        type: 'object',
        required: ['areaId'],
        properties: { areaId, stopName, stops, destination: string },
      },
      Departure: {
        type: 'object',
        required: ['realtime', 'route'],
        properties: {
          realtime: { type: 'string', example: '2026-11-28T15:30:00' },
          expected: { type: 'string', example: '2026-11-28T15:29:00' },
          canceled: { type: 'boolean' },
          destination: string,
          route: {
            type: 'object',
            required: ['direction', 'designation'],
            properties: { direction: string, designation: string },
          },
        },
      },
      SingleDeparture: {
        type: 'object',
        required: ['departure'],
        properties: {
          departure: {
            allOf: [
              ref('Departure'),
              {
                type: 'object',
                required: ['nextDepartureIn'],
                properties: { nextDepartureIn: { type: 'string', example: '5 min' } },
              },
            ],
          },
        },
      },
      Departures: {
        type: 'object',
        required: ['departures', 'meta'],
        properties: {
          departures: { type: 'array', items: ref('Departure') },
          meta: {
            type: 'object',
            required: ['timestamp'],
            properties: { timestamp },
          },
        },
      },
    },
  },
};
