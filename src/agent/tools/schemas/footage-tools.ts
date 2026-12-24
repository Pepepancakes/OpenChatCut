import type { AgentToolSchema } from '../../tool-schema';

export const FOOTAGE_TOOL_SCHEMAS: AgentToolSchema[] = [
  {
    name: 'scan_footage',
    description: [
      'Find the sharp, lively, steady and loud moments in imported videos and photos, on this computer (no model provider, no network).',
      'Use it to decide where to look in a folder of phone footage, then judge the frames yourself with view_asset_frames:',
      'it cannot tell what is happening, who is in the picture, or whether a moment is funny.',
      'Returns moments ranked best first, each with source times, scores from 0 to 100, warning flags, the faces found, and sameAs when it nearly repeats a better one.',
      'Compare videos with videos and photos with photos: a photo cannot score for movement or sound, so its score means something else.',
      'A face that is found is really there; "none found" is weak, because small, turned or covered faces are missed.',
      'A large folder takes several calls: while the answer says done:false, call again with the same arguments. Nothing in the project is changed.',
    ].join(' '),
    input_schema: {
      type: 'object',
      properties: {
        assetIds: { type: 'array', items: { type: 'string' }, description: 'Pool asset ids (prefix ok). Omit for every video and photo in the media pool.' },
        momentSeconds: { type: 'number', minimum: 1, maximum: 15, description: 'Length of each video moment (default 3).' },
        perClip: { type: 'integer', minimum: 1, maximum: 6, description: 'Most moments to return from one video (default 2).' },
        offset: { type: 'integer', minimum: 0, description: 'Skip this many moments of the ranking; use nextOffset from the last answer.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Moments per answer (default 40).' },
      },
    },
  },
];

export const FOOTAGE_TOOL_NAMES = new Set(FOOTAGE_TOOL_SCHEMAS.map((tool) => tool.name));
