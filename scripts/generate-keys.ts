#!/usr/bin/env ts-node
// Génère une paire de clés RSA 2048 bits pour JWT RS256
// Usage : npx ts-node scripts/generate-keys.ts >> .env

import { generateKeyPairSync } from 'crypto';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const privateBase64 = Buffer.from(privateKey).toString('base64');
const publicBase64 = Buffer.from(publicKey).toString('base64');

console.log('# ── JWT RS256 Keys ── ajoutez dans .env ──────────────────');
console.log(`JWT_PRIVATE_KEY_BASE64=${privateBase64}`);
console.log(`JWT_PUBLIC_KEY_BASE64=${publicBase64}`);
console.log('# ────────────────────────────────────────────────────────');
