import type { IncomingMessage, ServerResponse } from 'node:http';
import { runExpressHandler } from '../../_vercelExpress.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await runExpressHandler(req, res, '/api/auth/otp/verify');
}
