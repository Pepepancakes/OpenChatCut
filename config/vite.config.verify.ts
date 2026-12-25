import assert from 'node:assert/strict';
import { applyAuthoritativeLocalProvider, isolatedProfileEnv } from './vite.config.ts';

const inherited = { LLM_PROVIDER: 'openai' };
applyAuthoritativeLocalProvider(
  inherited,
  'export LLM_PROVIDER = "deepseek" # checkout selection wins\n',
);
assert.equal(
  inherited.LLM_PROVIDER,
  'deepseek',
  '.env.local uses dotenv quoting/export/comment syntax and overrides inherited process env',
);

const singleQuoted = { LLM_PROVIDER: 'openai' };
applyAuthoritativeLocalProvider(singleQuoted, "LLM_PROVIDER='anthropic' # quoted provider\n");
assert.equal(singleQuoted.LLM_PROVIDER, 'anthropic');

const absent = { LLM_PROVIDER: 'gemini' };
applyAuthoritativeLocalProvider(absent, 'OTHER_SETTING=value\n');
const explicitlyEmpty = { LLM_PROVIDER: 'openai' };
applyAuthoritativeLocalProvider(explicitlyEmpty, 'LLM_PROVIDER= # use repository default\n');
assert.equal(
  explicitlyEmpty.LLM_PROVIDER,
  '',
  'an explicit local provider setting still shadows inherited process env when empty',
);

assert.equal(absent.LLM_PROVIDER, 'gemini', 'an absent local provider preserves inherited selection');

// The launcher's environment is a snapshot; settings saved since then must survive a config reload.
assert.deepEqual(
  isolatedProfileEnv(
    { PATH: '/bin', UNSET: undefined, ACESTEP_BASE_URL: 'http://127.0.0.1:1', LLM_API_KEY: 'cleared-later' },
    'ACESTEP_BASE_URL=http://127.0.0.1:2\r\nAGENT_IMPORT_ROOTS=C:\\a b,D:\\c\r\nLLM_API_KEY=\r\n',
  ),
  { PATH: '/bin', ACESTEP_BASE_URL: 'http://127.0.0.1:2', AGENT_IMPORT_ROOTS: 'C:\\a b,D:\\c', LLM_API_KEY: '' },
  'saved settings win over the snapshot, and a cleared setting stays cleared',
);

console.log('Vite dotenv provider precedence verification passed');
