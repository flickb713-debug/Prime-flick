import React from 'react';
import { Loader2, Menu, Moon, ShieldAlert, Sun } from 'lucide-react';
import { AboutPage } from './components/AboutPage';
import { AdminPage } from './components/AdminPage';
import { DiscordComingSoonModal } from './components/DiscordComingSoonModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GuildMemberOnboardingModal } from './components/GuildMemberOnboardingModal';
import { HomePage } from './components/HomePage';
import { LeaderboardPage } from './components/LeaderboardPage';
import { PlayerPage } from './components/PlayerPage';
import { PrimeFlickWideLogo } from './components/PrimeFlickLogo';
import { Sidebar } from './components/Sidebar';
import { SignOutConfirmModal } from './components/SignOutConfirmModal';
import { SiteFooter } from './components/SiteFooter';
import { GuildProvider, useGuild } from './context/GuildContext';

function PrimeFlickShell() {
  const {
    theme,
    toggleTheme,
    activePage,
    setActivePage,
    sidebarOpen,
    toggleSidebar,
    firestoreError,
    startupError,
    authError,
    siteConfig,
    isOwner,
    hasPanelAccess,
    signingIn,
    signInGoogle,
    user,
  } = useGuild();

  if (startupError) {
    return (
      <div className="min-h-screen w-full bg-[#212121] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#303030] border border-[#3A3A3A] p-6 space-y-4 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">PRIME FLICK Startup Notice</h1>
              <p className="text-xs text-[#A1A1AA]">Guild service initialization failed</p>
            </div>
          </div>
          <p className="text-sm text-zinc-200 leading-relaxed">{startupError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[42px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold tracking-wider uppercase cursor-pointer"
          >
            Reload PRIME FLICK
          </button>
        </div>
      </div>
    );
  }

  const isAdminView = activePage === 'admin';
  const showMaintenance = siteConfig.maintenanceMode && !isOwner && !hasPanelAccess && !isAdminView;

  return (
    <div
      style={{
        backgroundColor: theme === 'dark' ? siteConfig.theme.darkBgColor || '#212121' : undefined,
      }}
      className="min-h-screen w-full flex bg-white dark:bg-[#212121] text-zinc-900 dark:text-white overflow-x-hidden"
    >
      {!isAdminView && <Sidebar />}

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {!isAdminView && (
          <header className="sticky top-0 z-20 h-14 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white/95 dark:bg-[#212121]/95 backdrop-blur-sm border-b border-zinc-200 dark:border-[#3A3A3A]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Open navigation menu"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-[#A1A1AA] hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#303030] transition-colors cursor-pointer shrink-0 ${
                  sidebarOpen ? 'lg:hidden' : ''
                }`}
              >
                <Menu className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => setActivePage('home')}
                className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C] rounded-lg"
              >
                <PrimeFlickWideLogo
                  branding={siteConfig.branding}
                  accentColor={siteConfig.theme.accentColor}
                />
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle light or dark theme"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-600 dark:text-[#A1A1AA] hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#303030] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </header>
        )}

        <main
          className={
            isAdminView
              ? 'flex-1 w-full min-h-screen'
              : 'flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 flex flex-col'
          }
        >
          {authError && !isAdminView && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/40 px-4 py-3 text-sm text-[#DC143C] dark:text-red-300"
            >
              {authError}
            </div>
          )}

          {firestoreError && !isAdminView && (
            <div
              role="alert"
              className="mb-5 rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/40 px-4 py-3 text-sm text-[#DC143C] dark:text-red-300"
            >
              Firestore Notice: {firestoreError}
            </div>
          )}

          {showMaintenance ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <div className="max-w-md w-full rounded-2xl bg-[#171717] border border-[#3A3A3A] p-8 text-center space-y-5 shadow-2xl">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
                  <ShieldAlert className="w-7 h-7" />
                </div>
                <div className="space-y-2">
                  <h1 className="text-xl font-bold text-white">Scheduled Maintenance</h1>
                  <p className="text-sm text-[#A1A1AA] leading-relaxed">
                    {siteConfig.maintenanceMessage}
                  </p>
                </div>
                {!user && (
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={signInGoogle}
                    className="min-h-[42px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{signingIn ? 'Signing In...' : 'Staff / Owner Google Sign-In'}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className={isAdminView ? 'min-h-screen' : 'flex-1'}>
              {activePage === 'home' && <HomePage />}
              {activePage === 'player' && <PlayerPage />}
              {activePage === 'leaderboard' && <LeaderboardPage />}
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
      </GuildProvider>
    </ErrorBoundary>
  );
}
