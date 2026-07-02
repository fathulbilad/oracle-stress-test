"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.env = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
const zod_1 = require("zod");
dotenv_1.default.config();
const envSchema = zod_1.z.object({
    PORT: zod_1.z.coerce.number().int().positive().default(3000),
    ORACLE_USER: zod_1.z.string().min(1),
    ORACLE_PASSWORD: zod_1.z.string().min(1),
    ORACLE_CONNECT_STRING: zod_1.z.string().min(1),
    OTP_EXPIRE_SECONDS: zod_1.z.coerce.number().int().positive().default(300),
    OTP_MAX_ATTEMPT: zod_1.z.coerce.number().int().positive().default(5),
    OTP_SECRET: zod_1.z.string().min(16, 'OTP_SECRET must be at least 16 characters long')
});
const parsedEnv = envSchema.safeParse(process.env);
if (!parsedEnv.success) {
    console.error('Invalid environment configuration', parsedEnv.error.flatten().fieldErrors);
    process.exit(1);
}
exports.env = parsedEnv.data;
