# Báo cáo hoàn thành TASK-008: Quản trị doanh nghiệp — nhân viên, vai trò, chi nhánh, máy POS

- **Nhánh:** `task/TASK-008-tenant-admin`
- **Ngày hoàn thành:** 2026-12-02
- **Căn cứ:** `docs/tasks/TASK-008-quan-tri-doanh-nghiep.md`, `ADR-005`, `ADR-008`

---

## 1. Tóm tắt triển khai

1. **Database & Migration (`0006_add_tenant_admin.sql` — không sửa migration cũ):**
   - Bổ sung `accounts.must_change_password` (boolean, mặc định `false`).
   - Bổ sung `roles.is_template` (boolean, mặc định `false`).
   - Bổ sung `memberships.display_name` (text, theo từng doanh nghiệp).
   - Bổ sung `admin_audit_log.tenant_id` (uuid FK tới `tenants.id`).
   - Cấp quyền least-privilege `SELECT (id, tenant_id, status)` trên bảng `memberships` cho role `iteso_gateway`.
   - Bổ sung 3 quyền mới (`staff.view`, `staff.manage`, `branch.manage`) và gán cho `Chủ` (toàn quyền) và `Quản lý` (gồm `staff.view`, `staff.manage`, `branch.manage`, `pos.device.manage`, `staff.pin.reset`, không có `settings.roles.manage`).

2. **Dữ liệu demo đầy đủ & `make demo-accounts`:**
   - Seed 2 chi nhánh cho `demo_fnb`: `main` ("Chi nhánh chính") và `cn2` ("Chi nhánh 2").
   - Seed đủ 7 tài khoản demo (`owner@demo.local`, `quanly@demo.local`, `cashier@demo.local`, `phucvu@demo.local`, `bep@demo.local`, `ketoan@demo.local`, `multi@demo.local`) đọc mật khẩu từ `DEMO_ACCOUNTS_PASSWORD` trong `.env` (không ghi mật khẩu cố định vào repo, chạy lại seed không ghi đè mật khẩu đã đổi).
   - Hỗ trợ `DEMO_STAFF_PIN` (tùy chọn trong `.env.example`) cho các tài khoản có quyền `pos.session.open`.
   - Bổ sung lệnh `make demo-accounts` in bảng tài khoản demo (không in mật khẩu).
   - Sửa lỗi treo `docker compose run/exec` trong môi trường không có TTY ở `Makefile` và `scripts/init-demo-tenant.sh` bằng cờ `-T` và `< /dev/null`.

3. **Backend API & 7 Quy tắc an toàn (`control-plane` + `gateway`):**
   - `TenantAdminController` / `TenantAdminService` cho `/v1/tenant/staff`, `/v1/tenant/roles`, `/v1/tenant/permissions`, `/v1/tenant/branches`, `DELETE /v1/tenant/staff/:id/pin`.
   - `PUT /v1/me/password` (đổi mật khẩu, tắt `must_change_password`, thu hồi các phiên khác và cấp cặp token mới).
   - `MembershipVerificationService` trên Gateway kiểm tra `memberships.status` (cache 30s, xóa cache tức thì qua NATS `platform.memberships.changed`) để vô hiệu hóa phiên web ngay lập tức khi tắt nhân viên.
   - Gateway chặn mọi route `/v1` ngoài `GET /v1/me`, `PUT /v1/me/password`, `POST /v1/auth/logout` với mã `403 PASSWORD_CHANGE_REQUIRED` khi `must_change_password = true`.
   - Roster POS (`GET /v1/pos/roster`) và Odoo provisioning dùng `memberships.display_name`, không lộ email/số điện thoại ra roster.
   - Bổ sung OpenAPI decorators và sinh lại `packages/api-client`.

4. **Giao diện Web (`apps/admin-web`, hỗ trợ Mobile 390px & Desktop 1280px):**
   - `/t/[tenantCode]/staff` & `/t/[tenantCode]/staff/[id]`: tìm kiếm, lọc theo vai trò/chi nhánh/trạng thái, thêm nhân viên, hộp mật khẩu tạm chỉ hiện 1 lần kèm nút Sao chép, sửa vai trò/chi nhánh, tắt/bật, đặt lại mật khẩu tạm, xóa PIN (có hộp xác nhận).
   - `/t/[tenantCode]/roles`: danh sách vai trò, nhân bản vai trò mẫu, tạo/sửa/xóa vai trò riêng, làm mờ và vô hiệu hóa quyền người thao tác không có.
   - `/t/[tenantCode]/branches`: danh sách, thêm, đổi tên, tắt/bật chi nhánh.
   - `/t/[tenantCode]/pos`: danh sách máy POS, ghép máy mới (hiển thị mã 8 ký tự cỡ lớn + đếm ngược 10 phút), thu hồi máy có hộp xác nhận.
   - `/t/[tenantCode]/profile` & `/t/[tenantCode]/change-password`: đổi mật khẩu bắt buộc, tự đổi mật khẩu và đặt/đổi PIN 6 số.
   - Menu bên trái chỉ hiển thị mục người dùng có quyền và tính năng đang bật.

---

## 2. Output kiểm thử thực tế

### 2.1. Output `make demo-accounts` (sau `make reset` + `init-demo-tenant.sh` + `provision-odoo-users`)

```text
Doanh nghiệp                    | Email              | Tên hiển thị    | Vai trò  | Chi nhánh | Đã có PIN
--------------------------------+--------------------+-----------------+----------+-----------+----------
demo_fnb (Nhà hàng Demo F&B)    | bep@demo.local     | Bếp Demo        | Bếp      | main      | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | cashier@demo.local | Thu ngân Demo   | Thu ngân | main      | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | ketoan@demo.local  | Kế toán Demo    | Kế toán  | tất cả    | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | multi@demo.local   | Nhân viên 2 nơi | Thu ngân | main      | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | owner@demo.local   | Chủ Demo        | Chủ      | tất cả    | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | phucvu@demo.local  | Phục vụ Demo    | Phục vụ  | main      | Chưa     
demo_fnb (Nhà hàng Demo F&B)    | quanly@demo.local  | Quản lý Demo    | Quản lý  | tất cả    | Chưa     
demo_fnb2 (Nhà hàng Demo F&B 2) | multi@demo.local   | Nhân viên 2 nơi | Phục vụ  | main      | Chưa     

Mật khẩu: giá trị DEMO_ACCOUNTS_PASSWORD trong .env
```

### 2.2. Kiểm thử cô lập DB (`scripts/test-db-isolation.sh`)

```text
[test-db-isolation] Verifying 'iteso_gateway' can SELECT permitted 3 columns from 'memberships' in 'platform'...
[test-db-isolation] Verifying 'iteso_gateway' CANNOT SELECT unpermitted column 'account_id' or 'display_name' on 'memberships'...
[test-db-isolation] PASS: All database isolation checks passed cleanly.
```

### 2.3. Kiểm thử tích hợp 7 quy tắc an toàn & 7 tài khoản demo (`scripts/test-acceptance-criteria-task008.js`)

```text
=================================================================
STARTING TASK-008 ACCEPTANCE CRITERIA VERIFICATION
=================================================================
--- 1. Verifying all 7 demo accounts login ---
✓ All 7 demo accounts logged in successfully.
--- 2. Verifying Rule 1 (Cross-tenant ID -> 404) ---
✓ Rule 1 PASS: Cross-tenant ID returned 404.
--- 3. Verifying Rule 2 (No privilege escalation -> 403) ---
✓ Rule 2 & Rule 5 PASS: Privilege escalation and two-layer checks enforced (403).
--- 4. Verifying Rule 3 (Last Owner -> 409) & Rule 4 (Self disable -> 409) ---
✓ Rule 3 & Rule 4 PASS.
--- 5. Verifying Rule 6, Rule 7, and PASSWORD_CHANGE_REQUIRED ---
✓ Rule 6, Rule 7, and PASSWORD_CHANGE_REQUIRED PASS.

=================================================================
ALL TASK-008 ACCEPTANCE CRITERIA PASSED SUCCESSFULLY!
=================================================================
```

### 2.4. Kiểm thử Playwright E2E (`tests/e2e/tenant-admin.spec.ts`)

```text
Running 6 tests using 1 worker

  ✓  1 … nhân viên "Thu ngân A" ở chi nhánh main và sao chép mật khẩu tạm (2.5s)
  ✓  2 …ăng nhập bằng mật khẩu tạm, bị buộc đổi mật khẩu rồi đặt PIN 6 số (2.0s)
  ✓  3 … mã ghép máy, máy ghép thành công, kiểm tra roster và thu hồi máy (2.8s)
  ✓  4 … bản vai trò "Phục vụ" thành "Phục vụ ca tối" và bỏ bớt một quyền (1.9s)
  ✓  5 …uản lý thấy nhân viên và máy POS nhưng không gán được vai trò Chủ (1.9s)
  ✓  6 …n A -> phiên web hết hiệu lực và PIN không còn dùng được trên POS (2.8s)
  6 passed (15.0s)
```

Artifact ảnh chụp (1280px & 390px):
- `task008-scenario-1-staff-create-desktop.png` / `-mobile.png`
- `task008-scenario-2-profile-pin-desktop.png` / `-mobile.png`
- `task008-scenario-3-pos-devices-desktop.png` / `-mobile.png`
- `task008-scenario-4-roles-desktop.png` / `-mobile.png`
- `task008-scenario-5-manager-restriction-desktop.png` / `-mobile.png`
- `task008-scenario-6-staff-disabled-desktop.png` / `-mobile.png`

### 2.5. Nghiệm thu các task trước (TASK-005, TASK-006)

- `node scripts/test-acceptance-criteria.js`: PASS
- `node scripts/test-acceptance-criteria-task006.js`: PASS (12/12)
