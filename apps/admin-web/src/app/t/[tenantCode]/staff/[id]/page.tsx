'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Alert, Badge, Button, Input } from '@iteso/ui';
import { ArrowLeft, KeyRound, RefreshCw, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { DangerConfirmDialog, TempPasswordBox } from '@/components/TempPasswordBox';

interface RoleItem {
  id: string;
  name: string;
  is_owner: boolean;
  permissions: string[];
}

interface BranchItem {
  id: string;
  code: string;
  name: string;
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

export default function StaffDetailPage() {
  const params = useParams<{ tenantCode: string; id: string }>();
  const { tenantCode, id } = params;

  const [staff, setStaff] = React.useState<StaffItem | null>(null);
  const [roles, setRoles] = React.useState<RoleItem[]>([]);
  const [branches, setBranches] = React.useState<BranchItem[]>([]);
  const [mePerms, setMePerms] = React.useState<string[]>([]);
  const [meIsOwner, setMeIsOwner] = React.useState(false);

  const [displayName, setDisplayName] = React.useState('');
  const [selectedRoleIds, setSelectedRoleIds] = React.useState<string[]>([]);
  const [selectedBranches, setSelectedBranches] = React.useState<string[]>([]);

  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [tempPassword, setTempPassword] = React.useState<string | null>(null);

  const [confirmAction, setConfirmAction] = React.useState<'disable' | 'reset-pwd' | 'reset-pin' | null>(null);
  const [actionLoading, setActionLoading] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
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

      const [staffList, rolesData, branchesData] = await Promise.all([
        staffRes.ok ? staffRes.json() : [],
        rolesRes.ok ? rolesRes.json() : [],
        branchesRes.ok ? branchesRes.json() : [],
      ]);

      const found = (Array.isArray(staffList) ? staffList : []).find((s: StaffItem) => s.id === id) || null;
      setStaff(found);
      setRoles(Array.isArray(rolesData) ? rolesData : []);
      setBranches(Array.isArray(branchesData) ? branchesData : []);

      if (found) {
        setDisplayName(found.display_name);
        setSelectedRoleIds(found.roles.map((r: { id: string }) => r.id));
        setSelectedBranches(found.branch_scope || []);
      }
    } catch {
      setMsg({ type: 'error', text: 'Lỗi tải dữ liệu nhân viên.' });
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const myPermSet = React.useMemo(() => new Set(mePerms), [mePerms]);
  const canManage = mePerms.includes('staff.manage');
  const canResetPin = mePerms.includes('staff.pin.reset');
  const targetIsOwner = Boolean(staff?.roles.some((r) => r.is_owner));
  const blockedOwnerTarget = targetIsOwner && !meIsOwner;

  const isRoleAssignable = (r: RoleItem) => {
    if (r.is_owner && !meIsOwner) return false;
    return r.permissions.every((p) => myPermSet.has(p));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/t/staff/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName,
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
        setMsg({ type: 'error', text: data.message || 'Không thể lưu thay đổi.' });
      } else {
        setMsg({ type: 'success', text: 'Đã cập nhật thông tin nhân viên.' });
        await loadData();
      }
    } catch {
      setMsg({ type: 'error', text: 'Lỗi kết nối máy chủ.' });
    } finally {
      setSaving(false);
    }
  };

  const handleEnable = async () => {
    setMsg(null);
    setActionLoading(true);
    try {
      const res = await fetch(`/api/t/staff/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: 'error', text: data.message || 'Không thể bật lại nhân viên.' });
      } else {
        setMsg({ type: 'success', text: 'Đã kích hoạt lại nhân viên.' });
        await loadData();
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmedAction = async () => {
    if (!confirmAction) return;
    setMsg(null);
    setActionLoading(true);
    try {
      if (confirmAction === 'disable') {
        const res = await fetch(`/api/t/staff/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'disabled' }),
        });
        const data = await res.json();
        if (!res.ok) {
          setMsg({ type: 'error', text: data.message || 'Không thể tắt nhân viên.' });
        } else {
          setMsg({ type: 'success', text: 'Đã tắt nhân viên và thu hồi các phiên đăng nhập.' });
          await loadData();
        }
      } else if (confirmAction === 'reset-pwd') {
        const res = await fetch(`/api/t/staff/${id}/reset-password`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) {
          setMsg({ type: 'error', text: data.message || 'Không thể đặt lại mật khẩu.' });
        } else {
          setTempPassword(data.temporary_password);
          setMsg({ type: 'success', text: 'Đã cấp mật khẩu tạm mới.' });
        }
      } else if (confirmAction === 'reset-pin') {
        const res = await fetch(`/api/t/staff/${id}/pin`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          setMsg({ type: 'error', text: data.message || 'Không thể xóa PIN.' });
        } else {
          setMsg({ type: 'success', text: 'Đã xóa PIN POS của nhân viên.' });
          await loadData();
        }
      }
    } catch {
      setMsg({ type: 'error', text: 'Lỗi kết nối máy chủ.' });
    } finally {
      setActionLoading(false);
      setConfirmAction(null);
    }
  };

  if (loading) {
    return <div className="text-sm text-slate-500 py-8 text-center">Đang tải thông tin nhân viên...</div>;
  }

  if (!staff) {
    return (
      <div className="space-y-4">
        <Link href={`/t/${tenantCode}/staff`} className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline">
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách
        </Link>
        <Alert variant="error">Không tìm thấy nhân viên này.</Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/t/${tenantCode}/staff`} className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline">
          <ArrowLeft className="w-4 h-4" /> Danh sách nhân viên
        </Link>
        <Badge variant={staff.status === 'active' ? 'success' : 'danger'}>
          {staff.status === 'active' ? 'Đang hoạt động' : 'Đã tắt'}
        </Badge>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">{staff.display_name}</h1>
        <p className="text-sm text-slate-500 mt-0.5">{staff.email || staff.phone}</p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <Badge variant={staff.has_pin ? 'success' : 'neutral'}>
            {staff.has_pin ? 'Đã đặt PIN POS' : 'Chưa đặt PIN POS'}
          </Badge>
          <Badge variant="info">Đồng bộ Odoo: {staff.odoo_sync_status}</Badge>
        </div>
      </div>

      {msg && <Alert variant={msg.type} data-testid="staff-detail-alert">{msg.text}</Alert>}
      {tempPassword && (
        <TempPasswordBox
          password={tempPassword}
          staffName={staff.display_name}
          onClose={() => setTempPassword(null)}
        />
      )}

      {blockedOwnerTarget && (
        <Alert variant="warning">
          Tài khoản này đang giữ vai trò Chủ. Chỉ Chủ doanh nghiệp mới được phép chỉnh sửa hoặc thao tác.
        </Alert>
      )}

      {canManage && !blockedOwnerTarget && (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Thông tin, vai trò và chi nhánh</h2>

          <Input
            id="edit-display-name"
            label="Tên hiển thị"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Vai trò</label>
              <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50">
                {roles.map((r) => {
                  const allowed = isRoleAssignable(r);
                  const checked = selectedRoleIds.includes(r.id);
                  return (
                    <label
                      key={r.id}
                      className={`flex items-center gap-2 text-sm ${allowed ? 'cursor-pointer text-slate-800' : 'opacity-45 cursor-not-allowed text-slate-400'}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!allowed}
                        onChange={() =>
                          allowed &&
                          setSelectedRoleIds((prev) =>
                            prev.includes(r.id) ? prev.filter((x) => x !== r.id) : [...prev, r.id],
                          )
                        }
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>{r.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                Chi nhánh (trống = tất cả)
              </label>
              <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50">
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedBranches.includes(b.code)}
                      onChange={() =>
                        setSelectedBranches((prev) =>
                          prev.includes(b.code) ? prev.filter((x) => x !== b.code) : [...prev, b.code],
                        )
                      }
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

          <div className="flex justify-end">
            <Button type="submit" isLoading={saving} data-testid="save-staff-btn">
              Lưu thay đổi
            </Button>
          </div>
        </form>
      )}

      {(canManage || canResetPin) && !blockedOwnerTarget && (
        <div className="bg-white border border-red-200 rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-red-700 font-bold text-base">
            <ShieldAlert className="w-5 h-5" />
            Thao tác bảo mật & trạng thái
          </div>

          <div className="flex flex-wrap gap-3">
            {canManage && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmAction('reset-pwd')}
                className="gap-1.5"
                data-testid="reset-password-btn"
              >
                <RefreshCw className="w-4 h-4" />
                Đặt lại mật khẩu tạm
              </Button>
            )}

            {canResetPin && staff.has_pin && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmAction('reset-pin')}
                className="gap-1.5"
                data-testid="reset-pin-btn"
              >
                <KeyRound className="w-4 h-4" />
                Xóa PIN POS
              </Button>
            )}

            {canManage && staff.status === 'active' && (
              <Button
                type="button"
                variant="danger"
                onClick={() => setConfirmAction('disable')}
                className="gap-1.5"
                data-testid="disable-staff-btn"
              >
                <UserX className="w-4 h-4" />
                Tắt nhân viên
              </Button>
            )}

            {canManage && staff.status === 'disabled' && (
              <Button
                type="button"
                variant="primary"
                onClick={handleEnable}
                isLoading={actionLoading}
                className="gap-1.5"
                data-testid="enable-staff-btn"
              >
                <UserCheck className="w-4 h-4" />
                Bật lại nhân viên
              </Button>
            )}
          </div>
        </div>
      )}

      <DangerConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'disable'
            ? 'Xác nhận tắt nhân viên'
            : confirmAction === 'reset-pwd'
            ? 'Xác nhận đặt lại mật khẩu'
            : 'Xác nhận xóa PIN POS'
        }
        description={
          confirmAction === 'disable'
            ? `Nhân viên "${staff.display_name}" sẽ bị đăng xuất khỏi web và không thể dùng PIN trên máy POS.`
            : confirmAction === 'reset-pwd'
            ? `Mật khẩu hiện tại của "${staff.display_name}" sẽ bị vô hiệu hóa và mọi phiên đăng nhập sẽ bị thu hồi.`
            : `Nhân viên "${staff.display_name}" sẽ phải đặt lại PIN 6 số trước khi đăng nhập máy POS.`
        }
        confirmLabel="Xác nhận thực hiện"
        loading={actionLoading}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmedAction}
      />
    </div>
  );
}
