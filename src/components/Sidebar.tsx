import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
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

const NAV_ICONS: Record<
  'home' | 'player' | 'leaderboard' | 'chat' | 'report' | 'about',
  React.ComponentType<{ className?: string }>
> = {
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
      ? 'Owner · Verified'
      : `${roleLabel} · Verified`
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
    `group relative w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-[13px] font-medium transition-all duration-150 cursor-pointer text-left ${
      isActive
        ? 'bg-zinc-900/[0.06] dark:bg-white/[0.08] text-zinc-950 dark:text-white border border-zinc-300/80 dark:border-white/[0.12] shadow-sm'
        : 'text-zinc-600 dark:text-zinc-400 border border-transparent hover:bg-zinc-200/55 dark:hover:bg-white/[0.04] hover:text-zinc-950 dark:hover:text-white'
    }`;

  const communitySection = config.sections.find((s) => s.type === 'community')?.community;
  const whatsappUrl = communitySection?.whatsappUrl || PRIME_FLICK_WHATSAPP_URL;

  const sidebarBgOverride =
    config.theme.sidebarBgColor && config.theme.sidebarBgColor !== '#171717'
      ? config.theme.sidebarBgColor
      : undefined;

  const navContent = (
    <div
      className="w-[272px] h-full flex flex-col justify-between p-3.5 pf-safe-top pf-safe-bottom"
      style={embeddedPreview ? { width: 228 } : undefined}
    >
      {/* Top Branding & Primary Navigation */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div
          onClick={
            editorActive
              ? (e) => {
                  e.stopPropagation();
                  onSelectEditorTarget?.('branding');
                }
              : undefined
          }
          className={`flex items-center justify-between px-1.5 pb-3.5 mb-3 border-b border-zinc-200/90 dark:border-white/[0.07] rounded-xl ${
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
            className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C] rounded-lg min-w-0"
          >
            <PrimeFlickEmblem size={30} customUrl={config.branding.logoUrl || null} />
            <div className="min-w-0">
              <div className="font-display font-bold tracking-[0.12em] text-sm text-zinc-950 dark:text-white whitespace-nowrap truncate">
                {config.branding.brandTitle}
              </div>
              <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-zinc-500 dark:text-zinc-500 uppercase truncate">
                Guild · 3107533949
              </div>
            </div>
          </button>

          {!embeddedPreview && (
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation menu"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-white/[0.06] hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 lg:hidden" />
              <PanelLeftClose className="w-4 h-4 hidden lg:block" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-0.5 pf-no-scrollbar">
          {/* Group 1: Guild Hub (Configurable via Visual Site Editor) */}
          <div className="space-y-1.5">
            <div className="px-2 text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-zinc-400 dark:text-zinc-500">
              Guild Hub
            </div>
            <nav
              aria-label="Guild Navigation"
              onClick={
                editorActive
                  ? (e) => {
                      e.stopPropagation();
                      onSelectEditorTarget?.('navigation');
                    }
                  : undefined
              }
              className={`space-y-1 rounded-xl ${
                editorActive ? 'p-1 hover:ring-2 hover:ring-[#DC143C]/60' : ''
              } ${editorActive && selectedTargetId === 'navigation' ? 'ring-2 ring-[#DC143C]' : ''}`}
            >
              {config.navigation
                .filter((item) => item.visible || editorActive)
                .map((item) => {
                  const Icon = NAV_ICONS[item.id] || Home;
                  const isActive = currentActivePage === item.id;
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
                      className={`${navItemClass(isActive)} ${
                        !item.visible && editorActive ? 'opacity-45' : ''
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            isActive
                              ? 'text-[#DC143C]'
                              : 'text-zinc-500 dark:text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-zinc-200'
                          }`}
                        />
                        <span className="whitespace-nowrap truncate">{item.label}</span>
                      </span>

                      <span className="flex items-center gap-1.5 shrink-0">
                        {item.id === 'chat' && !embeddedPreview && unreadNotificationsCount > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#DC143C] text-white text-[10px] font-bold font-mono-tabular inline-flex items-center justify-center">
                            {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                          </span>
                        )}
                        {isActive && (
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: accent }}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
            </nav>
          </div>

          {/* Group 2: Personal & Support */}
          {!embeddedPreview && (
            <div className="space-y-1.5">
              <div className="px-2 text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-zinc-400 dark:text-zinc-500">
                Member &amp; Tools
              </div>
              <div className="space-y-1">
                {user && (
                  <button
                    type="button"
                    onClick={() => navigate('my_reports')}
                    className={navItemClass(currentActivePage === 'my_reports')}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <FileWarning
                        className="w-4 h-4 shrink-0"
                        style={{ color: currentActivePage === 'my_reports' ? accent : undefined }}
                      />
                      <span className="whitespace-nowrap truncate">My Reports</span>
                    </span>
                    {currentActivePage === 'my_reports' && (
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                    )}
                  </button>
                )}

                {user && (
                  <button
                    type="button"
                    onClick={() => navigate('account')}
                    className={navItemClass(currentActivePage === 'account')}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <User
                        className="w-4 h-4 shrink-0"
                        style={{ color: currentActivePage === 'account' ? accent : undefined }}
                      />
                      <span className="whitespace-nowrap truncate">Account Profile</span>
                    </span>
                    {currentActivePage === 'account' && (
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate('settings')}
                  className={navItemClass(currentActivePage === 'settings')}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Settings
                      className="w-4 h-4 shrink-0"
                      style={{ color: currentActivePage === 'settings' ? accent : undefined }}
                    />
                    <span className="whitespace-nowrap truncate">Settings &amp; Storage</span>
                  </span>
                  {currentActivePage === 'settings' && (
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                  )}
                </button>

                {user && !isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        setSidebarOpen(false);
                      }
                      setOnboardingModalOpen(true);
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/55 dark:hover:bg-white/[0.04] hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer text-left"
                  >
                    <span className="flex items-center gap-3 truncate">
                      <ClipboardList className="w-4 h-4 shrink-0" style={{ color: accent }} />
                      <span className="truncate">
                        {latestMyRequest ? 'My Verification' : 'Verify Membership'}
                      </span>
                    </span>
                    {latestMyRequest && (
                      <span className="text-[10px] font-mono-tabular uppercase text-zinc-500 dark:text-zinc-400 shrink-0">
                        {latestMyRequest.status.replace('_', ' ')}
                      </span>
                    )}
                  </button>
                )}

                {hasPanelAccess && (
                  <button
                    type="button"
                    onClick={() => navigate('admin')}
                    className={navItemClass(currentActivePage === 'admin')}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: accent }} />
                      <span className="whitespace-nowrap truncate">
                        {isOwner ? 'Owner Panel' : `${roleLabel} Panel`}
                      </span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Group 3: Community Channels */}
          <div className="space-y-1.5">
            <div className="px-2 text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-zinc-400 dark:text-zinc-500">
              Community
            </div>
            <div className="space-y-1">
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
                className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/55 dark:hover:bg-white/[0.04] hover:text-zinc-950 dark:hover:text-white transition-colors"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <MessageCircle className="w-4 h-4 shrink-0" style={{ color: accent }} />
                  <span>Join WhatsApp</span>
                </span>
                <span className="text-[10px] font-mono-tabular text-emerald-600 dark:text-emerald-400">
                  Live
                </span>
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
                className="w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/55 dark:hover:bg-white/[0.04] hover:text-zinc-950 dark:hover:text-white transition-colors cursor-pointer text-left"
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Disc className="w-4 h-4 shrink-0" />
                  <span>Join Discord</span>
                </span>
                <span className="text-[10px] font-mono-tabular text-zinc-400 dark:text-zinc-500 shrink-0">
                  Soon
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Dock: Theme + Install + Profile Card */}
      <div className="pt-3 mt-2 border-t border-zinc-200/90 dark:border-white/[0.07] space-y-2">
        {!embeddedPreview && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 bg-zinc-200/55 dark:bg-white/[0.04] hover:bg-zinc-200 dark:hover:bg-white/[0.08] border border-zinc-200/80 dark:border-white/[0.07] transition-colors cursor-pointer whitespace-nowrap"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-zinc-700" />
              )}
              <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>
          </div>
        )}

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

        {!embeddedPreview &&
          (user ? (
            <div className="p-2 rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] flex items-center justify-between gap-2 shadow-sm">
              <button
                type="button"
                onClick={() => navigate('account')}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer rounded-xl p-1 hover:bg-zinc-100/80 dark:hover:bg-white/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC143C]"
              >
                {playerAvatarSrc && !sidebarAvatarFailed ? (
                  <img
                    src={playerAvatarSrc}
                    alt={`${playerDisplayName} avatar`}
                    referrerPolicy="no-referrer"
                    onError={() => setSidebarAvatarFailed(true)}
                    className="w-9 h-9 aspect-square rounded-xl object-contain object-center border border-[#DC143C]/45 bg-black p-0.5 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 aspect-square rounded-xl bg-zinc-200/80 dark:bg-[#1A1A22] border border-zinc-300 dark:border-white/10 flex items-center justify-center p-1 shrink-0">
                    <PrimeFlickEmblem size={20} customUrl={config.branding.logoUrl || null} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-zinc-950 dark:text-white truncate">
                    {playerDisplayName}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {verificationSubLabel}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={requestSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-500 hover:text-[#DC143C] dark:text-zinc-400 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={signInGoogle}
              style={{ backgroundColor: accent }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-center gap-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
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
        style={{ backgroundColor: sidebarBgOverride }}
        className="w-[228px] shrink-0 bg-zinc-50 dark:bg-[#0C0C11] border-r border-zinc-200 dark:border-white/[0.08] flex flex-col"
      >
        {navContent}
      </aside>
    );
  }

  return (
    <>
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-[2px] lg:hidden pf-fade-enter"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Sidebar Navigation"
        className={`fixed lg:static inset-y-0 left-0 z-40 flex flex-col shrink-0 bg-zinc-50 dark:bg-[#0C0C11] border-r border-zinc-200/90 dark:border-white/[0.08] transition-[width,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-hidden ${
          sidebarOpen
            ? 'w-[272px] translate-x-0 shadow-2xl lg:shadow-none'
            : 'w-[272px] -translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0'
        }`}
      >
        {navContent}
      </aside>
    </>
  );
}
