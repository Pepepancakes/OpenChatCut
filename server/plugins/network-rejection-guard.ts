import type { Plugin } from 'vite';

// Error codes for a failed outbound connection. A dependency that fires a
// download without awaiting it (Remotion fetching its headless browser is the
// known case) turns one of these into an unhandled rejection, which by default
// ends the whole editor server and every open project with it.
const NETWORK_ERROR_CODES = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
  'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET',
]);

function errorCodes(reason: unknown, depth = 0): string[] {
  if (!reason || typeof reason !== 'object' || depth > 3) return [];
  const record = reason as { code?: unknown; cause?: unknown };
  const own = typeof record.code === 'string' ? [record.code] : [];
  return [...own, ...errorCodes(record.cause, depth + 1)];
}

/** True when an unhandled rejection is only a failed outbound connection. */
export function isNetworkRejection(reason: unknown): boolean {
  return errorCodes(reason).some((code) => NETWORK_ERROR_CODES.has(code));
}

export type RejectionLog = (message: string) => void;

/**
 * Handler for `unhandledRejection`: network failures are logged and survived;
 * anything else is rethrown so real bugs still stop the process as before.
 */
export function createRejectionGuard(log: RejectionLog): (reason: unknown) => void {
  return (reason) => {
    if (!isNetworkRejection(reason)) throw reason;
    const message = reason instanceof Error ? reason.message : String(reason);
    log(`[network] background request failed, server kept running: ${message}`);
  };
}

let installed = false;

/** Keep the local editor server alive when a background download fails. */
export function networkRejectionGuardPlugin(): Plugin {
  return {
    name: 'openchatcut-network-rejection-guard',
    configureServer(server) {
      if (installed) return;
      installed = true;
      process.on('unhandledRejection', createRejectionGuard((message) => server.config.logger.warn(message)));
    },
  };
}
