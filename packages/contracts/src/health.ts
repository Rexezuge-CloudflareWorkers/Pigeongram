import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';

/**
Public liveness: no Access gate, no account data, nothing about the engine.
*/
const healthContract = defineContract({
  getHealth: defineEndpoint({
    method: 'GET',
    path: '/api/health',
    summary: 'Liveness',
    tags: ['health'],
    auth: 'public',
    response: z.object({ status: z.literal('ok'), service: z.string() }),
  }),
});

export { healthContract };
