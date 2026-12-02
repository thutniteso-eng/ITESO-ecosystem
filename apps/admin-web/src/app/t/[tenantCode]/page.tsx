import Link from 'next/link';
import { getSession } from '@/lib/session';
import { Badge } from '@iteso/ui';
import { t } from '@/lib/i18n';
import { Users, Shield, GitBranch, Smartphone, UserCog } from 'lucide-react';

export default async function TenantGreetingPage({
  params,
}: {
  params: Promise<{ tenantCode: string }>;
}) {
  const { tenantCode } = await params;
  const session = await getSession();

  let enabledFeatures: string[] = [];
  if (session?.accessToken) {
    const gwUrl = (process.env.GATEWAY_URL || 'http://gateway:3000').replace(/\/+$/, '');
    try {
      const res = await fetch(`${gwUrl}/v1/features`, {
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'X-Tenant': tenantCode,
        },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        enabledFeatures = data.features || [];
      }
    } catch {
      enabledFeatures = [];
    }
  }

  const userName = session?.displayName || session?.account.email || session?.account.phone || 'Người dùng';
  const tenantName = session?.tenantName || tenantCode;
  const roleName = session?.roles?.join(', ') || 'Thành viên';
  const perms = session?.perms || [];

  const quickLinks = [
    ...(enabledFeatures.includes('system.auth') && perms.includes('staff.view')
      ? [{ label: 'Quản lý nhân viên', href: `/t/${tenantCode}/staff`, icon: Users, desc: 'Thêm nhân viên, gán vai trò và chi nhánh' }]
      : []),
    ...(enabledFeatures.includes('system.auth') && perms.includes('settings.roles.manage')
      ? [{ label: 'Vai trò & Phân quyền', href: `/t/${tenantCode}/roles`, icon: Shield, desc: 'Nhân bản vai trò mẫu hoặc tạo vai trò riêng' }]
      : []),
    ...(enabledFeatures.includes('system.auth') && perms.includes('branch.manage')
      ? [{ label: 'Quản lý chi nhánh', href: `/t/${tenantCode}/branches`, icon: GitBranch, desc: 'Tạo, đổi tên và bật/tắt chi nhánh' }]
      : []),
    ...(enabledFeatures.includes('pos.devices') && perms.includes('pos.device.manage')
      ? [{ label: 'Máy POS', href: `/t/${tenantCode}/pos`, icon: Smartphone, desc: 'Tạo mã ghép máy 8 ký tự và thu hồi máy' }]
      : []),
    { label: 'Tài khoản của tôi', href: `/t/${tenantCode}/profile`, icon: UserCog, desc: 'Đổi mật khẩu và đặt mã PIN 6 số cho POS' },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-blue-600 to-indigo-700 rounded-2xl p-6 md:p-8 text-white shadow-md">
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
          {t('tenant.greeting')}, <span data-testid="user-greeting-name">{userName}</span>! 👋
        </h1>
        <p className="text-blue-100 mt-2 text-sm md:text-base">
          {t('tenant.welcome')} <strong className="text-white">{tenantName}</strong>.
        </p>

        <div className="mt-6 flex flex-wrap gap-4 text-xs sm:text-sm">
          <div className="bg-white/10 backdrop-blur-sm px-3.5 py-1.5 rounded-lg border border-white/15">
            <span className="text-blue-200">Vai trò: </span>
            <span className="font-semibold text-white" data-testid="user-role-name">
              {roleName}
            </span>
          </div>
          <div className="bg-white/10 backdrop-blur-sm px-3.5 py-1.5 rounded-lg border border-white/15">
            <span className="text-blue-200">Mã doanh nghiệp: </span>
            <span className="font-semibold text-white font-mono">{tenantCode}</span>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {quickLinks.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs hover:border-blue-300 hover:shadow-sm transition-all flex items-start gap-3.5"
            >
              <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <div className="font-bold text-slate-900">{item.label}</div>
                <div className="text-xs text-slate-500 mt-1">{item.desc}</div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Enabled Features Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">
            {t('tenant.activeFeatures')}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Danh sách tính năng hệ thống đang bật cho doanh nghiệp của bạn
          </p>
        </div>

        {enabledFeatures.length === 0 ? (
          <p className="text-sm text-slate-500">Chưa có tính năng nào được kích hoạt.</p>
        ) : (
          <div className="flex flex-wrap gap-2" data-testid="enabled-features-list">
            {enabledFeatures.map((featKey) => (
              <Badge key={featKey} variant="success" className="px-3 py-1 font-mono text-xs">
                ✓ {featKey}
              </Badge>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
