import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
  UserCheck,
} from 'lucide-react';
import { AboutPage } from './components/AboutPage';
import { AccountPage } from './components/AccountPage';
import { AdminPage } from './components/AdminPage';
import { DiscordComingSoonModal } from './components/DiscordComingSoonModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GroupChatPage } from './components/GroupChatPage';
import { GuildMemberOnboardingModal } from './components/GuildMemberOnboardingModal';
import { HomePage } from './components/HomePage';
import { LeaderboardPage } from './components/LeaderboardPage';
import { MyReportsPage } from './components/MyReportsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PendingVerificationScreen } from './components/PendingVerificationScreen';
import { PlayerIdSetupScreen } from './components/PlayerIdSetupScreen';
import { PlayerPage } from './components/PlayerPage';
import { PrimeFlickEmblem, PrimeFlickWideLogo } from './components/PrimeFlickLogo';
import { ReportCenterPage } from './components/ReportCenterPage';
import { SettingsPage } from './components/SettingsPage';
import { Sidebar } from './components/Sidebar';
import { SignOutConfirmModal } from './components/SignOutConfirmModal';
import { SiteFooter } from './components/SiteFooter';
import { SplashScreenOverlay } from './components/SplashScreenOverlay';
import { WelcomeScreen } from './components/WelcomeScreen';
import { GuildProvider, useGuild } from './context/GuildContext';
import { useAndroidBackNavigation } from './hooks/useAndroidBackNavigation';
import { resolvePublicAssetUrl } from './lib/apiConfig';

function PrimeFlickShell() {
  const {
    theme,
    toggleTheme,
    activePage,
    setActivePage,
    navigateBack,
    sidebarOpen,
    setSidebarOpen,
    toggleSidebar,
    discordModalOpen,
    closeDiscordModal,
    onboardingModalOpen,
    setOnboardingModalOpen,
    signOutConfirmOpen,
    cancelSignOut,
    firestoreError,
    startupError,
    authError,
    siteConfig,
    isOwner,
    hasPanelAccess,
    signingIn,
    signInGoogle,
    requestSignOut,
    user,
    authReady,
    userProfile,
    verifiedMember,
    activeApplication,
    membersLoaded,
    userProfileLoaded,
    ownerBypassedOnboarding,
  } = useGuild();

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [headerAvatarFailed, setHeaderAvatarFailed] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useAndroidBackNavigation(() => {
    if (signOutConfirmOpen) {
      cancelSignOut();
      return true;
    }
    if (discordModalOpen) {
      closeDiscordModal();
      return true;
    }
    if (onboardingModalOpen) {
      setOnboardingModalOpen(false);
      return true;
    }
    if (profileMenuOpen) {
      setProfileMenuOpen(false);
      return true;
    }
    if (sidebarOpen && typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
      return true;
    }
    if (user || activePage === 'admin') {
      return navigateBack();
    }
    return false;
  });

  const activeAvatarRaw =
    verifiedMember?.avatarUrl ||
    userProfile?.freeFireProfile?.avatarUrl ||
    userProfile?.photoURL ||
    null;
  const headerAvatarUrl = activeAvatarRaw ? resolvePublicAssetUrl(activeAvatarRaw) : null;
  const headerIgn =
    verifiedMember?.ign ||
    userProfile?.freeFireProfile?.ign ||
    user?.displayName ||
    'PRIME FLICK Player';
  const headerUid = verifiedMember?.uid || userProfile?.freeFireProfile?.uid || null;
  const headerVerified = Boolean(verifiedMember);

  useEffect(() => {
    setHeaderAvatarFailed(false);
  }, [headerAvatarUrl]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenuOpen]);

  const appReady = authReady && (!user || !user.emailVerified || (membersLoaded && userProfileLoaded));
  const introOverlay = (
    <SplashScreenOverlay ready={appReady} logoUrl={siteConfig.branding.logoUrl || null} />
  );

  if (startupError) {
    return (
      <>
        {introOverlay}
        <div className="min-h-screen w-full bg-[#07070A] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#121218] border border-white/[0.1] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight">PRIME FLICK Startup Notice</h1>
                <p className="text-xs text-zinc-400">Guild service initialization failed</p>
              </div>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">{startupError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold tracking-wider uppercase cursor-pointer"
            >
              Reload PRIME FLICK
            </button>
          </div>
        </div>
      </>
    );
  }

  // While Firebase initializes (<2s), keep only the unified intro overlay visible
  if (!appReady) {
    return (
      <>
        {introOverlay}
        <div className="min-h-screen w-full bg-[#000000]" aria-busy="true" />
      </>
    );
  }

  // Step 1: Welcome Screen (unauthenticated visitors)
  if (!user) {
    return (
      <>
        {introOverlay}
        <WelcomeScreen />
        <SignOutConfirmModal />
      </>
    );
  }

  // Guard: Unverified email on Google/Firebase account
  if (!user.emailVerified) {
    return (
      <>
        {introOverlay}
        <div className="min-h-screen w-full bg-[#07070A] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#121218] border border-[#DC143C]/45 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold">Email Verification Required</h1>
                <p className="text-xs text-zinc-400">{user.email || 'Signed-in account'}</p>
              </div>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Your Google account must have a verified email address to access PRIME FLICK. Please
              verify your email or sign in with another Google account.
            </p>
            <button
              type="button"
              onClick={requestSignOut}
              className="min-h-[44px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
          <SignOutConfirmModal />
        </div>
      </>
    );
  }

  // Guard: Disabled user account
  if (userProfile?.disabled && !isOwner) {
    return (
      <>
        {introOverlay}
        <div className="min-h-screen w-full bg-[#07070A] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#121218] border border-[#DC143C]/45 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold">Account Access Disabled</h1>
                <p className="text-xs text-zinc-400">{user.email}</p>
              </div>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">
              {authError || 'Your access to PRIME FLICK has been disabled by the Guild Owner.'}
            </p>
            <button
              type="button"
              onClick={requestSignOut}
              className="min-h-[44px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
          <SignOutConfirmModal />
        </div>
      </>
    );
  }

  // Step 2 & 3: Free Fire Profile Screenshot Onboarding
  const staffBypass = (isOwner || hasPanelAccess) && ownerBypassedOnboarding;
  const hasCompletedOnboarding = Boolean(
    verifiedMember || userProfile?.freeFireProfile?.onboardingCompleted
  );
  if (!hasCompletedOnboarding && !staffBypass) {
    if (activeApplication) {
      return (
        <>
          {introOverlay}
          <PendingVerificationScreen />
          <SignOutConfirmModal />
        </>
      );
    }
    return (
      <>
        {introOverlay}
        <PlayerIdSetupScreen />
        <SignOutConfirmModal />
      </>
    );
  }

  const isAdminView = activePage === 'admin';
  const showMaintenance = siteConfig.maintenanceMode && !isOwner && !hasPanelAccess && !isAdminView;
  const customDarkBg =
    siteConfig.theme.darkBgColor && siteConfig.theme.darkBgColor !== '#212121'
      ? siteConfig.theme.darkBgColor
      : '#09090D';

  return (
    <div
      style={{
        backgroundColor: theme === 'dark' ? customDarkBg : undefined,
      }}
      className="min-h-screen w-full flex bg-slate-50 dark:bg-[#09090D] text-zinc-950 dark:text-white overflow-x-hidden"
    >
      {introOverlay}
      {!isAdminView && <Sidebar />}

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {!isAdminView && (
          <header className="sticky top-0 z-20 pf-safe-top bg-white/90 dark:bg-[#09090D]/90 backdrop-blur-md border-b border-zinc-200/90 dark:border-white/[0.07]">
            <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 max-w-6xl mx-auto w-full">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Open navigation menu"
                  className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0 ${
                    sidebarOpen ? 'lg:hidden' : ''
                  }`}
                >
                  <Menu className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setActivePage('home')}
                  className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C] rounded-lg min-w-0 truncate"
                >
                  <PrimeFlickWideLogo
                    branding={siteConfig.branding}
                    accentColor={siteConfig.theme.accentColor}
                  />
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle light or dark theme"
                  className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>

                {user && (
                  <div ref={profileMenuRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setProfileMenuOpen((prev) => !prev)}
                      aria-expanded={profileMenuOpen}
                      aria-haspopup="menu"
                      aria-label="Open player profile menu"
                      className="min-h-[42px] pl-1.5 pr-2 sm:pr-3 rounded-xl bg-zinc-100 dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.09] hover:border-[#DC143C]/60 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      {headerAvatarUrl && !headerAvatarFailed ? (
                        <img
                          src={headerAvatarUrl}
                          alt={`${headerIgn} avatar`}
                          referrerPolicy="no-referrer"
                          onError={() => setHeaderAvatarFailed(true)}
                          className="w-7 h-7 aspect-square rounded-lg object-contain object-center border border-[#DC143C]/50 bg-black p-0.5 shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-7 aspect-square rounded-lg bg-zinc-200 dark:bg-[#1A1A22] border border-zinc-300 dark:border-white/10 flex items-center justify-center p-1 shrink-0">
                          <PrimeFlickEmblem
                            size={18}
                            customUrl={siteConfig.branding.logoUrl || null}
                          />
                        </div>
                      )}
                      <span className="hidden sm:inline max-w-[120px] truncate text-xs font-semibold text-zinc-900 dark:text-white">
                        {headerIgn}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 transition-transform duration-150 ${
                          profileMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {profileMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Player Profile Menu"
                        className="absolute right-0 mt-2 w-64 rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] shadow-2xl p-2 text-zinc-950 dark:text-white z-40 pf-modal-enter"
                      >
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.06] flex items-center gap-3">
                          {headerAvatarUrl && !headerAvatarFailed ? (
                            <img
                              src={headerAvatarUrl}
                              alt={`${headerIgn} profile icon`}
                              referrerPolicy="no-referrer"
                              onError={() => setHeaderAvatarFailed(true)}
                              className="w-10 h-10 aspect-square rounded-xl object-contain object-center border border-[#DC143C]/60 bg-black p-0.5 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 aspect-square rounded-xl bg-zinc-200 dark:bg-[#1A1A22] border border-zinc-300 dark:border-white/10 flex items-center justify-center p-1.5 shrink-0">
                              <PrimeFlickEmblem
                                size={26}
                                customUrl={siteConfig.branding.logoUrl || null}
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                              {headerIgn}
                            </div>
                            {headerUid && (
                              <div className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate">
                                UID {headerUid}
                              </div>
                            )}
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium">
                              {headerVerified ? (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Verified Member</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
                                  <Clock className="w-3 h-3" />
                                  <span>Pending Verification</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-1.5 space-y-0.5">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setActivePage('account');
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <User className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>Account &amp; Edit Media</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setActivePage('player');
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <UserCheck className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>Players Directory</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setOnboardingModalOpen(true);
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <ShieldCheck className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>Profile &amp; Verification</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setActivePage('my_reports');
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <ShieldAlert className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>My Reports &amp; Feedback</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              setActivePage('settings');
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <Settings className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>Settings &amp; Storage</span>
                          </button>

                          <div className="my-1 border-t border-zinc-200 dark:border-white/[0.07]" />

                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              requestSignOut();
                            }}
                            className="w-full min-h-[42px] px-3 rounded-xl hover:bg-[#DC143C]/12 text-left text-xs font-medium text-[#DC143C] dark:text-red-300 flex items-center gap-2.5 cursor-pointer transition-colors"
                          >
                            <LogOut className="w-4 h-4 text-[#DC143C] shrink-0" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        <main
          className={
            isAdminView
              ? 'flex-1 w-full min-h-screen'
              : 'flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 flex flex-col'
          }
        >
          {authError && !isAdminView && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/35 px-4 py-3 text-sm text-[#DC143C] dark:text-red-300"
            >
              {authError}
            </div>
          )}

          {firestoreError && !isAdminView && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/35 px-4 py-3 text-sm text-[#DC143C] dark:text-red-300"
            >
              Firestore Notice: {firestoreError}
            </div>
          )}

          {showMaintenance ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-8 text-center space-y-5 shadow-2xl">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
                  <ShieldAlert className="w-7 h-7" />
                </div>
                <div className="space-y-2">
                  <h1 className="text-xl font-bold text-zinc-950 dark:text-white">
                    Scheduled Maintenance
                  </h1>
                  <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {siteConfig.maintenanceMessage}
                  </p>
                </div>
                {!user && (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={signInGoogle}
                    className="min-h-[44px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{signingIn ? 'Signing In...' : 'Staff / Owner Google Sign-In'}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div key={activePage} className={isAdminView ? 'min-h-screen' : 'flex-1 pf-page-enter'}>
              {activePage === 'home' && <HomePage />}
              {activePage === 'player' && <PlayerPage />}
              {activePage === 'leaderboard' && <LeaderboardPage />}
              {activePage === 'chat' && <GroupChatPage />}
              {activePage === 'report' && <ReportCenterPage />}
              {activePage === 'my_reports' && <MyReportsPage />}
              {activePage === 'account' && <AccountPage />}
              {activePage === 'settings' && <SettingsPage />}
              {activePage === 'about' && <AboutPage />}
              {activePage === 'admin' && <AdminPage />}
            </div>
          )}

          {!isAdminView && !showMaintenance && <SiteFooter />}
        </main>
      </div>

      <DiscordComingSoonModal />
      <GuildMemberOnboardingModal />
      <SignOutConfirmModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GuildProvider>
        <PrimeFlickShell />
        <OfflineIndicator />
      </GuildProvider>
    </ErrorBoundary>
  );
}
