import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  Lock,
  Menu,
  MessageSquare,
  Palette,
  Shield,
  ShieldAlert,
  Trophy,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { OWNER_EMAIL } from '../lib/guildService';
import { VisualSiteEditor } from './VisualSiteEditor';
import { UnsavedLeaveConfirmModal } from './owner/ChangeReviewConfirmModal';
import { ControlCenterView } from './owner/ControlCenterView';
import { DashboardHealthView } from './owner/DashboardHealthView';
import { GuildInfoEditView } from './owner/GuildInfoEditView';
import { LeaderboardEditView } from './owner/LeaderboardEditView';
import { OwnerChatView } from './owner/OwnerChatView';
import { PlayerManagementView } from './owner/PlayerManagementView';
import { PlayerRequestsView } from './owner/PlayerRequestsView';
import { RoleManagementView } from './owner/RoleManagementView';
import { UserManagementView } from './owner/UserManagementView';
import { WebsiteAppearanceView } from './owner/WebsiteAppearanceView';

type OwnerDestId =
  | 'back'
  | 'chat'
  | 'control_center'
  | 'website_edit'
  | 'player_requests'
  | 'leaderboard_edit'
  | 'guild_info_edit'
  | 'dashboard_health'
  | 'website_appearance'
  | 'player_management'
  | 'user_management'
  | 'role_management';

interface OwnerMenuItem {
  id: OwnerDestId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const OWNER_MENU_ITEMS: OwnerMenuItem[] = [
  { id: 'back', label: '← Back', icon: ArrowLeft },
  { id: 'chat', label: 'Chat with AI', icon: MessageSquare },
  { id: 'control_center', label: 'PRIME FLICK Control Center', icon: ShieldAlert },
  { id: 'website_edit', label: 'Website Edit', icon: Edit3 },
  { id: 'player_requests', label: 'Applications Queue', icon: UserCheck },
  { id: 'leaderboard_edit', label: 'Leaderboard Edit', icon: Trophy },
  { id: 'guild_info_edit', label: 'Guild Info Edit', icon: Shield },
  { id: 'dashboard_health', label: 'Dashboard Health', icon: Activity },
  { id: 'website_appearance', label: 'Website Appearance', icon: Palette },
  { id: 'player_management', label: 'Player Management', icon: Users },
  { id: 'user_management', label: 'User & Staff Access', icon: UserCog },
  { id: 'role_management', label: 'Roles & Permissions', icon: KeyRound },
];

export function AdminPage() {
  const {
    user,
    authReady,
    signingIn,
    isOwner,
    hasPanelAccess,
    roleLabel,
    permissions,
    userProfile,
    ownerPermissionError,
    signInGoogle,
    requestSignOut,
    guildMemberRequests,
    setActivePage,
  } = useGuild();

  const [currentDest, setCurrentDest] = useState<OwnerDestId>('chat');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [dismissedPermErr, setDismissedPermErr] = useState<string | null>(null);

  // Per-view dirty guards
  const [editorDirty, setEditorDirty] = useState(false);
  const [leaderboardDirty, setLeaderboardDirty] = useState(false);
  const [guildInfoDirty, setGuildInfoDirty] = useState(false);
  const [appearanceDirty, setAppearanceDirty] = useState(false);
  const [pendingNavDest, setPendingNavDest] = useState<OwnerDestId | null>(null);

  const visibleMenuItems = useMemo(() => {
    return OWNER_MENU_ITEMS.filter((item) => {
      if (item.id === 'back') return true;
      if (item.id === 'chat') return isOwner && permissions.useOwnerAi;
      if (item.id === 'control_center') {
        return isOwner || permissions.manageReports || permissions.moderateChat;
      }
      if (item.id === 'website_edit' || item.id === 'website_appearance') {
        return isOwner || permissions.manageWebsite;
      }
      if (item.id === 'player_requests') return isOwner || permissions.reviewApplications;
      if (item.id === 'leaderboard_edit') return isOwner || permissions.manageLeaderboard;
      if (item.id === 'guild_info_edit') return isOwner || permissions.manageGuildInfo;
      if (item.id === 'dashboard_health') return isOwner || permissions.viewHealth;
      if (item.id === 'player_management') return isOwner || permissions.managePlayers;
      if (item.id === 'user_management') return isOwner || permissions.manageUsers;
      if (item.id === 'role_management') return isOwner && permissions.manageRoles;
      return false;
    });
  }, [isOwner, permissions]);

  // Auto-select first permitted destination if currentDest isn't allowed for this role
  useEffect(() => {
    if (!hasPanelAccess) return;
    const allowed = visibleMenuItems.some((m) => m.id === currentDest && m.id !== 'back');
    if (!allowed) {
      const firstPermitted = visibleMenuItems.find((m) => m.id !== 'back');
      if (firstPermitted) {
        setCurrentDest(firstPermitted.id);
      }
    }
  }, [hasPanelAccess, visibleMenuItems, currentDest]);

  const activeQueueCount = useMemo(
    () =>
      guildMemberRequests.filter((r) => r.status === 'pending' || r.status === 'under_review')
        .length,
    [guildMemberRequests]
  );

  const currentIsDirty =
    (currentDest === 'website_edit' && editorDirty) ||
    (currentDest === 'leaderboard_edit' && leaderboardDirty) ||
    (currentDest === 'guild_info_edit' && guildInfoDirty) ||
    (currentDest === 'website_appearance' && appearanceDirty);

  const commitNav = (dest: OwnerDestId) => {
    setFeedback(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
    if (dest === 'back') {
      setActivePage('home');
      return;
    }
    setCurrentDest(dest);
  };

  const handleSelectDest = (dest: OwnerDestId) => {
    if (dest === currentDest) {
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
      return;
    }
    if (currentIsDirty) {
      setPendingNavDest(dest);
      return;
    }
    commitNav(dest);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#212121]">
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-8 text-center space-y-4 shadow-2xl max-w-md w-full">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
            <Shield className="w-6 h-6 animate-pulse" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-white">Verifying Session Permissions</h2>
            <p className="text-xs text-[#A1A1AA]">
              Waiting for Firebase Authentication before loading protected guild data...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !hasPanelAccess) {
    const isDisabled = Boolean(user && userProfile?.disabled && !isOwner);
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#212121]">
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-8 sm:p-10 text-center space-y-6 shadow-2xl max-w-lg w-full">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
            <Lock className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-white">PRIME FLICK Management Panel</h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              {isDisabled
                ? `Access for ${user?.email} has been disabled by the Guild Owner.`
                : user
                  ? `Signed in as ${user.email} (${roleLabel}), which does not have panel access. Contact Owner (${OWNER_EMAIL}) to request Staff, Moderator, or Admin permissions.`
                  : `Sign in with Google using an authorized Staff, Moderator, Admin, or Owner account (${OWNER_EMAIL}) to manage PRIME FLICK.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-3 justify-center">
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="min-h-[42px] px-5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:bg-[#27272A] text-white text-xs font-semibold cursor-pointer"
            >
              ← Back to Website
            </button>
            {!user ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={signInGoogle}
                className="min-h-[42px] px-6 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{signingIn ? 'Signing In...' : 'Sign In with Google'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={requestSignOut}
                className="min-h-[42px] px-5 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 text-red-300 text-xs font-semibold cursor-pointer"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const activeItem = visibleMenuItems.find((i) => i.id === currentDest);

  return (
    <div className="min-h-screen bg-[#212121] text-white flex">
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/65 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Role-Filtered Management Sidebar */}
      <aside
        aria-label="Management Panel Menu"
        className={`fixed lg:static inset-y-0 left-0 z-50 bg-[#171717] border-r border-[#3A3A3A] flex flex-col shrink-0 transition-all duration-200 overflow-hidden ${
          sidebarOpen
            ? 'w-72 translate-x-0'
            : 'w-72 -translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0'
        }`}
      >
        <div className="w-72 h-full flex flex-col">
          <div className="h-14 px-4 border-b border-[#3A3A3A] flex items-center justify-between shrink-0">
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-widest text-[#DC143C] font-bold">
                PRIME FLICK
              </div>
              <div className="text-sm font-bold text-white truncate">
                {isOwner ? 'Owner Panel' : `${roleLabel} Panel`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close panel menu"
              className="p-2 rounded-xl text-[#A1A1AA] hover:text-white hover:bg-[#303030] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {visibleMenuItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentDest === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectDest(item.id)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs font-semibold transition-all cursor-pointer text-left ${
                    isActive
                      ? 'bg-[#DC143C] text-white shadow-lg shadow-[#DC143C]/25'
                      : 'text-[#D4D4D8] hover:bg-[#303030] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'player_requests' && activeQueueCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono-tabular ${
                        isActive ? 'bg-white text-[#DC143C]' : 'bg-[#DC143C] text-white'
                      }`}
                    >
                      {activeQueueCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-[#3A3A3A] text-[11px] text-[#A1A1AA] space-y-2">
            <div className="px-2 truncate">
              {roleLabel}: <span className="text-white font-medium">{user.email}</span>
            </div>
            <button
              type="button"
              onClick={requestSignOut}
              className="w-full min-h-[38px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="h-14 px-4 sm:px-6 bg-[#171717] border-b border-[#3A3A3A] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((s) => !s)}
              aria-label="Toggle panel menu"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm sm:text-base font-bold text-white truncate">
              {activeItem?.label || `${roleLabel} Panel`}
            </h1>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded bg-[#212121] border border-[#3A3A3A] text-[10px] font-mono text-[#A1A1AA]">
              {roleLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleSelectDest('back')}
            className="min-h-[36px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-[#D4D4D8] hover:text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Public Site</span>
            <span className="sm:hidden">Back</span>
          </button>
        </header>

        {ownerPermissionError && ownerPermissionError !== dismissedPermErr && (
          <div
            role="alert"
            className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl border bg-[#DC143C]/15 border-[#DC143C]/45 text-red-200 text-xs flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0" />
              <span>{ownerPermissionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedPermErr(ownerPermissionError)}
              className="text-[11px] underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                : 'bg-[#DC143C]/15 border-[#DC143C]/45 text-red-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[11px] underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex-1 p-4 sm:p-6">
          {currentDest === 'chat' && isOwner && <OwnerChatView />}

          {currentDest === 'control_center' &&
            (isOwner || permissions.manageReports || permissions.moderateChat) && (
              <ControlCenterView onFeedback={setFeedback} />
            )}

          {currentDest === 'website_edit' && (isOwner || permissions.manageWebsite) && (
            <VisualSiteEditor
              initialTarget="section:hero-showcase"
              onDirtyChange={setEditorDirty}
            />
          )}

          {currentDest === 'player_requests' && (isOwner || permissions.reviewApplications) && (
            <PlayerRequestsView onFeedback={setFeedback} />
          )}

          {currentDest === 'leaderboard_edit' && (isOwner || permissions.manageLeaderboard) && (
            <LeaderboardEditView
              onDirtyChange={setLeaderboardDirty}
              onFeedback={setFeedback}
            />
          )}

          {currentDest === 'guild_info_edit' && (isOwner || permissions.manageGuildInfo) && (
            <GuildInfoEditView
              onDirtyChange={setGuildInfoDirty}
              onFeedback={setFeedback}
            />
          )}

          {currentDest === 'dashboard_health' && (isOwner || permissions.viewHealth) && (
            <DashboardHealthView />
          )}

          {currentDest === 'website_appearance' && (isOwner || permissions.manageWebsite) && (
            <WebsiteAppearanceView
              onDirtyChange={setAppearanceDirty}
              onFeedback={setFeedback}
            />
          )}

          {currentDest === 'player_management' && (isOwner || permissions.managePlayers) && (
            <PlayerManagementView onFeedback={setFeedback} />
          )}

          {currentDest === 'user_management' && (isOwner || permissions.manageUsers) && (
            <UserManagementView onFeedback={setFeedback} />
          )}

          {currentDest === 'role_management' && isOwner && permissions.manageRoles && (
            <RoleManagementView onFeedback={setFeedback} />
          )}
        </div>
      </main>

      <UnsavedLeaveConfirmModal
        open={Boolean(pendingNavDest)}
        onStay={() => setPendingNavDest(null)}
        onDiscard={() => {
          if (pendingNavDest) {
            const target = pendingNavDest;
            setPendingNavDest(null);
            setEditorDirty(false);
            setLeaderboardDirty(false);
            setGuildInfoDirty(false);
            setAppearanceDirty(false);
            commitNav(target);
          }
        }}
      />
    </div>
  );
}
