'use client';

import * as React from 'react';
import { Button, Alert } from '@iteso/ui';
import { Copy, Check, AlertTriangle } from 'lucide-react';

export function TempPasswordBox({
  password,
  staffName,
  onClose,
}: {
  password: string;
  staffName?: string;
  onClose?: () => void;
}) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  return (
    <div
      className="bg-amber-50 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-3 shadow-sm"
      data-testid="temp-password-box"
    >
      <div className="flex items-start gap-2.5 text-amber-900">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="text-sm">
          <p className="font-bold">
            Mật khẩu tạm {staffName ? `cho ${staffName}` : ''} (chỉ hiện một lần)
          </p>
          <p className="text-xs text-amber-800 mt-0.5">
            Hệ thống không lưu mật khẩu tạm dạng rõ. Hãy sao chép và gửi cho nhân viên trước khi đóng hộp này.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <code
          className="flex-1 bg-white border border-amber-300 rounded-lg px-3.5 py-2.5 font-mono text-base font-bold text-slate-900 select-all break-all"
          data-testid="temp-password-value"
        >
          {password}
        </code>
        <Button
          type="button"
          variant="outline"
          onClick={handleCopy}
          className="shrink-0 gap-1.5"
          data-testid="copy-temp-password-btn"
        >
          {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Đã sao chép' : 'Sao chép'}
        </Button>
      </div>

      {onClose && (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Tôi đã lưu mật khẩu, đóng lại
          </Button>
        </div>
      )}
    </div>
  );
}

export function DangerConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" data-testid="confirm-dialog">
      <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
        <h3 className="text-lg font-bold text-slate-900">{title}</h3>
        <Alert variant="warning">{description}</Alert>
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={loading} data-testid="confirm-cancel-btn">
            Hủy
          </Button>
          <Button type="button" variant="danger" onClick={onConfirm} isLoading={loading} data-testid="confirm-ok-btn">
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
