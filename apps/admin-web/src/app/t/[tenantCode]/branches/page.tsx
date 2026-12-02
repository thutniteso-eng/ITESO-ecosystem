'use client';

import * as React from 'react';
import { Alert, Badge, Button, Input } from '@iteso/ui';
import { Edit3, GitBranch, Plus, Power } from 'lucide-react';
import { DangerConfirmDialog } from '@/components/TempPasswordBox';

interface BranchItem {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'disabled';
}

export default function BranchesPage() {
  const [branches, setBranches] = React.useState<BranchItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Create form
  const [showCreate, setShowCreate] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [creating, setCreating] = React.useState(false);

  // Rename state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');

  // Confirm disable
  const [disablingBranch, setDisablingBranch] = React.useState<BranchItem | null>(null);
  const [actionLoading, setActionLoading] = React.useState(false);

  const loadBranches = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/t/branches');
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setError('Không thể tải danh sách chi nhánh.');
        return;
      }
      setBranches(await res.json());
    } catch {
      setError('Lỗi kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setCreating(true);
    try {
      const res = await fetch('/api/t/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể tạo chi nhánh.');
        setCreating(false);
        return;
      }
      setCode('');
      setName('');
      setShowCreate(false);
      setSuccessMsg(`Đã tạo chi nhánh "${data.name}" (${data.code}).`);
      await loadBranches();
    } catch {
      setError('Lỗi kết nối.');
    } finally {
      setCreating(false);
    }
  };

  const handleRename = async (branchId: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/t/branches/${branchId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể đổi tên chi nhánh.');
        return;
      }
      setEditingId(null);
      setSuccessMsg('Đã cập nhật tên chi nhánh.');
      await loadBranches();
    } catch {
      setError('Lỗi kết nối.');
    }
  };

  const handleToggleStatus = async (branch: BranchItem, targetStatus: 'active' | 'disabled') => {
    setActionLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/t/branches/${branch.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: targetStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể cập nhật trạng thái chi nhánh.');
      } else {
        setSuccessMsg(targetStatus === 'disabled' ? `Đã tắt chi nhánh "${branch.name}".` : `Đã bật lại chi nhánh "${branch.name}".`);
        await loadBranches();
      }
    } finally {
      setActionLoading(false);
      setDisablingBranch(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Chi nhánh</h1>
          <p className="text-sm text-slate-500 mt-1">Quản lý các điểm bán hàng và chi nhánh của doanh nghiệp</p>
        </div>
        <Button onClick={() => setShowCreate(!showCreate)} className="gap-1.5" data-testid="add-branch-btn">
          <Plus className="w-4 h-4" />
          Thêm chi nhánh
        </Button>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {successMsg && <Alert variant="success">{successMsg}</Alert>}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-4"
          data-testid="create-branch-form"
        >
          <h2 className="text-base font-bold text-slate-900">Tạo chi nhánh mới</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="branch-code-input"
              label="Mã chi nhánh * (không đổi sau khi tạo)"
              placeholder="Ví dụ: cn3"
              value={code}
              onChange={(e) => setCode(e.target.value.toLowerCase())}
              required
              data-testid="branch-code-input"
            />
            <Input
              id="branch-name-input"
              label="Tên chi nhánh *"
              placeholder="Ví dụ: Chi nhánh 3"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              data-testid="branch-name-input"
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={creating} data-testid="submit-create-branch-btn">
              Tạo chi nhánh
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Đang tải danh sách chi nhánh...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {branches.map((b) => (
            <div
              key={b.id}
              className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-3"
              data-testid={`branch-card-${b.code}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    {editingId === b.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="px-2.5 py-1 border border-slate-300 rounded text-sm"
                        />
                        <Button size="sm" onClick={() => handleRename(b.id)}>
                          Lưu
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                          Hủy
                        </Button>
                      </div>
                    ) : (
                      <div className="font-bold text-slate-900">{b.name}</div>
                    )}
                    <div className="text-xs font-mono text-slate-500">Mã: {b.code}</div>
                  </div>
                </div>
                <Badge variant={b.status === 'active' ? 'success' : 'danger'}>
                  {b.status === 'active' ? 'Hoạt động' : 'Đã tắt'}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingId(b.id);
                    setEditName(b.name);
                  }}
                  className="gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Đổi tên
                </Button>
                {b.status === 'active' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    onClick={() => setDisablingBranch(b)}
                    className="gap-1"
                  >
                    <Power className="w-3.5 h-3.5" />
                    Tắt chi nhánh
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handleToggleStatus(b, 'active')}
                    className="gap-1"
                  >
                    <Power className="w-3.5 h-3.5" />
                    Bật lại
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <DangerConfirmDialog
        open={disablingBranch !== null}
        title="Xác nhận tắt chi nhánh"
        description={`Các máy POS thuộc chi nhánh "${disablingBranch?.name}" sẽ không thể đăng nhập khi chi nhánh bị tắt.`}
        confirmLabel="Tắt chi nhánh"
        loading={actionLoading}
        onCancel={() => setDisablingBranch(null)}
        onConfirm={() => disablingBranch && handleToggleStatus(disablingBranch, 'disabled')}
      />
    </div>
  );
}
