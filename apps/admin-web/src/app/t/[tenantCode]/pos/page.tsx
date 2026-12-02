'use client';

import * as React from 'react';
import { Alert, Badge, Button, Input } from '@iteso/ui';
import { Clock, Plus, Smartphone, Trash2 } from 'lucide-react';
import { DangerConfirmDialog } from '@/components/TempPasswordBox';

interface DeviceItem {
  id: string;
  name: string;
  status: 'active' | 'revoked';
  branchCode: string;
  branchName: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

interface BranchItem {
  id: string;
  code: string;
  name: string;
  status: string;
}

export default function PosDevicesPage() {
  const [devices, setDevices] = React.useState<DeviceItem[]>([]);
  const [branches, setBranches] = React.useState<BranchItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Pairing code form & display
  const [showPairForm, setShowPairForm] = React.useState(false);
  const [branchCode, setBranchCode] = React.useState('main');
  const [deviceName, setDeviceName] = React.useState('');
  const [creatingCode, setCreatingCode] = React.useState(false);

  const [pairingResult, setPairingResult] = React.useState<{
    code: string;
    expiresAt: number;
    deviceName: string;
    branchCode: string;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState(0);

  // Revoke confirm
  const [revokingDevice, setRevokingDevice] = React.useState<DeviceItem | null>(null);
  const [revoking, setRevoking] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [devRes, brRes] = await Promise.all([
        fetch('/api/t/pos/devices'),
        fetch('/api/t/branches'),
      ]);
      if ([devRes, brRes].some((r) => r.status === 401)) {
        window.location.href = '/login';
        return;
      }
      if (!devRes.ok) {
        const err = await devRes.json().catch(() => ({}));
        setError(err.message || 'Không thể tải danh sách máy POS.');
        setLoading(false);
        return;
      }
      const devList = await devRes.json();
      const brList: BranchItem[] = brRes.ok ? await brRes.json() : [];
      setDevices(Array.isArray(devList) ? devList : []);
      setBranches(Array.isArray(brList) ? brList.filter((b) => b.status === 'active') : []);
      if (brList.length > 0 && !brList.some((b) => b.code === branchCode)) {
        setBranchCode(brList[0].code);
      }
    } catch {
      setError('Lỗi kết nối máy chủ.');
    } finally {
      setLoading(false);
    }
  }, [branchCode]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  React.useEffect(() => {
    if (!pairingResult) return;
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((pairingResult.expiresAt - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [pairingResult]);

  const handleCreatePairingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setCreatingCode(true);
    try {
      const res = await fetch('/api/t/pos/pairing-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_code: branchCode, device_name: deviceName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể tạo mã ghép máy.');
        setCreatingCode(false);
        return;
      }
      setPairingResult({
        code: data.pairing_code,
        expiresAt: new Date(data.expires_at).getTime(),
        deviceName: data.device_name,
        branchCode: data.branch_code,
      });
      setDeviceName('');
      setShowPairForm(false);
    } catch {
      setError('Lỗi kết nối.');
    } finally {
      setCreatingCode(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokingDevice) return;
    setRevoking(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/t/pos/devices/${revokingDevice.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Không thể thu hồi máy.');
      } else {
        setSuccessMsg(`Đã thu hồi máy "${revokingDevice.name}".`);
        await loadData();
      }
    } catch {
      setError('Lỗi kết nối.');
    } finally {
      setRevoking(false);
      setRevokingDevice(null);
    }
  };

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Máy POS</h1>
          <p className="text-sm text-slate-500 mt-1">Tạo mã ghép máy mới và quản lý trạng thái thiết bị bán hàng</p>
        </div>
        <Button onClick={() => setShowPairForm(!showPairForm)} className="gap-1.5" data-testid="pair-device-btn">
          <Plus className="w-4 h-4" />
          Ghép máy mới
        </Button>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {successMsg && <Alert variant="success">{successMsg}</Alert>}

      {pairingResult && (
        <div
          className="bg-blue-50 border border-blue-200 rounded-xl p-6 text-center space-y-3 shadow-sm"
          data-testid="pairing-code-box"
        >
          <div className="text-sm font-medium text-blue-900">
            Mã ghép cho máy <strong>{pairingResult.deviceName}</strong> (Chi nhánh: {pairingResult.branchCode})
          </div>
          <div
            className="text-4xl sm:text-5xl font-mono font-extrabold tracking-[0.2em] text-blue-700 py-2 select-all"
            data-testid="pairing-code-value"
          >
            {pairingResult.code}
          </div>
          <div className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-800 bg-white px-3 py-1 rounded-full border border-blue-200">
            <Clock className="w-4 h-4" />
            <span>Hết hạn sau: {formatCountdown(secondsLeft)}</span>
          </div>
        </div>
      )}

      {showPairForm && (
        <form
          onSubmit={handleCreatePairingCode}
          className="bg-white border border-blue-200 rounded-xl p-5 shadow-sm space-y-4"
          data-testid="pair-device-form"
        >
          <h2 className="text-base font-bold text-slate-900">Tạo mã ghép máy POS</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Chi nhánh *</label>
              <select
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                data-testid="pair-branch-select"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <Input
              id="pair-device-name"
              label="Tên máy POS *"
              placeholder="Ví dụ: POS Quầy CN3"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              required
              data-testid="pair-device-name-input"
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowPairForm(false)}>
              Hủy
            </Button>
            <Button type="submit" isLoading={creatingCode} data-testid="submit-pair-code-btn">
              Tạo mã ghép (8 ký tự)
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Đang tải danh sách máy POS...</div>
      ) : devices.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Chưa có máy POS nào được ghép.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tên máy</th>
                  <th className="px-4 py-3">Chi nhánh</th>
                  <th className="px-4 py-3">Hoạt động gần nhất</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {devices.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{d.name}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {d.branchName} (<span className="font-mono text-xs">{d.branchCode}</span>)
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('vi-VN') : 'Chưa ghi nhận'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={d.status === 'active' ? 'success' : 'danger'}>
                        {d.status === 'active' ? 'Đang hoạt động' : 'Đã thu hồi'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {d.status === 'active' && (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setRevokingDevice(d)}
                          className="gap-1"
                          data-testid={`revoke-device-btn-${d.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Thu hồi
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile 390px Cards */}
          <div className="md:hidden space-y-3">
            {devices.map((d) => (
              <div key={d.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="font-bold text-slate-900">{d.name}</span>
                  </div>
                  <Badge variant={d.status === 'active' ? 'success' : 'danger'}>
                    {d.status === 'active' ? 'Hoạt động' : 'Đã thu hồi'}
                  </Badge>
                </div>
                <div className="text-xs text-slate-600">
                  Chi nhánh: {d.branchName} ({d.branchCode})
                </div>
                <div className="text-xs text-slate-500">
                  Hoạt động gần nhất: {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('vi-VN') : 'Chưa ghi nhận'}
                </div>
                {d.status === 'active' && (
                  <div className="pt-2 border-t border-slate-100 flex justify-end">
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setRevokingDevice(d)}
                      className="gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Thu hồi máy
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <DangerConfirmDialog
        open={revokingDevice !== null}
        title="Xác nhận thu hồi máy POS"
        description={`Máy "${revokingDevice?.name}" sẽ bị ngắt kết nối ngay lập tức và mọi phiên PIN trên máy đều hết hiệu lực.`}
        confirmLabel="Thu hồi máy"
        loading={revoking}
        onCancel={() => setRevokingDevice(null)}
        onConfirm={handleRevoke}
      />
    </div>
  );
}
