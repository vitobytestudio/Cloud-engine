import { readFile } from 'node:fs/promises';
import { convertQatraState } from './prepare-qatra-tenant-import.mjs';
const path = process.env.QATRA_STATE_FILE;
if (!path) throw new Error('Protected QATRA_STATE_FILE is required.');
const state = JSON.parse(await readFile(path, 'utf8'));
const { manifest } = convertQatraState(state, '00000000-0000-4000-8000-000000000001');
console.log(`Qatra snapshot is compatible with the standard Sayyer tenant template: ${manifest.counts.products} products, ${manifest.counts.sales} sales, ${manifest.counts.purchases} purchases. Unsupported fields/assets or lossy prices are rejected.`);
