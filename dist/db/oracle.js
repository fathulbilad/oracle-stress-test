"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.oracledb = void 0;
exports.getOraclePool = getOraclePool;
exports.getOracleConnection = getOracleConnection;
exports.withOracleConnection = withOracleConnection;
exports.closeOraclePool = closeOraclePool;
const env_js_1 = require("../config/env.js");
exports.oracledb = require('oracledb');
let pool;
async function getOraclePool() {
    if (!pool) {
        pool = await exports.oracledb.createPool({
            user: env_js_1.env.ORACLE_USER,
            password: env_js_1.env.ORACLE_PASSWORD,
            connectString: env_js_1.env.ORACLE_CONNECT_STRING,
            poolMin: 1,
            poolMax: 10,
            poolIncrement: 1
        });
    }
    return pool;
}
async function getOracleConnection() {
    const oraclePool = await getOraclePool();
    return oraclePool.getConnection();
}
async function withOracleConnection(callback) {
    const connection = await getOracleConnection();
    try {
        return await callback(connection);
    }
    finally {
        await connection.close();
    }
}
async function closeOraclePool() {
    if (!pool) {
        return;
    }
    const currentPool = pool;
    pool = undefined;
    await currentPool.close(10);
}
