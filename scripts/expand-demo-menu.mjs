import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const sql = await readFile('backend/seed-demo.sql', 'utf8');
const marker = '-- Additional dishes inspired by the Bhopal dining references.';
const start = sql.indexOf(marker);
if (start < 0) throw new Error('Menu expansion SQL missing');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  await pool.query(sql.slice(start + marker.length));
  console.log('Demo menu expansion applied');
} finally { await pool.end(); }
