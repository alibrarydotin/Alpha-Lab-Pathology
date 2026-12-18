/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { AppStateProvider, useAppState } from './contexts/AppStateContext';
import { I18nProvider } from './lib/i18n';
import { PublicWebsite } from './modules/public/PublicWebsite';
import { UnifiedLoginView } from './modules/auth/UnifiedLoginView';
import { PortalShell } from './components/layout/PortalShell';

function AuthenticatedOrPublicView() {
  const { authReady, currentUser } = useAppState();
  const [mode, setMode] = useState<'public' | 'login' | 'portal'>('public');
  const [loginTrack, setLoginTrack] = useState<'SUPER_ADMIN' | 'CENTRAL_ADMIN' | 'STAFF' | 'PATIENT' | 'DOCTOR' | undefined>(undefined);

  useEffect(() => {
    if (currentUser && mode === 'login') {
      setMode('portal');
    } else if (!currentUser && mode === 'portal') {
      setMode('public');
    }
  }, [currentUser, mode]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-xs font-medium text-slate-600">
          Initializing ALPHA LAB PATHOLOGY Clinical Workspace...
        </div>
      </div>
    );
  }

  if (currentUser && mode === 'portal') {
    return <PortalShell onSwitchToPublic={() => setMode('public')} />;
  }

  if (mode === 'login') {
    return <UnifiedLoginView initialTrack={loginTrack} onBack={() => setMode('public')} />;
  }

  return (
    <PublicWebsite
      onOpenLogin={(track) => {
        setLoginTrack(track);
        if (currentUser) {
          setMode('portal');
        } else {
          setMode('login');
        }
      }}
    />
  );
}

export default function App() {
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const handler = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  return (
    <ErrorBoundary>
      <I18nProvider>
        <AppStateProvider>
          {gmpQuotaExceeded && (
            <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-amber-950 hover:text-amber-800"
                >
                  maps developer site
                </a>{' '}
                for instructions to update your account.
              </span>
            </div>
          )}
          <AuthenticatedOrPublicView />
        </AppStateProvider>
      </I18nProvider>
    </ErrorBoundary>
  );
}
