import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from '../lib/firebase';
import { DEFAULT_SITE_CONFIG } from '../lib/defaultSiteConfig';
import {
  DEFAULT_GUILD_SETTINGS,
  isUserOwner,
  subscribeActivityLogs,
  subscribeGuildMemberRequests,
  subscribeGuildMembers,
  subscribeGuildSettings,
  subscribeOwnerChat,
  subscribeSiteConfig,
} from '../lib/guildService';
import type {
  ActivityLogEntry,
  GuildMember,
  GuildMemberRequest,
  GuildSettings,
  NavPage,
  OwnerChatMessage,
  SiteConfig,
} from '../types/guild';

export type ThemeMode = 'dark' | 'light';

interface GuildContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  activePage: NavPage;
  setActivePage: (page: NavPage) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  discordModalOpen: boolean;
  openDiscordModal: () => void;
  closeDiscordModal: () => void;

  onboardingModalOpen: boolean;
  setOnboardingModalOpen: (open: boolean) => void;

  signOutConfirmOpen: boolean;
  requestSignOut: () => void;
  confirmSignOut: () => Promise<void>;
  cancelSignOut: () => void;

  user: User | null;
  authReady: boolean;
  isOwner: boolean;
  authError: string | null;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;

  firestoreConnected: boolean | null;
  firestoreError: string | null;
  ownerPermissionError: string | null;
  loadingData: boolean;
  guildSettings: GuildSettings;
  siteConfig: SiteConfig;
  members: GuildMember[];
  activeMembers: GuildMember[];
  guildMemberRequests: GuildMemberRequest[];
  ownerChatMessages: OwnerChatMessage[];
  activityLogs: ActivityLogEntry[];
}

const GuildContext = createContext<GuildContextValue | null>(null);

export function GuildProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('pf_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [activePage, setActivePage] = useState<NavPage>('home');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return true;
  });
  const [discordModalOpen, setDiscordModalOpen] = useState(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [firestoreConnected, setFirestoreConnected] = useState<boolean | null>(null);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [ownerPermissionError, setOwnerPermissionError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [membersLoaded, setMembersLoaded] = useState(false);

  const [guildSettings, setGuildSettings] = useState<GuildSettings>(DEFAULT_GUILD_SETTINGS);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [members, setMembers] = useState<GuildMember[]>([]);
  const [guildMemberRequests, setGuildMemberRequests] = useState<GuildMemberRequest[]>([]);
  const [ownerChatMessages, setOwnerChatMessages] = useState<OwnerChatMessage[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);

  const promptedUidRef = useRef<string | null>(null);
  const lastDefaultModeRef = useRef<'dark' | 'light' | null>(null);

  // Sync theme mode & siteConfig CSS variables / fonts / SEO metadata
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      document.body.style.backgroundColor = siteConfig.theme.darkBgColor || '#212121';
      document.body.className = 'text-white antialiased selection:bg-[#DC143C]/30 selection:text-white';
    } else {
      root.classList.remove('dark');
      document.body.style.backgroundColor = '#ffffff';
      document.body.className = 'bg-white text-zinc-900 antialiased selection:bg-[#DC143C]/20 selection:text-zinc-900';
    }

    root.style.setProperty('--pf-accent', siteConfig.theme.accentColor || '#DC143C');
    root.style.setProperty('--pf-bg-dark', siteConfig.theme.darkBgColor || '#212121');
    root.style.setProperty('--pf-sidebar-bg', siteConfig.theme.sidebarBgColor || '#171717');
    root.style.setProperty('--pf-card-bg', siteConfig.theme.cardBgColor || '#303030');
    root.style.setProperty('--pf-border', siteConfig.theme.borderColor || '#3A3A3A');
    root.style.setProperty(
      '--font-display',
      `'${siteConfig.theme.displayFont || 'Outfit'}', system-ui, -apple-system, sans-serif`
    );
    root.style.setProperty(
      '--font-sans',
      `'${siteConfig.theme.bodyFont || 'Plus Jakarta Sans'}', system-ui, -apple-system, sans-serif`
    );

    if (siteConfig.seo.metaTitle) {
      document.title = siteConfig.seo.metaTitle;
    }
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && siteConfig.seo.metaDescription) {
      metaDesc.setAttribute('content', siteConfig.seo.metaDescription);
    }

    try {
      localStorage.setItem('pf_theme', theme);
    } catch {
      // ignore
    }
  }, [theme, siteConfig]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  const toggleSidebar = () => setSidebarOpen((prev) => !prev);
  const openDiscordModal = () => setDiscordModalOpen(true);
  const closeDiscordModal = () => setDiscordModalOpen(false);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      const ownerFlag = isUserOwner(nextUser);
      setIsOwner(ownerFlag);
      if (!nextUser) {
        promptedUidRef.current = null;
        setOnboardingModalOpen(false);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Automatically show Google Sign-Up onboarding once per session for non-owner users not yet registered in roster
  useEffect(() => {
    if (!authReady || !membersLoaded || !user || isOwner) return;
    if (promptedUidRef.current === user.uid) return;

    const alreadyMember = members.some((m) => m.userUid && m.userUid === user.uid);
    promptedUidRef.current = user.uid;
    if (!alreadyMember) {
      setOnboardingModalOpen(true);
    }
  }, [authReady, membersLoaded, user, isOwner, members]);

  // Public listeners: guild settings, live website config & approved members
  useEffect(() => {
    let mounted = true;
    let unsubSettings: (() => void) | undefined;
    let unsubSiteConfig: (() => void) | undefined;
    let unsubMembers: (() => void) | undefined;

    const handleErr = (err: Error) => {
      if (!mounted) return;
      setFirestoreError(err.message);
      setLoadingData(false);
    };

    (async () => {
      const conn = await testFirestoreConnection();
      if (!mounted) return;
      setFirestoreConnected(conn.ok);
      if (!conn.ok && conn.error) {
        setFirestoreError(conn.error);
      }

      let settingsLoaded = false;
      let loadedMembersOnce = false;
      const checkDone = () => {
        if (mounted && settingsLoaded && loadedMembersOnce) {
          setLoadingData(false);
        }
      };

      unsubSettings = subscribeGuildSettings(
        (settings) => {
          if (!mounted) return;
          setGuildSettings(settings);
          settingsLoaded = true;
          checkDone();
        },
        handleErr
      );

      unsubSiteConfig = subscribeSiteConfig(
        (cfg) => {
          if (!mounted) return;
          setSiteConfig(cfg);
          const nextMode = cfg.theme?.defaultMode;
          if (nextMode && lastDefaultModeRef.current !== null && lastDefaultModeRef.current !== nextMode) {
            setTheme(nextMode);
          }
          lastDefaultModeRef.current = nextMode || 'dark';
        },
        (err) => {
          console.warn('Site config subscription notice:', err.message);
        }
      );

      unsubMembers = subscribeGuildMembers(
        (list) => {
          if (!mounted) return;
          setMembers(list);
          loadedMembersOnce = true;
          setMembersLoaded(true);
          checkDone();
        },
        handleErr
      );
    })();

    return () => {
      mounted = false;
      unsubSettings?.();
      unsubSiteConfig?.();
      unsubMembers?.();
    };
  }, []);

  // Owner-only listeners: guild member requests, owner chat & activity logs
  useEffect(() => {
    if (!authReady || !user || !auth.currentUser || !isOwner) {
      setOwnerPermissionError(null);
      setGuildMemberRequests([]);
      setOwnerChatMessages([]);
      setActivityLogs([]);
      return;
    }

    setOwnerPermissionError(null);

    const handleErr = (err: Error) => {
      console.warn('Owner subscription notice:', err.message);
      setOwnerPermissionError(
        err.message.includes('PERMISSION_DENIED') || err.message.includes('insufficient permissions')
          ? 'Firestore denied owner access (PERMISSION_DENIED). Confirm you are signed in with flickblaze7@gmail.com and refresh your session.'
          : err.message
      );
    };

    const unsubRequests = subscribeGuildMemberRequests(
      (list) => setGuildMemberRequests(list),
      handleErr
    );

    const unsubChat = subscribeOwnerChat(
      (list) => setOwnerChatMessages(list),
      handleErr
    );

    const unsubLogs = subscribeActivityLogs(
      (list) => setActivityLogs(list),
      handleErr
    );

    return () => {
      unsubRequests();
      unsubChat();
      unsubLogs();
    };
  }, [authReady, user, isOwner]);

  const signInGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Google sign-in was cancelled or failed.';
      setAuthError(message);
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    setOwnerPermissionError(null);
    setSignOutConfirmOpen(false);
    await signOut(auth);
    setIsOwner(false);
    setGuildMemberRequests([]);
    setOwnerChatMessages([]);
    setActivityLogs([]);
    if (activePage === 'admin') {
      setActivePage('home');
    }
  };

  const requestSignOut = () => {
    if (!user) return;
    setSignOutConfirmOpen(true);
  };

  const cancelSignOut = () => {
    setSignOutConfirmOpen(false);
  };

  const confirmSignOut = async () => {
    await signOutUser();
  };

  const activeMembers = members.filter((m) => m.status === 'active');

  return (
    <GuildContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        activePage,
        setActivePage,
        sidebarOpen,
        setSidebarOpen,
        toggleSidebar,
        discordModalOpen,
        openDiscordModal,
        closeDiscordModal,
        onboardingModalOpen,
        setOnboardingModalOpen,
        signOutConfirmOpen,
        requestSignOut,
        confirmSignOut,
        cancelSignOut,
        user,
        authReady,
        isOwner,
        authError,
        signInGoogle,
        signOutUser,
        firestoreConnected,
        firestoreError,
        ownerPermissionError,
        loadingData,
        guildSettings,
        siteConfig,
        members,
        activeMembers,
        guildMemberRequests,
        ownerChatMessages,
        activityLogs,
      }}
    >
      {children}
    </GuildContext.Provider>
  );
}

export function useGuild(): GuildContextValue {
  const ctx = useContext(GuildContext);
  if (!ctx) {
    throw new Error('useGuild must be used within GuildProvider');
  }
  return ctx;
}
