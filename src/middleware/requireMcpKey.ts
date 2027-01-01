/**
 * The gate in front of `/mcp`: one fixed key, held by the owner's Claude connector.
 *
 * The server only knows the key's SHA-256. A fast hash is enough because the key is 256
 * random bits, not a password somebody could guess.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { errorBody } from './errors.js';
import { mcpRejectedLimiter } from './rateLimit.js';

/** Reads the configured hash. Anything but 64 hexadecimal characters counts as none. */
function configuredHash(): Buffer | null {
  const raw = process.env['MCP_API_KEY_SHA256']?.trim() ?? '';
  return /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : null;
}

export async function requireMcpKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const expected = configuredHash();
  const key = req.header('x-api-key') ?? '';

  // Both sides are always 32 bytes, which `timingSafeEqual` requires.
  if (
    expected !== null &&
    key !== '' &&
    timingSafeEqual(createHash('sha256').update(key).digest(), expected)
  ) {
    next();
    return;
  }

  // Answers 429 by itself, without calling back, once the address has used up its attempts.
  await mcpRejectedLimiter(req, res, (error?: unknown) => {
    if (error !== undefined) {
      next(error);
    } else if (expected === null) {
      res.status(503).json(errorBody('mcp_not_configured', 'This server has no MCP key.'));
    } else {
      res.status(401).json(errorBody('unauthorized', 'A valid x-api-key header is required.'));
    }
  });
}
