'use client';

import * as React from 'react';
import { Alert, Badge, Button, Input } from '@iteso/ui';
import { CopyPlus, Edit3, Plus, Shield, Trash2 } from 'lucide-react';
import { DangerConfirmDialog } from '@/components/TempPasswordBox';

interface RoleItem {
  id: string;
  name: string;
  is_owner: boolean;
  is_template: boolean;
  permissions: string[];
  member_count: number;
}

interface PermissionItem {
  key: string;
  group: string;
  description: string;
}

const GROUP_LABELS: Record<string, string> = {
  system: 'Hệ thống',
  settings: 'Cài đặt & Phân quyền',
  staff: 'Nhân viên',
  branch: 'Chi nhánh',
  pos: 'Máy POS & Bán hàng',
  report: 'Báo cáo',
  inventory: 'Kho hàng',
  accounting: 'Kế toán',
};

export default function RolesPage() {
  const [roles, setRoles] = React.useState<RoleItem[]>([]);
  const [permissions, setPermissions] = React.useState<PermissionItem[]>([]);
  const [mePerms, setMePerms] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Editor state (create, clone, edit)
  const [editorMode, setEditorMode] = React.useState<'create' | 'edit' | null>(null);
  const [editingRoleId, setEditingRoleId] = React.useState<string | null>(null);
  const [roleName, setRoleName] = React.useState('');
  const [selectedPerms, setSelectedPerms] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [deletingRole, setDeletingRole] = React.useState<RoleItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meRes, rolesRes, permsRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/t/roles'),
        fetch('/api/t/permissions'),
      ]);

      if ([meRes, rolesRes, permsRes].some((r) => r.status === 401)) {
        window.location.href = '/login';
        return;
      }

      if (meRes.ok) {
        const me = await meRes.json();
        setMePerms(me.perms || []);
      }

      if (!rolesRes.ok || !permsRes.ok) {
        setError('Bạn không có quyền xem hoặc quản lý vai trò.');
        setLoading(false);
        return;
      }

      setRoles(await rolesRes.json());
      setPermissions(await permsRes.json());
    } catch {
      setError('Lỗi kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const myPermSet = React.useMemo(() => new Set(mePerms), [mePerms]);

  const groupedPermissions = React.useMemo(() => {
    const map = new Map<string, PermissionItem[]>();
    for (const p of permissions) {
      const arr = map.get(p.group) || [];
      arr.push(p);
      map.set(p.group, arr);
    }
    return Array.from(map.entries());
  }, [permissions]);

  const openCreate = () => {
    setEditorMode('create');
    setEditingRoleId(null);
    setRoleName('');
    setSelectedPerms([]);
    setFormError(null);
  };

  const openClone = (r: RoleItem) => {
    setEditorMode('create');
    setEditingRoleId(null);
    setRoleName(`${r.name} (Bản sao)`);
    setSelectedPerms(r.permissions.filter((p) => myPermSet.has(p)));
    setFormError(null);
  };

  const openEdit = (r: RoleItem) => {
    setEditorMode('edit');
    setEditingRoleId(r.id);
    setRoleName(r.name);
    setSelectedPerms([...r.permissions]);
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const url = editorMode === 'edit' && editingRoleId ? `/api/t/roles/${editingRoleId}` : '/api/t/roles';
      const method = editorMode === 'edit' ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roleName, permission_keys: selectedPerms }),
      });
      const data = await res.json();
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setFormError(data.message || 'Không thể lưu vai trò.');
        setSaving(false);
        return;
      }

      setEditorMode(null);
      setSuccessMsg(editorMode === 'edit' ? 'Đã cập nhật vai trò.' : 'Đã tạo vai trò mới.');
      await loadData();
    } catch {
      setFormError('Lỗi kết nối.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingRole) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/t/roles/${deletingRole.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể xóa vai trò.');
      } else {
        setSuccessMsg(`Đã xóa vai trò "${deletingRole.name}".`);
        await loadData();
      }
    } catch {
      setError('Lỗi kết nối.');
    } finally {
      setDeleting(false);
      setDeletingRole(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Vai trò & Phân quyền</h1>
          <p className="text-sm text-slate-500 mt-1">
            Vai trò mẫu không sửa được nhưng có thể nhân bản thành vai trò riêng
          </p>
        </div>
        <Button onClick={openCreate} className="gap-1.5" data-testid="create-role-btn">
          <Plus className="w-4 h-4" />
          Tạo vai trò riêng
        </Button>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {successMsg && <Alert variant="success">{successMsg}</Alert>}

      {editorMode && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-4"
          data-testid="role-editor-form"
        >
          <h2 className="text-base font-bold text-slate-900">
            {editorMode === 'edit' ? 'Chỉnh sửa vai trò' : 'Tạo vai trò riêng'}
          </h2>
          {formError && <Alert variant="error">{formError}</Alert>}

          <Input
            id="role-name-input"
            label="Tên vai trò *"
            placeholder="Ví dụ: Phục vụ ca tối"
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
            required
            data-testid="role-name-input"
          />

          <div className="space-y-4">
            <div className="text-sm font-medium text-slate-700">Danh sách quyền</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {groupedPermissions.map(([group, items]) => (
                <div key={group} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {GROUP_LABELS[group] || group}
                  </div>
                  {items.map((p) => {
                    const allowed = myPermSet.has(p.key);
                    const checked = selectedPerms.includes(p.key);
                    return (
                      <label
                        key={p.key}
                        className={`flex items-start gap-2 text-sm ${
                          allowed ? 'cursor-pointer text-slate-800' : 'opacity-45 cursor-not-allowed text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!allowed}
                          onChange={() =>
                            allowed &&
                            setSelectedPerms((prev) =>
                              prev.includes(p.key) ? prev.filter((x) => x !== p.key) : [...prev, p.key],
                            )
                          }
                          className="mt-1 rounded border-slate-300 text-blue-600"
                          data-testid={`perm-checkbox-${p.key}`}
                        />
                        <div>
                          <div className="font-medium leading-snug">{p.description}</div>
                          <div className="text-xs font-mono text-slate-400">{p.key}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditorMode(null)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={saving} data-testid="save-role-btn">
              Lưu vai trò
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Đang tải danh sách vai trò...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((r) => (
            <div
              key={r.id}
              className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col justify-between gap-3"
              data-testid={`role-card-${r.name}`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-bold text-slate-900">{r.name}</span>
                  </div>
                  <Badge variant={r.is_template ? 'info' : 'success'}>
                    {r.is_template ? 'Vai trò mẫu' : 'Vai trò riêng'}
                  </Badge>
                </div>
                <div className="text-xs text-slate-500">
                  {r.permissions.length} quyền • {r.member_count} nhân viên đang dùng
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => openClone(r)}
                  className="gap-1"
                  data-testid={`clone-role-btn-${r.name}`}
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                  Nhân bản
                </Button>
                {!r.is_template && !r.is_owner && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(r)}
                      className="gap-1"
                      data-testid={`edit-role-btn-${r.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Sửa
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => setDeletingRole(r)}
                      className="gap-1"
                      data-testid={`delete-role-btn-${r.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Xóa
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <DangerConfirmDialog
        open={deletingRole !== null}
        title="Xác nhận xóa vai trò"
        description={`Bạn có chắc muốn xóa vai trò "${deletingRole?.name}"?`}
        confirmLabel="Xóa vai trò"
        loading={deleting}
        onCancel={() => setDeletingRole(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
