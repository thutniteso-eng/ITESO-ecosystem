'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { Button, Input, Alert } from '@iteso/ui';
import { KeyRound } from 'lucide-react';

export default function ChangePasswordPage() {
  const params = useParams<{ tenantCode: string }>();
  const tenantCode = params.tenantCode;

  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 10) {
      setError('Mật khẩu mới phải có ít nhất 10 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setError(data.message || 'Không thể đổi mật khẩu.');
        setLoading(false);
        return;
      }

      window.location.href = `/t/${tenantCode}`;
    } catch {
      setError('Lỗi kết nối máy chủ.');
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Đổi mật khẩu bắt buộc</h1>
            <p className="text-xs text-slate-500">
              Bạn đang dùng mật khẩu tạm. Vui lòng đặt mật khẩu mới để tiếp tục.
            </p>
          </div>
        </div>

        {error && (
          <Alert variant="error" className="mb-4" data-testid="change-password-error">
            {error}
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="current-password"
            type="password"
            label="Mật khẩu hiện tại (mật khẩu tạm)"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            data-testid="current-password-input"
          />
          <Input
            id="new-password"
            type="password"
            label="Mật khẩu mới (tối thiểu 10 ký tự)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            data-testid="new-password-input"
          />
          <Input
            id="confirm-password"
            type="password"
            label="Nhập lại mật khẩu mới"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            data-testid="confirm-password-input"
          />
          <Button
            type="submit"
            disabled={loading}
            className="w-full"
            data-testid="change-password-submit"
          >
            {loading ? 'Đang lưu...' : 'Đổi mật khẩu và tiếp tục'}
          </Button>
        </form>
      </div>
    </div>
  );
}
