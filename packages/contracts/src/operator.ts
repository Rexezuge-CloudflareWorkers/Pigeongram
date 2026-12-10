import { defineContract, defineEndpoint } from '@rexezuge/contracts';
import { z } from 'zod';

/**
The wake log's counters: what `POST /user/wake` answers once the cycle it
ran has been recorded, and the head of every `GET /user/stats` payload.
*/
const wakeCountersSchema = z.object({
  totalWakes: z.number(),
  failedWakes: z.number(),
  avgWakeMs: z.number(),
  updatesSeen: z.number(),
  lastWakeAt: z.number().nullable(),
});

/**
One day bucket of the wake log, as `GET /user/stats` reports it. `day` is
the UTC date the wakes were recorded on (`YYYY-MM-DD`).
*/
const dayBucketSchema = z.object({
  day: z.string(),
  wakes: z.number(),
  failures: z.number(),
  avgMs: z.number(),
  updates: z.number(),
});

/**
The `GET /user/stats` payload: the counters, one bucket per day in the
requested window, and the Durable Object's database size in bytes (null
when the storage cannot report it).
*/
const statsSchema = z.object({
  counters: wakeCountersSchema,
  days: z.array(dayBucketSchema),
  databaseBytes: z.number().nullable(),
});

/**
The operator plane of the bridge: run one wake cycle now, and read the
wake log it feeds. The SPA never calls either — the owner (or an Access
service token) runs them from a terminal during deployment checks and
the soak. The bounds here are the documented `?days=1..30` window; the
engine still clamps what it is asked for, so a direct Durable Object
call keeps its old behaviour.
*/
const operatorContract = defineContract({
  wakeEngine: defineEndpoint({
    method: 'POST',
    path: '/user/wake',
    summary: 'Run one wake cycle now',
    tags: ['operator'],
    auth: 'access',
    response: wakeCountersSchema,
  }),
  getStats: defineEndpoint({
    method: 'GET',
    path: '/user/stats',
    summary: 'Read the wake counters and per-day buckets',
    tags: ['operator'],
    auth: 'access',
    query: z.object({ days: z.coerce.number().int().min(1).max(30).optional() }),
    response: statsSchema,
  }),
});

type WakeCountersResponse = z.infer<typeof wakeCountersSchema>;
type StatsResponse = z.infer<typeof statsSchema>;

export { dayBucketSchema, operatorContract, statsSchema, wakeCountersSchema };
export type { StatsResponse, WakeCountersResponse };
