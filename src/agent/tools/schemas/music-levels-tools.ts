import type { AgentToolSchema } from '../../tool-schema';

export const MUSIC_LEVELS_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'sync_graphic_to_music',
    description: [
      'Make a motion graphic\'s bars follow the actual sound of the music, on-device (no model, no network). Measures how',
      'loud 24 frequency bands (bass to treble) are throughout the graphic and stores the result in its musicLevels',
      'property. Only works on a motion graphic whose code reads item.props.musicLevels, such as the family-mashup overlay.',
      'Place both the graphic and the music on the timeline first. The measurement follows each music clip\'s position,',
      'trim, speed, volume and fades, so call this again after changing any of those or moving the graphic.',
      'Never write musicLevels by hand.',
    ].join(' '),
    input_schema: {
      type: 'object',
      properties: {
        graphicItemId: { type: 'string', description: 'Timeline motion-graphic clip id (prefix ok).' },
        musicItemIds: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: 'Timeline audio or video clip ids (prefix ok) to listen to. Pass every piece if the song is cut into several clips.',
        },
      },
      required: ['graphicItemId', 'musicItemIds'],
    },
  },
];

export const MUSIC_LEVELS_TOOL_NAMES = new Set(MUSIC_LEVELS_TOOL_SCHEMAS.map((t) => t.name));
