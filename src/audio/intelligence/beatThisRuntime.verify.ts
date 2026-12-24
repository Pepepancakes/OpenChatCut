// beatThis.worker.ts imports onnxruntime-web's WebGPU entry, whose JS loader is compiled
// against one specific .wasm flavour, and separately hands it the URL of a .wasm file. If the
// two differ, both the webgpu and wasm backends die at startup with "no available backend
// found ... Cannot convert undefined to a BigInt". An onnxruntime-web upgrade can switch the
// flavour (1.29 pairs this entry with asyncify, not jsep) and nothing but a real run notices.
// npx tsx src/audio/intelligence/beatThisRuntime.verify.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const packageRoot = new URL('../../../node_modules/onnxruntime-web/', import.meta.url);
const read = (url: URL): string => readFileSync(fileURLToPath(url), 'utf8');

const manifest = JSON.parse(read(new URL('package.json', packageRoot))) as {
  exports: Record<string, { import: { default: string } }>;
};
const entry = manifest.exports['./webgpu']!.import.default;
const expected = new Set(read(new URL(entry, packageRoot)).match(/ort-wasm[\w.-]*\.wasm\b/g) ?? []);
assert.equal(expected.size, 1, `expected ${entry} to name exactly one wasm file, found: ${[...expected].join(', ')}`);

const worker = read(new URL('./beatThis.worker.ts', import.meta.url));
assert.match(worker, /from 'onnxruntime-web\/webgpu'/, 'the Beat This worker no longer uses the WebGPU entry; update this check');
const supplied = worker.match(/onnxruntime-web\/dist\/([\w.-]+\.wasm)\?url/)?.[1];
assert.equal(
  supplied,
  [...expected][0],
  `beatThis.worker.ts supplies ${supplied}, but onnxruntime-web/webgpu (${entry}) needs ${[...expected][0]}. `
  + 'Music analysis will fail to start on every backend.',
);

console.log(`Beat This runtime pairing check passed (${supplied})`);
