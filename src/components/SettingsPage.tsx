import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  HardDrive,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  User,
  WifiOff,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { getApiBaseUrl } from '../lib/apiConfig';
import { firebaseConfig } from '../lib/firebase';
import { isNativeApp } from '../lib/nativePlatform';
import {
  checkStorageConnectionDetailed,
  type StorageBucketHealth,
  type StorageConnectionStatus,
} from '../lib/storageUtils';

function StorageStatusBadge({ status }: { status: StorageConnectionStatus | 'checking' }) {
  if (status === 'checking') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-500/12 border border-zinc-500/25 text-[11px] font-mono-tabular font-bold text-zinc-600 dark:text-zinc-300 shrink-0">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>CHECKING</span>
      </span>
    );
  }
  if (status === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>CONNECTED</span>
      </span>
    );
  }
  if (status === 'not_activated') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/12 border border-red-500/35 text-[11px] font-mono-tabular font-bold text-red-700 dark:text-red-400 shrink-0">
        <XCircle className="w-3.5 h-3.5" />
        <span>NOT ACTIVATED</span>
      </span>
    );
  }
  if (status === 'permission_error') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[11px] font-mono-tabular font-bold text-amber-700 dark:text-amber-300 shrink-0">
        <ShieldAlert className="w-3.5 h-3.5" />
        <span>PERMISSION ERROR</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-500/12 border border-orange-500/35 text-[11px] font-mono-tabular font-bold text-orange-700 dark:text-orange-300 shrink-0">
      <WifiOff className="w-3.5 h-3.5" />
      <span>NETWORK ERROR</span>
    </span>
  );
}

export function SettingsPage() {
  const {
    user,
    signingIn,
    signInGoogle,
    requestSignOut,
    isOwner,
    roleLabel,
    verifiedMember,
    userProfile,
    guildSettings,
    firestoreConnected,
    firestoreError,
    theme,
    setTheme,
    setActivePage,
    siteConfig,
  } = useGuild();

  const accent = siteConfig.theme.accentColor || '#DC143C';
  const [storageHealth, setStorageHealth] = useState<StorageBucketHealth | null>(null);
  const [checkingStorage, setCheckingStorage] = useState(true);

  const runStorageCheck = useCallback(async (forceRefresh = true) => {
    setCheckingStorage(true);
    try {
      const result = await checkStorageConnectionDetailed(forceRefresh);
      setStorageHealth(result);
    } finally {
      setCheckingStorage(false);
    }
  }, []);

  useEffect(() => {
    void runStorageCheck(true);
  }, [runStorageCheck]);

  const ffProfile = userProfile?.freeFireProfile ?? null;
  const displayIgn =
    verifiedMember?.ign || ffProfile?.ign || user?.displayName || user?.email?.split('@')[0] || 'Guest';
  const displayUid = verifiedMember?.uid || ffProfile?.uid || 'Not linked';
  const currentRoleText = verifiedMember
    ? isOwner
      ? `Owner · ${verifiedMember.role}`
      : `${roleLabel} · ${verifiedMember.role}`
    : isOwner
      ? 'Owner'
      : user
        ? roleLabel
        : 'Visitor';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-zinc-950 dark:text-white">
            Settings &amp; Diagnostics
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Account overview, live Supabase Storage &amp; Firestore health, appearance theme, and upload diagnostics.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runStorageCheck(true)}
          disabled={checkingStorage}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-950 dark:text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 shrink-0 whitespace-nowrap shadow-sm"
        >
          <RefreshCw className={`w-4 h-4 text-[#DC143C] ${checkingStorage ? 'animate-spin' : ''}`} />
          <span>{checkingStorage ? 'Checking Services...' : 'Re-check Connection'}</span>
        </button>
      </div>

      {/* Appearance & Session Preferences */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 flex items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
              Appearance Theme
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Switch between signature Obsidian Dark and Light appearance.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                theme === 'dark'
                  ? 'bg-[#DC143C] text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                theme === 'light'
                  ? 'bg-[#DC143C] text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 flex items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
              Session &amp; Security
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {user
                ? `Signed in as ${user.email || displayIgn}`
                : 'Sign in with Google to access member tools.'}
            </p>
          </div>

          {user ? (
            <button
              type="button"
              onClick={requestSignOut}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/35 hover:bg-red-500/20 text-xs font-semibold text-red-600 dark:text-red-300 inline-flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={signInGoogle}
              style={{ backgroundColor: accent }}
              className="min-h-[44px] px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-60 whitespace-nowrap"
            >
              {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
              <span>{signingIn ? 'Signing in...' : 'Google Sign-In'}</span>
            </button>
          )}
        </section>
      </div>

      {/* Live Storage & Firestore Connection Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 space-y-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#DC143C]/12 border border-[#DC143C]/30 flex items-center justify-center text-[#DC143C] shrink-0">
                <HardDrive className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                  Supabase Storage Status
                </h2>
                <p className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate">
                  Provider: Supabase · Bucket: {storageHealth?.bucket || 'prime-flick-media'}
                </p>
              </div>
            </div>

            <StorageStatusBadge
              status={checkingStorage ? 'checking' : storageHealth?.status || 'network_error'}
            />
          </div>

          {storageHealth && (
            <div className="text-xs space-y-2.5">
              {storageHealth.status === 'connected' ? (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-emerald-700 dark:text-emerald-300 leading-relaxed">
                  Supabase Storage bucket is active and reachable via the verified backend. Image &amp; video uploads for Chat, Reports, Feedback, and Profile Logo/Banner are ready.
                </div>
              ) : storageHealth.status === 'not_activated' ? (
                <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3.5 space-y-2 text-red-700 dark:text-red-200">
                  <div className="flex items-start gap-2 font-semibold text-red-700 dark:text-red-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {storageHealth.reason ||
                        `Supabase Storage bucket "${storageHealth.bucket}" is not configured or activated on the backend.`}
                    </span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-700 dark:text-zinc-300 pl-0.5">
                    <li>Create a free-tier project in Supabase Dashboard (Storage enabled, no billing card required).</li>
                    <li>
                      Set server-only environment variables in EthioDeploy:{' '}
                      <code className="font-mono-tabular">SUPABASE_URL</code>,{' '}
                      <code className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</code>, and{' '}
                      <code className="font-mono-tabular">SUPABASE_STORAGE_BUCKET</code>.
                    </li>
                    <li>Redeploy your EthioDeploy backend and tap <strong>Re-check Connection</strong> above.</li>
                  </ol>
                </div>
              ) : storageHealth.status === 'permission_error' ? (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2 text-amber-800 dark:text-amber-200">
                  <div className="flex items-start gap-2 font-semibold text-amber-800 dark:text-amber-300">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {storageHealth.reason ||
                        'Supabase Storage rejected backend credentials (HTTP 403).'}
                    </span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-700 dark:text-zinc-300 pl-0.5">
                    <li>
                      Open Supabase Dashboard → <strong>Project Settings → API Keys</strong> and copy the{' '}
                      <strong>Secret key</strong> (<code className="font-mono-tabular">sb_secret_...</code>) or Legacy{' '}
                      <strong>service_role</strong> key — never the Publishable/
                      <code className="font-mono-tabular">anon</code> key.
                    </li>
                    <li>
                      In Supabase Dashboard → <strong>Storage</strong>, create a <strong>Public</strong> lowercase bucket
                      (for example <code className="font-mono-tabular">prime-flick</code> or{' '}
                      <code className="font-mono-tabular">prime-flick-media</code>).
                    </li>
                    <li>
                      Update <code className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</code> and{' '}
                      <code className="font-mono-tabular">SUPABASE_STORAGE_BUCKET</code> in EthioDeploy, redeploy, and tap{' '}
                      <strong>Re-check Connection</strong>.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-amber-800 dark:text-amber-200">
                  {storageHealth.reason ||
                    'Storage check failed. Verify backend reachability, Supabase credentials, and network connectivity.'}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 pt-1">
                <span>HTTP Code: {storageHealth.statusCode !== null ? storageHealth.statusCode : 'N/A'}</span>
                <span>Checked: {new Date(storageHealth.checkedAt).toLocaleTimeString()}</span>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 space-y-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#DC143C]/12 border border-[#DC143C]/30 flex items-center justify-center text-[#DC143C] shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                  Firebase / Firestore Status
                </h2>
                <p className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate">
                  Project: {firebaseConfig.projectId}
                </p>
              </div>
            </div>

            {firestoreConnected === null ? (
              <StorageStatusBadge status="checking" />
            ) : firestoreConnected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>CONNECTED</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/12 border border-red-500/35 text-[11px] font-mono-tabular font-bold text-red-700 dark:text-red-400 shrink-0">
                <XCircle className="w-3.5 h-3.5" />
                <span>OFFLINE</span>
              </span>
            )}
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Firestore Database ID</span>
              <span className="font-mono-tabular text-zinc-900 dark:text-zinc-200 truncate max-w-[220px]">
                {firebaseConfig.firestoreDatabaseId || '(default)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Google Authentication</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-200">
                {user?.emailVerified ? 'Verified Session' : user ? 'Email Unverified' : 'Signed Out'}
              </span>
            </div>
          </div>

          {firestoreError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-600 dark:text-red-300">
              {firestoreError}
            </div>
          )}
        </section>
      </div>

      {/* Account Information & App Information */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 shrink-0" style={{ color: accent }} />
              <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
                Account Information
              </h2>
            </div>
            {user && (
              <button
                type="button"
                onClick={() => setActivePage('account')}
                className="text-xs font-semibold text-[#DC143C] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Account</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Free Fire Username</span>
              <span className="font-semibold text-zinc-950 dark:text-white">{displayIgn}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Free Fire UID</span>
              <span className="font-mono-tabular font-semibold text-zinc-950 dark:text-white">
                {displayUid}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Role</span>
              <span className="font-semibold text-zinc-950 dark:text-white">{currentRoleText}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Google Email</span>
              <span className="text-zinc-900 dark:text-zinc-200 truncate max-w-[210px]">
                {user?.email || 'Not signed in'}
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
              App Information
            </h2>
          </div>

          <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Application</span>
              <span className="font-semibold text-zinc-950 dark:text-white">
                {siteConfig.branding.brandTitle || 'PRIME FLICK'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Official Guild ID</span>
              <span className="font-mono-tabular font-semibold text-zinc-950 dark:text-white">
                {guildSettings.guildId || '3107533949'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Region / Game</span>
              <span className="text-zinc-900 dark:text-zinc-200">
                {guildSettings.region} · {guildSettings.game}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Platform Runtime</span>
              <span className="font-mono-tabular text-zinc-900 dark:text-zinc-200">
                {isNativeApp() ? 'Android APK (Capacitor)' : 'Web / PWA'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-zinc-500 dark:text-zinc-400">Backend API</span>
              <span className="font-mono-tabular text-zinc-900 dark:text-zinc-200 truncate max-w-[210px]">
                {getApiBaseUrl() || 'Same-Origin'}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Upload Troubleshooting */}
      <section className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 space-y-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 shrink-0" style={{ color: accent }} />
          <h2 className="font-display text-sm font-bold text-zinc-950 dark:text-white">
            Upload Troubleshooting Guide
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-3.5 space-y-1">
            <div className="font-bold text-zinc-950 dark:text-white">1. Storage Not Configured</div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Occurs when <code className="font-mono-tabular">SUPABASE_URL</code> or{' '}
              <code className="font-mono-tabular">SUPABASE_SERVICE_ROLE_KEY</code> is missing from EthioDeploy backend env vars, or the bucket has not been created yet.
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-3.5 space-y-1">
            <div className="font-bold text-zinc-950 dark:text-white">2. Auth &amp; Permission Denied</div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Every upload verifies your Google Sign-In Firebase ID token on the backend. Staff/site asset uploads also verify your Firestore role permissions.
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-3.5 space-y-1">
            <div className="font-bold text-zinc-950 dark:text-white">3. Supported File Limits</div>
            <p className="text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Profile Logo/Banner: JPG, PNG, WEBP up to 5 MB. Chat, Reports &amp; Feedback: Photos up to 4 MB, Videos (MP4, WEBM, MOV) up to 15 MB.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
