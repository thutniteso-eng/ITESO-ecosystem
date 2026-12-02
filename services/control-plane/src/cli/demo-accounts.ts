import { Pool } from 'pg';

async function main() {
  const pool = new Pool({
    host: process.env.POSTGRES_HOST ?? 'postgres',
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    user: process.env.POSTGRES_CONTROL_PLANE_USER ?? 'iteso_control_plane',
    password: process.env.POSTGRES_CONTROL_PLANE_PASSWORD ?? '',
    database: process.env.PLATFORM_DB ?? 'platform',
  });

  try {
    const res = await pool.query(`
      SELECT
        t.code AS tenant_code,
        t.display_name AS tenant_name,
        a.email AS email,
        COALESCE(NULLIF(m.display_name, ''), a.email, a.phone, '') AS display_name,
        COALESCE(string_agg(DISTINCT r.name, ', ' ORDER BY r.name), '') AS roles,
        CASE
          WHEN cardinality(m.branch_scope) = 0 THEN 'tất cả'
          ELSE array_to_string(m.branch_scope, ', ')
        END AS branches,
        (mp.membership_id IS NOT NULL) AS has_pin
      FROM memberships m
      INNER JOIN accounts a ON a.id = m.account_id
      INNER JOIN tenants t ON t.id = m.tenant_id
      LEFT JOIN membership_roles mr ON mr.membership_id = m.id
      LEFT JOIN roles r ON r.id = mr.role_id
      LEFT JOIN membership_pins mp ON mp.membership_id = m.id
      WHERE a.email LIKE '%@demo.local'
      GROUP BY t.code, t.display_name, a.email, a.phone, m.display_name, m.branch_scope, mp.membership_id
      ORDER BY t.code ASC, a.email ASC
    `);

    const rows = res.rows.map((r) => ({
      'Doanh nghiệp': `${r.tenant_code} (${r.tenant_name})`,
      Email: r.email,
      'Tên hiển thị': r.display_name,
      'Vai trò': r.roles,
      'Chi nhánh': r.branches,
      'Đã có PIN': r.has_pin ? 'Có' : 'Chưa',
    }));

    if (rows.length === 0) {
      console.log('Chưa có tài khoản demo nào.');
    } else {
      const headers = ['Doanh nghiệp', 'Email', 'Tên hiển thị', 'Vai trò', 'Chi nhánh', 'Đã có PIN'] as const;
      const widths = headers.map((h) =>
        Math.max(h.length, ...rows.map((row) => String(row[h]).length)),
      );
      const sep = widths.map((w) => '-'.repeat(w)).join('-+-');
      const fmt = (vals: string[]) => vals.map((v, i) => v.padEnd(widths[i])).join(' | ');

      console.log(fmt([...headers]));
      console.log(sep);
      for (const row of rows) {
        console.log(fmt(headers.map((h) => String(row[h]))));
      }
    }

    console.log('\nMật khẩu: giá trị DEMO_ACCOUNTS_PASSWORD trong .env');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Failed to list demo accounts:', err);
  process.exit(1);
});
