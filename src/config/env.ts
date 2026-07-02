import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  ORACLE_USER: z.string().min(1),
  ORACLE_PASSWORD: z.string().min(1),
  ORACLE_CONNECT_STRING: z.string().min(1),
  OTP_EXPIRE_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPT: z.coerce.number().int().positive().default(5),
  OTP_SECRET: z.string().min(16, 'OTP_SECRET must be at least 16 characters long')
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('Invalid environment configuration', parsedEnv.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsedEnv.data;
