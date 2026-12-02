'use client';

import * as React from 'react';
import { Button, Input, Alert } from '@iteso/ui';
import { KeyRound, Lock } from 'lucide-react';

export default function ProfilePage() {
  // Password change state
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [pwdMsg, setPwdMsg] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pwdLoading, setPwdLoading] = React.useState(false);

  // PIN state
  const [pin, setPin] = React.useState('');
  const [pinPassword, setPinPassword] = React.useState('');
  const [pinMsg, setPinMsg] = React.useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pinLoading, setPinLoading] = React.useState(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 10) {
      setPwdMsg({ type: 'error', text: 'Mật khẩu mới phải có ít nhất 10 ký tự.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: 'error', text: 'Xác nhận mật khẩu không khớp.' });
      return;
    }

    setPwdLoading(true);
    try {
      const res = await fetch('/api/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      const data = await res.json();
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setPwdMsg({ type: 'error', text: data.message || 'Không thể đổi mật khẩu.' });
      } else {
        setPwdMsg({ type: 'success', text: 'Đã đổi mật khẩu thành công.' });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      }
    } catch {
      setPwdMsg({ type: 'error', text: 'Lỗi kết nối.' });
    } finally {
      setPwdLoading(false);
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinMsg(null);
    if (!/^\d{6}$/.test(pin)) {
      setPinMsg({ type: 'error', text: 'PIN phải gồm đúng 6 chữ số.' });
      return;
    }
    setPinLoading(true);
    try {
      const res = await fetch('/api/me/pin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, password: pinPassword }),
      });
      const data = await res.json();
      if (res.status === 401 && data.error !== 'INVALID_CREDENTIALS') {
        window.location.href = '/login';
        return;
      }
      if (!res.ok) {
        setPinMsg({ type: 'error', text: data.message || 'Không thể đặt PIN.' });
      } else {
        setPinMsg({ type: 'success', text: 'Đã lưu mã PIN POS 6 số thành công.' });
        setPin('');
        setPinPassword('');
      }
    } catch {
      setPinMsg({ type: 'error', text: 'Lỗi kết nối.' });
    } finally {
      setPinLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Tài khoản của tôi</h1>
        <p className="text-sm text-slate-500 mt-1">Đổi mật khẩu đăng nhập và cài đặt mã PIN 6 số cho máy POS</p>
      </div>

      {/* PIN Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex items-center gap-2.5 mb-4">
          <Lock className="w-5 h-5 text-blue-600" />
          <h2 className="text-base font-bold text-slate-900">Đặt / Đổi mã PIN POS (6 số)</h2>
        </div>

        {pinMsg && (
          <Alert variant={pinMsg.type} className="mb-4" data-testid="pin-alert">
            {pinMsg.text}
          </Alert>
        )}

        <form onSubmit={handlePinSubmit} className="space-y-4">
          <Input
            id="pin-input"
            type="password"
            inputMode="numeric"
            maxLength={6}
            label="Mã PIN mới (6 chữ số, không dễ đoán như 123456)"
            placeholder="Ví dụ: 246813"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            data-testid="pin-input"
          />
          <Input
            id="pin-password-input"
            type="password"
            label="Xác nhận mật khẩu hiện tại"
            value={pinPassword}
            onChange={(e) => setPinPassword(e.target.value)}
            required
            data-testid="pin-password-input"
          />
          <Button type="submit" disabled={pinLoading} data-testid="pin-submit">
            {pinLoading ? 'Đang lưu...' : 'Lưu mã PIN'}
          </Button>
        </form>
      </div>

      {/* Password Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex items-center gap-2.5 mb-4">
          <KeyRound className="w-5 h-5 text-slate-700" />
          <h2 className="text-base font-bold text-slate-900">Đổi mật khẩu</h2>
        </div>

        {pwdMsg && (
          <Alert variant={pwdMsg.type} className="mb-4" data-testid="password-alert">
            {pwdMsg.text}
          </Alert>
        )}

        <form onSubmit={handlePasswordSubmit} className="space-y-4">
          <Input
            id="profile-current-password"
            type="password"
            label="Mật khẩu hiện tại"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            id="profile-new-password"
            type="password"
            label="Mật khẩu mới (tối thiểu 10 ký tự)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Input
            id="profile-confirm-password"
            type="password"
            label="Nhập lại mật khẩu mới"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
          <Button type="submit" variant="outline" disabled={pwdLoading}>
            {pwdLoading ? 'Đang cập nhật...' : 'Đổi mật khẩu'}
          </Button>
        </form>
      </div>
    </div>
  );
}
