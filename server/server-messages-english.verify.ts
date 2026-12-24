// With the interface in English, text the server writes for the user must contain no Chinese.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The keystore resolves its profile at import time; a throwaway one keeps UI_LOCALE and
// any real keys on this machine out of the check.
const dataDir = mkdtempSync(join(tmpdir(), 'server-messages-english-'));
process.env.OPENCHATCUT_DATA_DIR = dataDir;
for (const name of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'PROXY_URL']) {
  delete process.env[name];
}
process.on('exit', () => rmSync(dataDir, { recursive: true, force: true }));

const { setKeys } = await import('./keystore.ts');
const { PROBES, classifyStatus, doubaoPostCheck, minimaxPostCheck, networkMessage, probeUrlError, runProbe } = await import('./key-probes.ts');
const { DIR_PROBE_TEXT } = await import('./dir-probe-text.ts');
const { checkDataDir } = await import('./data-dir.ts');
const { llmErrorMessage } = await import('./plugins/llm-proxy.ts');
const { searchStockMedia } = await import('./plugins/stock.ts');
const { LLM_PROVIDER_PRESETS } = await import('../shared/llm-providers.ts');
const { EN } = await import('../src/i18n/dict/en/index.ts');

await setKeys({ UI_LOCALE: 'en' });

// The settings panel passes the message through the dictionary, so a message kept there counts as translated.
const shown = (message: string): string => EN[message] ?? message;
const english = (message: string | null | undefined, label: string): void => {
  assert.ok(message, `${label}: a message is expected`);
  assert.doesNotMatch(shown(message), /[\u3400-\u9fff\uff00-\uffef]/, label);
};

const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
for (const status of [401, 403, 404, 429, 500]) english(classifyStatus(status, '').message, `status ${status}`);
english(networkMessage(new TypeError('fetch failed', { cause: new Error('ENOTFOUND') })), 'network');
english(networkMessage(timeout), 'timeout');
assert.match(networkMessage(timeout), /does not mean the key is wrong/);
assert.doesNotMatch(networkMessage(timeout, { keyHint: false }), /key/, 'the proxy test has no key to talk about');
english(minimaxPostCheck('{"base_resp":{"status_code":1004}}'), 'MiniMax');
english(doubaoPostCheck('{"code":401}'), 'Doubao');
for (const url of ['nope', 'ftp://example.com', 'https://a:b@example.com', 'http://169.254.169.254']) {
  english(probeUrlError(url), url);
}
for (const [page, probe] of Object.entries(PROBES)) {
  const note = probe.okText?.('{"ok":true,"note":"ready"}');
  if (note) english(note, `${page} success`);
  const failure = probe.postCheck?.('{"ok":false}');
  if (failure) english(failure, `${page} failure`);
}
for (const [page, overrides] of [
  ['nope/vendor', {}],
  ['voice/elevenlabs', {}],
  ['agent/proxy', { PROXY_URL: '' }],
  ['agent/proxy', { PROXY_URL: 'not a proxy url' }],
  ['storage/projects', {}],
  ['storage/local', {}],
  ['transcription/local', {}],
] as const) {
  english((await runProbe(page, overrides)).message, page);
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async () => Response.json({ data: [{ id: 'chat-model' }] });
try {
  const connected = await runProbe('llm/openai', { LLM_OPENAI_API_KEY: 'fixture' });
  assert.equal(connected.ok, true);
  english(connected.message, 'connected');
  assert.match(connected.message, /^Connected · Key accepted · 1 model found · \d+ms$/);
} finally {
  globalThis.fetch = originalFetch;
}

english((await checkDataDir('', '/default/root', DIR_PROBE_TEXT.en)).note, 'default folder');
english((await checkDataDir('relative', '/default/root', DIR_PROBE_TEXT.en)).error, 'relative folder');
english((await checkDataDir(join(dataDir, 'saves'), '/default/root', DIR_PROBE_TEXT.en)).note, 'writable folder');

for (const { id } of LLM_PROVIDER_PRESETS) {
  const request = { headers: { 'x-openchatcut-provider': id } } as unknown as Parameters<typeof llmErrorMessage>[1];
  for (const status of [401, 402, 403, 404, 418, 500]) english(llmErrorMessage(status, request), `${id} ${status}`);
}

const stock = await searchStockMedia({ pexelsApiKey: '', pixabayApiKey: '' } as Parameters<typeof searchStockMedia>[0], {
  query: 'sky', platforms: 'pexels,freesound,nowhere', orientation: 'diagonal',
});
assert.ok(stock.warnings.length >= 3);
for (const warning of stock.warnings) english(warning, 'stock warning');

console.log('server-messages-english.verify OK');
