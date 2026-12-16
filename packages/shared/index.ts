import { z } from 'zod';

export const healthResponse = z.object({
  status: z.literal('ok'),
  dbTime: z.iso.datetime(),
});
export type HealthResponse = z.infer<typeof healthResponse>;

export const errorResponse = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponse>;
