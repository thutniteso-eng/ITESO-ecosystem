'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { AppLayout, type NavItem } from '@iteso/ui';
import { BarChart3, Users, Shield, GitBranch, Smartphone, UserCog, KeyRound } from 'lucide-react';
import { t } from '@/lib/i18n';

export function TenantLayoutClient({
  tenantCode,
  perms,
  enabledFeatures,
  passwordChangeRequired,
  user,
  children,
}: {
  tenantCode: string;
  perms: string[];
  enabledFeatures: string[];
  passwordChangeRequired: boolean;
  user: { name?: string; email?: string; role?: string; tenantName?: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  const hasFeature = (key: string) => enabledFeatures.includes(key);
  const hasPerm = (key: string) => perms.includes(key);

  const navigation: NavItem[] = passwordChangeRequired
    ? [
        {
          label: t('nav.changePassword'),
          href: `/t/${tenantCode}/change-password`,
          active: pathname === `/t/${tenantCode}/change-password`,
          icon: <KeyRound className="w-4 h-4" />,
        },
      ]
    : [
        {
          label: t('nav.overview'),
          href: `/t/${tenantCode}`,
          active: pathname === `/t/${tenantCode}`,
          icon: <BarChart3 className="w-4 h-4" />,
        },
        ...(hasFeature('system.auth') && hasPerm('staff.view')
          ? [
              {
                label: t('nav.staff'),
                href: `/t/${tenantCode}/staff`,
                active: pathname.startsWith(`/t/${tenantCode}/staff`),
                icon: <Users className="w-4 h-4" />,
              },
            ]
          : []),
        ...(hasFeature('system.auth') && hasPerm('settings.roles.manage')
          ? [
              {
                label: t('nav.roles'),
                href: `/t/${tenantCode}/roles`,
                active: pathname.startsWith(`/t/${tenantCode}/roles`),
                icon: <Shield className="w-4 h-4" />,
              },
            ]
          : []),
        ...(hasFeature('system.auth') && hasPerm('branch.manage')
          ? [
              {
                label: t('nav.branches'),
                href: `/t/${tenantCode}/branches`,
                active: pathname.startsWith(`/t/${tenantCode}/branches`),
                icon: <GitBranch className="w-4 h-4" />,
              },
            ]
          : []),
        ...(hasFeature('pos.devices') && hasPerm('pos.device.manage')
          ? [
              {
                label: t('nav.pos'),
                href: `/t/${tenantCode}/pos`,
                active: pathname.startsWith(`/t/${tenantCode}/pos`),
                icon: <Smartphone className="w-4 h-4" />,
              },
            ]
          : []),
        {
          label: t('nav.profile'),
          href: `/t/${tenantCode}/profile`,
          active: pathname.startsWith(`/t/${tenantCode}/profile`),
          icon: <UserCog className="w-4 h-4" />,
        },
      ];

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.href = '/login';
    }
  };

  return (
    <AppLayout
      user={user}
      navigation={navigation}
      brandTitle={user.tenantName || `Doanh nghiệp ${tenantCode}`}
      onLogout={handleLogout}
    >
      {children}
    </AppLayout>
  );
}
