const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const SCREEPS_TOKEN = process.env.SCREEPS_TOKEN || 'PASTE_YOUR_AUTH_TOKEN_HERE';
const SCREEPS_SHARD = process.env.SCREEPS_SHARD || 'shard3';
const SCREEPS_HOST = process.env.SCREEPS_HOST || 'screeps.com';
const SCREEPS_USE_HTTP = process.env.SCREEPS_USE_HTTP === 'true';
const SCREEPS_PORT = Number(process.env.SCREEPS_PORT || (SCREEPS_USE_HTTP ? 21025 : 443));
const UID_CACHE_FILE = path.join(__dirname, '.screeps_uid');

let cachedUserId = null;
let hardRateLimitUntil = 0;

function loadCachedUid() {
    if (cachedUserId) return cachedUserId;
    try {
        if (fs.existsSync(UID_CACHE_FILE)) {
            const saved = fs.readFileSync(UID_CACHE_FILE, 'utf8').trim();
            if (saved) {
                cachedUserId = saved;
                return cachedUserId;
            }
        }
    } catch (_) {}
    return null;
}

function saveCachedUid(uid) {
    cachedUserId = uid;
    try {
        fs.writeFileSync(UID_CACHE_FILE, uid, 'utf8');
    } catch (_) {}
}

function makeRequest(apiPath, method = 'GET', bodyObj = null) {
    return new Promise((resolve, reject) => {
        if (!SCREEPS_TOKEN || SCREEPS_TOKEN === 'PASTE_YOUR_AUTH_TOKEN_HERE') {
            return reject(new Error('Set SCREEPS_TOKEN environment variable before starting server.js'));
        }

        const now = Date.now();
        if (now < hardRateLimitUntil) {
            const waitSec = Math.ceil((hardRateLimitUntil - now) / 1000);
            return reject(new Error(`Rate limit cooldown (${waitSec}s remaining)`));
        }

        const client = SCREEPS_USE_HTTP ? http : https;
        const payload = bodyObj ? JSON.stringify(bodyObj) : null;

        const headers = {
            'X-Token': SCREEPS_TOKEN,
            'Content-Type': 'application/json'
        };
        if (payload) {
            headers['Content-Length'] = Buffer.byteLength(payload);
        }

        const req = client.request({
            hostname: SCREEPS_HOST,
            port: SCREEPS_PORT,
            path: apiPath,
            method,
            headers
        }, (res) => {
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => {
                if (res.statusCode === 429 || raw.trim().startsWith('Rate limit')) {
                    hardRateLimitUntil = Date.now() + 20000;
                    return reject(new Error('Screeps API Rate Limit — resuming in 20s'));
                }

                try {
                    resolve(JSON.parse(raw));
                } catch (err) {
                    const preview = raw.trim().slice(0, 60);
                    reject(new Error(`Non-JSON response (HTTP ${res.statusCode}): ${preview}`));
                }
            });
        });

        req.on('error', (err) => reject(err));
        if (payload) req.write(payload);
        req.end();
    });
}

async function fetchUserId() {
    const existing = loadCachedUid();
    if (existing) return existing;

    const me = await makeRequest('/api/auth/me', 'GET');
    if (me && me.ok && me._id) {
        saveCachedUid(me._id);
        return me._id;
    }
    throw new Error('Failed to resolve Screeps user ID from /api/auth/me');
}

module.exports = {
    config: {
        token: SCREEPS_TOKEN,
        shard: SCREEPS_SHARD,
        host: SCREEPS_HOST,
        useHttp: SCREEPS_USE_HTTP,
        port: SCREEPS_PORT
    },
    makeRequest,
    fetchUserId
};
