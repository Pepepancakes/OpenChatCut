import assert from 'node:assert/strict';
import { createRejectionGuard, isNetworkRejection } from './network-rejection-guard.ts';

const dnsFailure = Object.assign(new Error('getaddrinfo ENOTFOUND remotion.media'), { code: 'ENOTFOUND' });
assert.equal(isNetworkRejection(dnsFailure), true);
assert.equal(isNetworkRejection(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) })), true,
  'undici wraps the socket error in cause');
assert.equal(isNetworkRejection(new Error('boom')), false);
assert.equal(isNetworkRejection(Object.assign(new Error('nope'), { code: 'ENOENT' })), false);
assert.equal(isNetworkRejection(undefined), false);
assert.equal(isNetworkRejection('ENOTFOUND'), false, 'only structured error codes count');

const logged: string[] = [];
const guard = createRejectionGuard((message) => logged.push(message));
guard(dnsFailure);
assert.equal(logged.length, 1);
assert.match(logged[0]!, /server kept running: getaddrinfo ENOTFOUND remotion\.media/);

const bug = new Error('real bug');
assert.throws(() => guard(bug), (error) => error === bug, 'non-network rejections still stop the process');
assert.equal(logged.length, 1);

console.log('network-rejection-guard.verify: ok');
