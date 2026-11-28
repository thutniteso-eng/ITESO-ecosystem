# TASK-008: Quản trị doanh nghiệp — nhân viên, vai trò, chi nhánh, máy POS

- Người giao: Claude (kiến trúc)
- Người làm: Antigravity
- Người duyệt cuối: Product Owner
- Giai đoạn: GĐ 1 — Lõi F&B
- Căn cứ: ADR-005, ADR-008; TASK-003, TASK-005, TASK-007; Kế hoạch GĐ 1

## Mục tiêu

Chủ hoặc quản lý của một doanh nghiệp tự làm toàn bộ việc sau trên trang quản trị web, kể cả trên điện thoại, không cần Super Admin hay dòng lệnh:
- thêm nhân viên;
- gán vai trò và chi nhánh;
- tắt nhân viên;
- tạo vai trò riêng;
- quản lý chi nhánh;
- tạo mã ghép máy POS và thu hồi máy.

Nhân viên mới tự đổi mật khẩu tạm và tự đặt PIN cho POS.

## Vị trí làm việc

`~/projects/ITESO-ecosystem` (WSL), kéo `main` mới nhất, nhánh `task/TASK-008-tenant-admin`.

## Quy tắc an toàn (bắt buộc, có test cho từng quy tắc)

1. **Tenant luôn lấy từ token (`tid`).** Mọi `id` trong URL (membership, vai trò, chi nhánh, máy) phải thuộc tenant đó; không thuộc thì trả `404` (không phải `403`), để không lộ là bản ghi có tồn tại.
2. **Không leo thang quyền.** Người thao tác không được tạo, sửa hay gán vai trò có quyền mà chính mình không có. Chỉ người có vai trò Chủ (`is_owner`) mới gán hoặc bỏ được vai trò Chủ.
3. **Luôn còn ít nhất một Chủ đang hoạt động.** Không cho tắt, bỏ vai trò hay hạ quyền Chủ cuối cùng.
4. **Không tự tắt mình.**
5. **Kiểm tra hai lớp.** Gateway kiểm tra `@RequirePermission`; control-plane kiểm tra lại token và quyền.
6. **Ghi nhật ký.** Mọi thao tác thay đổi dữ liệu ghi vào `admin_audit_log` kèm `tenant_id`, người làm, trước và sau.
7. **Mật khẩu tạm chỉ hiện một lần.** Mật khẩu tạm hiện cho người tạo đúng một lần, không lưu dạng rõ, không ghi log.

## Việc cần làm

### 1. Dữ liệu và quyền (migration mới, không sửa migration cũ)

- `accounts.must_change_password` (boolean): bật khi tài khoản được tạo hoặc đặt lại bằng mật khẩu tạm.
- `roles.is_template` (boolean): vai trò mẫu thì không sửa và không xóa được, nhưng nhân bản được.
- Quyền mới:
  - `staff.view`: xem nhân viên;
  - `staff.manage`: thêm, sửa, tắt nhân viên, đặt lại mật khẩu;
  - `branch.manage`: quản lý chi nhánh.
- Seed:
  - Chủ: tất cả;
  - Quản lý: `staff.view`, `staff.manage`, `branch.manage`, `pos.device.manage`, `staff.pin.reset`;
  - các vai trò còn lại: không có quyền nào trong nhóm này.

### 2. API (control-plane, gateway chuyển tiếp qua `/v1/tenant/*`)

Mọi route khai báo `@RequireFeature('system.auth')`, riêng các route về máy dùng `pos.devices`.

| Endpoint | Quyền | Việc |
| --- | --- | --- |
| `GET /v1/tenant/staff` | `staff.view` | Danh sách: tên, email/điện thoại, vai trò, chi nhánh, trạng thái, đã đặt PIN chưa, trạng thái đồng bộ Odoo |
| `POST /v1/tenant/staff` `{display_name, email?, phone?, role_ids, branch_codes}` | `staff.manage` | Tài khoản đã tồn tại (cùng email/điện thoại) thì chỉ tạo membership. Chưa có thì tạo tài khoản với mật khẩu tạm 12 ký tự ngẫu nhiên và `must_change_password = true`, trả mật khẩu tạm **một lần** |
| `PATCH /v1/tenant/staff/:id` `{display_name?, role_ids?, branch_codes?, status?}` | `staff.manage` | Sửa; đồng bộ người dùng Odoo theo TASK-004 |
| `POST /v1/tenant/staff/:id/reset-password` | `staff.manage` | Sinh mật khẩu tạm mới, thu hồi mọi refresh token của tài khoản |
| `DELETE /v1/tenant/staff/:id/pin` | `staff.pin.reset` | Đã có ở TASK-005, chỉ chuyển sang dưới `/v1/tenant` |
| `GET /v1/tenant/roles` | `staff.view` | Danh sách vai trò kèm quyền, đánh dấu vai trò mẫu |
| `POST /v1/tenant/roles`, `PATCH /v1/tenant/roles/:id`, `DELETE /v1/tenant/roles/:id` | `settings.roles.manage` | Vai trò riêng; chọn quyền từ danh mục; chỉ xóa được vai trò không còn ai dùng |
| `GET /v1/tenant/permissions` | `settings.roles.manage` | Danh mục quyền kèm mô tả tiếng Việt, theo nhóm |
| `GET/POST/PATCH /v1/tenant/branches` | đọc: `staff.view`; ghi: `branch.manage` | Tạo, đổi tên, tắt chi nhánh (mã chi nhánh không đổi được sau khi tạo) |
| `GET /v1/pos/devices`, `POST /v1/pos/pairing-codes`, `DELETE /v1/pos/devices/:id` | `pos.device.manage` | Đã có; dùng lại |
| `PUT /v1/me/password` `{current_password, new_password}` | Đã đăng nhập | Đổi mật khẩu; tắt `must_change_password`; thu hồi các phiên khác |

- Đăng nhập khi `must_change_password = true` thì trả kèm cờ `password_change_required`. Gateway chặn mọi route `/v1` khác ngoài `PUT /v1/me/password`, `/v1/me` và logout bằng mã `403 PASSWORD_CHANGE_REQUIRED`.
- Tên hiển thị (`display_name`) thay cho email/điện thoại trong roster POS (tồn đọng của TASK-005).

### 3. Giao diện (`apps/admin-web`, khu vực `/t/<mã>`)

Mọi trang dùng tốt ở khổ 390 px (dạng thẻ trên điện thoại), chữ tiếng Việt nằm trong file dịch, icon dùng `lucide-react`.

- **Nhân viên:**
  - danh sách có tìm kiếm và lọc theo vai trò, chi nhánh, trạng thái;
  - form thêm nhân viên;
  - sau khi tạo, hiện mật khẩu tạm trong hộp có nút "Sao chép" kèm cảnh báo "chỉ hiện một lần";
  - trang chi tiết: sửa vai trò và chi nhánh, tắt/bật, đặt lại mật khẩu, xóa PIN. Hành động nguy hiểm có hộp xác nhận.
- **Vai trò:**
  - danh sách;
  - nhân bản vai trò mẫu;
  - tạo và sửa vai trò riêng bằng danh sách quyền có nhóm và mô tả;
  - quyền người dùng không có thì hiện mờ và không chọn được.
- **Chi nhánh:** danh sách, thêm, đổi tên, tắt.
- **Máy POS:**
  - danh sách gồm chi nhánh, tên máy, trạng thái, lần cuối hoạt động;
  - nút "Ghép máy mới": chọn chi nhánh và đặt tên, rồi hiện **mã ghép 8 ký tự cỡ lớn** cùng đồng hồ đếm ngược 10 phút;
  - thu hồi máy có hộp xác nhận.
- **Tài khoản của tôi:** đổi mật khẩu, đặt hoặc đổi PIN 6 số (theo TASK-005).
- **Bắt buộc đổi mật khẩu:** người có `password_change_required` bị đưa thẳng tới trang đổi mật khẩu và không đi được trang nào khác.
- **Menu:** chỉ hiện mục người dùng có quyền và có tính năng đang bật.

### 4. OpenAPI và api-client

Bổ sung decorator cho mọi endpoint mới, rồi sinh lại `packages/api-client` (CI kiểm tra khớp như TASK-007).

### 5. Dữ liệu demo đầy đủ (PO yêu cầu ngày 29/11/2026)

Mục đích: PO đăng nhập thử được mọi vai trò mà không phải tự tạo tài khoản.

- **Seed tenant `demo_fnb` ("Nhà hàng Demo F&B")**, có 2 chi nhánh: `main` ("Chi nhánh chính") và `cn2` ("Chi nhánh 2"). Mỗi vai trò mẫu có một tài khoản:

  | Email | Tên hiển thị | Vai trò | Chi nhánh |
  | --- | --- | --- | --- |
  | `owner@demo.local` (đã có) | Chủ Demo | Chủ | tất cả |
  | `quanly@demo.local` | Quản lý Demo | Quản lý | tất cả |
  | `cashier@demo.local` (đã có) | Thu ngân Demo | Thu ngân | `main` |
  | `phucvu@demo.local` | Phục vụ Demo | Phục vụ | `main` |
  | `bep@demo.local` | Bếp Demo | Bếp | `main` |
  | `ketoan@demo.local` | Kế toán Demo | Kế toán | tất cả |
  | `multi@demo.local` (đã có) | Nhân viên 2 nơi | Thu ngân (`demo_fnb`) và Phục vụ (`demo_fnb2`) | `main` |

- **Mật khẩu:** mọi tài khoản demo dùng mật khẩu trong `DEMO_ACCOUNTS_PASSWORD` của file `.env`, với `must_change_password = false`. **Không** ghi mật khẩu cố định vào repo, vì repo public.
- **PIN demo:** nếu `.env` có `DEMO_STAFF_PIN` (6 số, phải qua được quy tắc PIN dễ đoán) thì seed PIN đó cho mọi tài khoản demo có quyền `pos.session.open`. Thêm dòng `DEMO_STAFF_PIN=` vào `.env.example`, để trống.
- **Lệnh `make demo-accounts`** in bảng: doanh nghiệp, email, tên, vai trò, chi nhánh, đã có PIN chưa; dòng cuối nhắc "Mật khẩu: giá trị DEMO_ACCOUNTS_PASSWORD trong .env". Lệnh chỉ đọc, không in mật khẩu.
- **Chạy lại seed** không tạo trùng và không ghi đè mật khẩu đã đổi.
- Kịch bản Playwright 5 dùng `quanly@demo.local`.

## Test bắt buộc

- **Đơn vị và tích hợp (control-plane, gateway):** mỗi quy tắc an toàn từ 1 đến 7 có ít nhất một test, gồm:
  - quản lý gán vai trò Chủ thì bị `403`;
  - tạo vai trò có quyền mình không có thì bị `403`;
  - tắt Chủ cuối cùng thì bị `409`;
  - tự tắt mình thì bị `409`;
  - id thuộc tenant khác thì nhận `404`;
  - mật khẩu tạm không xuất hiện trong log;
  - đang ở chế độ `PASSWORD_CHANGE_REQUIRED` mà gọi route khác thì bị `403`.
- **Playwright** (hệ thống thật; ảnh chụp khổ 390 px và khổ máy tính đưa vào artifact CI):
  1. `owner@demo.local` thêm nhân viên "Thu ngân A" với vai trò Thu ngân ở chi nhánh `main`, rồi sao chép mật khẩu tạm.
  2. "Thu ngân A" đăng nhập bằng mật khẩu tạm, bị buộc đổi mật khẩu, đổi xong thì đặt PIN 6 số trong "Tài khoản của tôi".
  3. Owner tạo chi nhánh "Chi nhánh 2", tạo mã ghép máy cho chi nhánh này. Script giả lập máy ghép thành công, và máy xuất hiện trong danh sách. Owner thu hồi máy thì máy bị từ chối (theo TASK-005).
  4. Owner nhân bản vai trò "Phục vụ" thành "Phục vụ ca tối" và bỏ bớt một quyền.
  5. Đăng nhập bằng một quản lý: thấy nhân viên và máy nhưng không gán được vai trò Chủ (giao diện không cho chọn; gọi API thẳng thì bị `403`).
  6. Owner tắt "Thu ngân A": phiên đăng nhập của Thu ngân A hết hiệu lực, và PIN của người này không còn dùng được trên POS.

## Tiêu chí nghiệm thu (dán output thật vào báo cáo)

1. Cả 6 kịch bản Playwright đạt, có artifact ảnh chụp.
2. Mọi test của 7 quy tắc an toàn đạt.
3. Roster POS hiển thị tên hiển thị, không còn email hay số điện thoại.
4. Sau `make reset` rồi `make up`, `make demo-accounts` in đủ 7 tài khoản ở bảng mục 5, và tài khoản nào cũng đăng nhập được trên `http://localhost:3001` bằng `DEMO_ACCOUNTS_PASSWORD`.
5. Các kịch bản nghiệm thu từ TASK-002 đến TASK-007 vẫn đạt; CI xanh; repo không có bí mật thật; không sửa migration đã có.

## Mẫu báo cáo

Ghi vào `docs/tasks/TASK-008-report.md` như các task trước.

## Quy tắc

- Chỗ nào phiếu chưa rõ hoặc thấy cần làm khác: dừng lại và hỏi, không tự đổi hướng.
- Không merge. Claude kiểm duyệt và merge khi CI xanh.
