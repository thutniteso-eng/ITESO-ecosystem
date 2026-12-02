'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Alert, Badge, Button, Input } from '@iteso/ui';
import { Plus, Search, UserCheck, UserX, ChevronRight, KeyRound } from 'lucide-react';
import { TempPasswordBox } from '@/components/TempPasswordBox';

interface RoleItem {
  id: string;
  name: string;
  is_owner: boolean;
  is_template: boolean;
  permissions: string[];
}

interface BranchItem {
  id: string;
  code: string;
  name: string;
  status: string;
}

interface StaffItem {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  status: 'active' | 'disabled';
  branch_scope: string[];
  roles: Array<{ id: string; name: string; is_owner: boolean }>;
  has_pin: boolean;
  odoo_sync_status: string;
}

export default function StaffListPage() {
  const params = useParams<{ tenantCode: string }>();
  const tenantCode = params.tenantCode;

  const [staff, setStaff] = React.useState<StaffItem[]>([]);
  const [roles, setRoles] = React.useState<RoleItem[]>([]);
  const [branches, setBranches] = React.useState<BranchItem[]>([]);
  const [mePerms, setMePerms] = React.useState<string[]>([]);
  const [meIsOwner, setMeIsOwner] = React.useState(false);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState('');
  const [roleFilter, setRoleFilter] = React.useState('');
  const [branchFilter, setBranchFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Create form
  const [showCreate, setShowCreate] = React.useState(false);
  const [displayName, setDisplayName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [selectedRoleIds, setSelectedRoleIds] = React.useState<string[]>([]);
  const [selectedBranches, setSelectedBranches] = React.useState<string[]>([]);
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [issuedTempPwd, setIssuedTempPwd] = React.useState<{ name: string; password: string } | null>(null);

  const fetchAll = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meRes, staffRes, rolesRes, branchesRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/t/staff'),
        fetch('/api/t/roles'),
        fetch('/api/t/branches'),
      ]);

      if ([meRes, staffRes, rolesRes, branchesRes].some((r) => r.status === 401)) {
        window.location.href = '/login';
        return;
      }

      if (meRes.ok) {
        const me = await meRes.json();
        setMePerms(me.perms || []);
        setMeIsOwner(Array.isArray(me.roles) && me.roles.includes('Chủ'));
      }
      if (!staffRes.ok) {
        const errData = await staffRes.json().catch(() => ({}));
        setError(errData.message || 'Không thể tải danh sách nhân viên');
        setLoading(false);
        return;
      }

      const [staffData, rolesData, branchesData] = await Promise.all([
        staffRes.json(),
        rolesRes.ok ? rolesRes.json() : [],
        branchesRes.ok ? branchesRes.json() : [],
      ]);

      setStaff(Array.isArray(staffData) ? staffData : []);
      setRoles(Array.isArray(rolesData) ? rolesData : []);
      setBranches(Array.isArray(branchesData) ? branchesData : []);
    } catch {
      setError('Lỗi kết nối máy chủ');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const canManage = mePerms.includes('staff.manage');
  const myPermSet = React.useMemo(() => new Set(mePerms), [mePerms]);

  const isRoleAssignable = (r: RoleItem) => {
    if (r.is_owner && !meIsOwner) return false;
    return r.permissions.every((p) => myPermSet.has(p));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/t/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName,
          email: email || undefined,
          phone: phone || undefined,
          role_ids: selectedRoleIds,
          branch_codes: selectedBranches,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setCreateError(data.message || 'Không thể thêm nhân viên');
        setCreating(false);
        return;
      }

      if (data.temporary_password) {
        setIssuedTempPwd({ name: data.display_name, password: data.temporary_password });
      }
      setDisplayName('');
      setEmail('');
      setPhone('');
      setSelectedRoleIds([]);
      setSelectedBranches([]);
      setShowCreate(false);
      await fetchAll();
    } catch {
      setCreateError('Lỗi kết nối máy chủ');
    } finally {
      setCreating(false);
    }
  };

  const toggleRole = (id: string) => {
    setSelectedRoleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleBranch = (code: string) => {
    setSelectedBranches((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  };

  const filteredStaff = staff.filter((s) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const match =
        s.display_name.toLowerCase().includes(q) ||
        (s.email && s.email.toLowerCase().includes(q)) ||
        (s.phone && s.phone.toLowerCase().includes(q));
      if (!match) return false;
    }
    if (roleFilter && !s.roles.some((r) => r.id === roleFilter)) return false;
    if (branchFilter) {
      if (s.branch_scope.length > 0 && !s.branch_scope.includes(branchFilter)) return false;
    }
    if (statusFilter && s.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Nhân viên</h1>
          <p className="text-sm text-slate-500 mt-1">Quản lý tài khoản nhân viên, vai trò và phạm vi chi nhánh</p>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setShowCreate(!showCreate);
              setCreateError(null);
            }}
            className="gap-1.5"
            data-testid="add-staff-btn"
          >
            <Plus className="w-4 h-4" />
            Thêm nhân viên
          </Button>
        )}
      </div>

      {issuedTempPwd && (
        <TempPasswordBox
          password={issuedTempPwd.password}
          staffName={issuedTempPwd.name}
          onClose={() => setIssuedTempPwd(null)}
        />
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-4"
          data-testid="create-staff-form"
        >
          <h2 className="text-base font-bold text-slate-900">Thêm nhân viên mới</h2>
          {createError && <Alert variant="error">{createError}</Alert>}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              id="staff-display-name"
              label="Tên hiển thị *"
              placeholder="Ví dụ: Thu ngân A"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              data-testid="staff-display-name-input"
            />
            <Input
              id="staff-email"
              type="email"
              label="Email"
              placeholder="thungan.a@demo.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="staff-email-input"
            />
            <Input
              id="staff-phone"
              label="Số điện thoại"
              placeholder="0901234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              data-testid="staff-phone-input"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Vai trò *</label>
              <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50">
                {roles.map((r) => {
                  const allowed = isRoleAssignable(r);
                  return (
                    <label
                      key={r.id}
                      className={`flex items-center gap-2 text-sm ${allowed ? 'cursor-pointer text-slate-800' : 'opacity-45 cursor-not-allowed text-slate-400'}`}
                      data-testid={`create-role-option-${r.name}`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedRoleIds.includes(r.id)}
                        onChange={() => allowed && toggleRole(r.id)}
                        disabled={!allowed}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>{r.name}</span>
                      {!allowed && <span className="text-xs text-slate-400">(Không đủ quyền gán)</span>}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Chi nhánh (bỏ trống = tất cả chi nhánh)
              </label>
              <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50">
                {branches.map((b) => (
                  <label
                    key={b.id}
                    className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer"
                    data-testid={`create-branch-option-${b.code}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedBranches.includes(b.code)}
                      onChange={() => toggleBranch(b.code)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>
                      {b.name} (<span className="font-mono text-xs">{b.code}</span>)
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={creating} data-testid="submit-create-staff-btn">
              Tạo nhân viên
            </Button>
          </div>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Tìm tên, email, SĐT..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
            data-testid="staff-search-input"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">Tất cả vai trò</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">Tất cả chi nhánh</option>
          {branches.map((b) => (
            <option key={b.id} value={b.code}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="disabled">Đã tắt</option>
        </select>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Đang tải danh sách nhân viên...</div>
      ) : filteredStaff.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Không có nhân viên nào phù hợp.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Nhân viên</th>
                  <th className="px-4 py-3">Vai trò</th>
                  <th className="px-4 py-3">Chi nhánh</th>
                  <th className="px-4 py-3">PIN / Odoo</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{s.display_name}</div>
                      <div className="text-xs text-slate-500">{s.email || s.phone}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {s.roles.map((r) => (
                          <Badge key={r.id} variant={r.is_owner ? 'warning' : 'info'}>
                            {r.name}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {s.branch_scope.length === 0 ? 'Tất cả' : s.branch_scope.join(', ')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 text-xs">
                        <Badge variant={s.has_pin ? 'success' : 'neutral'}>
                          <KeyRound className="w-3 h-3 mr-1" />
                          {s.has_pin ? 'Đã có PIN' : 'Chưa PIN'}
                        </Badge>
                        <span className="text-slate-400 font-mono">Odoo: {s.odoo_sync_status}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={s.status === 'active' ? 'success' : 'danger'}>
                        {s.status === 'active' ? 'Hoạt động' : 'Đã tắt'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/t/${tenantCode}/staff/${s.id}`}
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                        data-testid={`staff-detail-link-${s.display_name}`}
                      >
                        Quản lý
                        <ChevronRight className="w-4 h-4" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile 390px Cards */}
          <div className="md:hidden space-y-3">
            {filteredStaff.map((s) => (
              <div
                key={s.id}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">{s.display_name}</div>
                    <div className="text-xs text-slate-500">{s.email || s.phone}</div>
                  </div>
                  <Badge variant={s.status === 'active' ? 'success' : 'danger'}>
                    {s.status === 'active' ? (
                      <span className="inline-flex items-center gap-1"><UserCheck className="w-3 h-3" /> Hoạt động</span>
                    ) : (
                      <span className="inline-flex items-center gap-1"><UserX className="w-3 h-3" /> Đã tắt</span>
                    )}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-1">
                  {s.roles.map((r) => (
                    <Badge key={r.id} variant={r.is_owner ? 'warning' : 'info'}>
                      {r.name}
                    </Badge>
                  ))}
                  <Badge variant={s.has_pin ? 'success' : 'neutral'}>
                    {s.has_pin ? 'Đã có PIN' : 'Chưa PIN'}
                  </Badge>
                </div>

                <div className="text-xs text-slate-600">
                  Chi nhánh: {s.branch_scope.length === 0 ? 'Tất cả' : s.branch_scope.join(', ')}
                </div>

                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <Link
                    href={`/t/${tenantCode}/staff/${s.id}`}
                    className="inline-flex items-center gap-1 text-sm font-medium text-blue-600"
                  >
                    Chi tiết & thao tác
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
