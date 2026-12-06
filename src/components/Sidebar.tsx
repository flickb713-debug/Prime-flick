import React, { useEffect, useState } from 'react';
import {
  ClipboardList,
  Disc,
  FileWarning,
  Home,
  Info,
  Loader2,
  LogIn,
  LogOut,
  MessageCircle,
  MessageSquare,
  Moon,
  PanelLeftClose,
  Settings,
  ShieldCheck,
  Sun,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import { PRIME_FLICK_WHATSAPP_URL } from '../lib/guildService';
import { isNativeApp, openExternalUrl } from '../lib/nativePlatform';
import type { NavPage, SiteConfig } from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';
import { PWAInstallButton } from './PWAInstallButton';

const NAV_ICONS: Record<'home' | 'player' | 'leaderboard' | 'chat' | 'report' | 'about', React.ComponentType<{ className?: string }>> = {
  home: Home,
  player: Users,
  leaderboard: Trophy,
  chat: MessageSquare,
  report: FileWarning,
  about: Info,
};

interface SidebarProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
  embeddedPreview?: boolean;
  activePreviewPage?: NavPage;
  onNavigatePreview?: (page: NavPage) => void;
}

export function Sidebar({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
  embeddedPreview = false,
  activePreviewPage,
  onNavigatePreview,
}: SidebarProps) {
  const {
    theme,
    toggleTheme,
    activePage,
    setActivePage,
    sidebarOpen,
    setSidebarOpen,
    openDiscordModal,
    setOnboardingModalOpen,
    user,
    signingIn,
    isOwner,
    hasPanelAccess,
    roleLabel,
    myMemberRequests,
    verifiedMember,
    userProfile,
    signInGoogle,
    requestSignOut,
    siteConfig: liveConfig,
    unreadNotificationsCount,
  } = useGuild();

  const config = previewConfig || liveConfig;
  const currentActivePage = activePreviewPage ?? activePage;
  const accent = config.theme.accentColor || '#DC143C';
  const latestMyRequest = myMemberRequests[0] || null;
  const [sidebarAvatarFailed, setSidebarAvatarFailed] = useState(false);

  const playerAvatarRaw =
    verifiedMember?.avatarUrl ||
    userProfile?.freeFireProfile?.avatarUrl ||
    userProfile?.photoURL ||
    null;
  const playerAvatarSrc = playerAvatarRaw ? resolvePublicAssetUrl(playerAvatarRaw) : null;
  const playerDisplayName =
    verifiedMember?.ign ||
    userProfile?.freeFireProfile?.ign ||
    user?.displayName ||
    user?.email ||
    'Signed In';
  const verificationSubLabel = verifiedMember
    ? isOwner
      ? 'Guild Owner · Verified'
      : `Verified · ${roleLabel}`
    : userProfile?.freeFireProfile
      ? 'Pending Verification'
      : isOwner
        ? 'Guild Owner'
        : roleLabel;

  useEffect(() => {
    setSidebarAvatarFailed(false);
  }, [playerAvatarSrc]);

  const navigate = (page: NavPage) => {
    if (embeddedPreview && onNavigatePreview) {
      onNavigatePreview(page);
      return;
    }
    setActivePage(page);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const navItemClass = (isActive: boolean) =>
    `w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors duration-150 cursor-pointer text-left ${
      isActive
        ? 'bg-zinc-200/80 dark:bg-[#303030] text-zinc-900 dark:text-white'
        : 'text-zinc-600 dark:text-[#A1A1AA] hover:bg-zinc-200/50 dark:hover:bg-[#212121] hover:text-zinc-900 dark:hover:text-white'
    }`;

  const communitySection = config.sections.find((s) => s.type === 'community')?.community;
  const whatsappUrl = communitySection?.whatsappUrl || PRIME_FLICK_WHATSAPP_URL;

  const navContent = (
    <div
      className="w-[268px] h-full flex flex-col justify-between p-3"
      style={embeddedPreview ? { width: 224 } : undefined}
    >
      <div>
        <div
          onClick={
            editorActive
              ? (e) => {
                  e.stopPropagation();
                  onSelectEditorTarget?.('branding');
                }
              : undefined
          }
          className={`flex items-center justify-between px-2 py-2 mb-3 rounded-xl ${
            editorActive ? 'cursor-pointer hover:ring-2 hover:ring-[#DC143C]/60' : ''
          } ${editorActive && selectedTargetId === 'branding' ? 'ring-2 ring-[#DC143C]' : ''}`}
        >
          <button
            type="button"
            onClick={(e) => {
              if (editorActive) {
                e.stopPropagation();
                onSelectEditorTarget?.('branding');
                return;
              }
              navigate('home');
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C] rounded-lg"
          >
            <PrimeFlickEmblem size={28} customUrl={config.branding.logoUrl || null} />
            <span className="font-display font-bold tracking-[0.12em] text-sm text-zinc-900 dark:text-white whitespace-nowrap">
              {config.branding.brandTitle}
            </span>
          </button>

          {!embeddedPreview && (
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-[#A1A1AA] hover:bg-zinc-200/70 dark:hover:bg-[#303030] hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4 lg:hidden" />
              <PanelLeftClose className="w-4 h-4 hidden lg:block" />
            </button>
          )}
        </div>

        {/* Navigation Links (Configured via Visual Site Editor) */}
        <nav
          onClick={
            editorActive
              ? (e) => {
                  e.stopPropagation();
                  onSelectEditorTarget?.('navigation');
                }
              : undefined
          }
          className={`space-y-1 rounded-xl p-0.5 ${
            editorActive ? 'hover:ring-2 hover:ring-[#DC143C]/60' : ''
          } ${editorActive && selectedTargetId === 'navigation' ? 'ring-2 ring-[#DC143C]' : ''}`}
        >
          {config.navigation
            .filter((item) => item.visible || editorActive)
            .map((item) => {
              const Icon = NAV_ICONS[item.id] || Home;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(e) => {
                    if (editorActive) {
                      e.stopPropagation();
                      onSelectEditorTarget?.('navigation');
                    }
                    navigate(item.id);
                  }}
                  className={`${navItemClass(currentActivePage === item.id)} justify-between ${
                    !item.visible && editorActive ? 'opacity-45' : ''
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap truncate">{item.label}</span>
                  </span>
                  {item.id === 'chat' && !embeddedPreview && unreadNotificationsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#DC143C] text-white text-[10px] font-bold font-mono-tabular shrink-0">
                      {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                    </span>
                  )}
                </button>
              );
            })}

          <div className="my-2 border-t border-zinc-200 dark:border-[#3A3A3A]" />

          <a
            href={whatsappUrl}
            target={editorActive ? undefined : '_blank'}
            rel="noopener noreferrer"
            onClick={(e) => {
              if (editorActive) {
                e.preventDefault();
                e.stopPropagation();
                onSelectEditorTarget?.('navigation');
                return;
              }
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setSidebarOpen(false);
              }
              if (isNativeApp()) {
                e.preventDefault();
                void openExternalUrl(whatsappUrl);
              }
            }}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-[#303030] transition-colors duration-150"
          >
            <MessageCircle className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span className="whitespace-nowrap">Join WhatsApp</span>
          </a>

          <button
            type="button"
            onClick={() => {
              if (editorActive) {
                onSelectEditorTarget?.('navigation');
                return;
              }
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setSidebarOpen(false);
              }
              openDiscordModal();
            }}
            className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium text-zinc-600 dark:text-[#A1A1AA] hover:bg-zinc-200/60 dark:hover:bg-[#303030] hover:text-zinc-900 dark:hover:text-white transition-colors duration-150 cursor-pointer text-left"
          >
            <span className="flex items-center gap-3 whitespace-nowrap">
              <Disc className="w-4 h-4 shrink-0" />
              <span>Join Discord</span>
            </span>
            <span className="text-[10px] font-mono-tabular text-zinc-400 dark:text-[#A1A1AA] shrink-0">
              Coming Soon
            </span>
          </button>
        </nav>
      </div>

      <div className="pt-3 border-t border-zinc-200 dark:border-[#3A3A3A] space-y-1.5">
        {!embeddedPreview && (
          <PWAInstallButton
            variant="sidebar"
            onActionTaken={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setSidebarOpen(false);
              }
            }}
          />
        )}

        {!embeddedPreview && (
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between text-xs font-medium text-zinc-600 dark:text-[#A1A1AA] hover:bg-zinc-200/60 dark:hover:bg-[#303030] hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === 'dark' ? 'Light Appearance' : 'Dark Appearance'}</span>
            </span>
          </button>
        )}

        {user && !embeddedPreview && (
          <button
            type="button"
            onClick={() => navigate('my_reports')}
            className={navItemClass(currentActivePage === 'my_reports')}
          >
            <FileWarning className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span className="whitespace-nowrap">My Reports</span>
          </button>
        )}

        {user && !embeddedPreview && (
          <button
            type="button"
            onClick={() => navigate('account')}
            className={navItemClass(currentActivePage === 'account')}
          >
            <User className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span className="whitespace-nowrap">Account</span>
          </button>
        )}

        {!embeddedPreview && (
          <button
            type="button"
            onClick={() => navigate('settings')}
            className={navItemClass(currentActivePage === 'settings')}
          >
            <Settings className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span className="whitespace-nowrap">Settings</span>
          </button>
        )}

        {user && !embeddedPreview && !isOwner && (
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setSidebarOpen(false);
              }
              setOnboardingModalOpen(true);
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs font-medium text-zinc-600 dark:text-[#A1A1AA] hover:bg-zinc-200/60 dark:hover:bg-[#303030] hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer text-left"
          >
            <span className="flex items-center gap-2.5 truncate">
              <ClipboardList className="w-4 h-4 shrink-0" style={{ color: accent }} />
              <span className="truncate">
                {latestMyRequest ? 'My Application' : 'Verify Membership'}
              </span>
            </span>
            {latestMyRequest && (
              <span className="px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-[#303030] text-[10px] font-semibold uppercase text-zinc-700 dark:text-zinc-200 shrink-0">
                {latestMyRequest.status.replace('_', ' ')}
              </span>
            )}
          </button>
        )}

        {hasPanelAccess && !embeddedPreview && (
          <button
            type="button"
            onClick={() => navigate('admin')}
            className={navItemClass(currentActivePage === 'admin')}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: accent }} />
            <span className="whitespace-nowrap">
              {isOwner ? 'Owner Panel' : `${roleLabel} Panel`}
            </span>
          </button>
        )}

        {!embeddedPreview &&
          (user ? (
            <div className="px-3 py-2 rounded-xl bg-zinc-200/50 dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => navigate('account')}
                className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C]"
              >
                {playerAvatarSrc && !sidebarAvatarFailed ? (
                  <img
                    src={playerAvatarSrc}
                    alt={`${playerDisplayName} avatar`}
                    referrerPolicy="no-referrer"
                    onError={() => setSidebarAvatarFailed(true)}
                    className="w-8 h-8 aspect-square rounded-lg object-contain object-center border border-zinc-300 dark:border-[#3A3A3A] bg-black shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 aspect-square rounded-lg bg-zinc-300/70 dark:bg-[#303030] border border-zinc-300 dark:border-[#3A3A3A] flex items-center justify-center p-1 shrink-0">
                    <PrimeFlickEmblem size={20} customUrl={config.branding.logoUrl || null} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-900 dark:text-white truncate">
                    {playerDisplayName}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-[#A1A1AA] truncate">
                    {verificationSubLabel}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={requestSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:text-[#A1A1AA] dark:hover:text-white hover:bg-zinc-300/50 dark:hover:bg-[#303030] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={signInGoogle}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-600 dark:text-[#A1A1AA] hover:bg-zinc-200/60 dark:hover:bg-[#303030] hover:text-zinc-900 dark:hover:text-white disabled:opacity-60 transition-colors cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" style={{ color: accent }} />
              ) : (
                <LogIn className="w-4 h-4 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {signingIn ? 'Signing in...' : 'Google Sign-In'}
              </span>
            </button>
          ))}
      </div>
    </div>
  );

  if (embeddedPreview) {
    return (
      <aside
        aria-label="Preview Sidebar Navigation"
        style={{ backgroundColor: config.theme.sidebarBgColor }}
        className="w-[224px] shrink-0 border-r border-zinc-200 dark:border-[#3A3A3A] flex flex-col"
      >
        {navContent}
      </aside>
    );
  }

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden transition-opacity"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Sidebar Navigation"
        style={{ backgroundColor: undefined }}
        className={`fixed lg:static inset-y-0 left-0 z-40 flex flex-col shrink-0 bg-zinc-100 dark:bg-[#171717] border-r border-zinc-200 dark:border-[#3A3A3A] transition-all duration-200 ease-out overflow-hidden ${
          sidebarOpen
            ? 'w-[268px] translate-x-0'
            : 'w-[268px] -translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0'
        }`}
      >
        {navContent}
      </aside>
    </>
  );
}
