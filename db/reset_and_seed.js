/**
 * @file db/reset_and_seed.js
 * @description [TV4 - Dữ liệu dùng chung]
 * Script tiện ích 1 lệnh (`npm run db:reset`) giúp làm sạch toàn bộ schema `public`
 * và nạp lại tuần tự 4 tệp SQL chuẩn:
 *   1. db/01_init_schema.sql
 *   2. db/02_seed_data.sql
 *   3. db/kaggle_dataset/kaggle_seed.sql
 *   4. db/04_extended_seed_data.sql
 *
 * Dùng khi cần làm mới ngày khởi hành chuyến xe theo ngày hiện tại (`CURRENT_DATE`)
 * hoặc dọn sạch dữ liệu trùng lặp trên PostgreSQL cục bộ.
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const db = require('../src/config/db');

const SQL_FILES = [
  path.join(__dirname, '01_init_schema.sql'),
  path.join(__dirname, '02_seed_data.sql'),
  path.join(__dirname, 'kaggle_dataset', 'kaggle_seed.sql'),
  path.join(__dirname, '04_extended_seed_data.sql'),
];

const TABLES = [
  'users',
  'stations',
  'routes',
  'seat_layouts',
  'buses',
  'articles',
  'trips',
  'trip_stops',
  'bookings',
  'tickets',
];

async function run() {
  const client = await db.getClient();
  try {
    console.log('[DB-RESET] Đang làm sạch schema public...');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    await client.query("SET TIME ZONE 'Asia/Ho_Chi_Minh';");

    for (const filePath of SQL_FILES) {
      const label = path.relative(path.join(__dirname, '..'), filePath);
      console.log(`[DB-RESET] Đang thực thi ${label}...`);
      const sql = fs.readFileSync(filePath, 'utf8');
      await client.query(sql);
    }

    console.log('\n[DB-RESET] Hoàn tất nạp dữ liệu! Thống kê 10 bảng:');
    for (const t of TABLES) {
      const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${t}`);
      console.log(`  - ${t.padEnd(14)}: ${rows[0].n} bản ghi`);
    }
  } finally {
    client.release();
    if (db.pool && typeof db.pool.end === 'function') {
      await db.pool.end();
    }
  }
}

run().catch((err) => {
  console.error('[DB-RESET] Lỗi khi khởi tạo CSDL:', err);
  process.exit(1);
});
