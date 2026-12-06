import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { SocialLogin } from '@capgo/capacitor-social-login';
import {
  auth,
  firebaseConfig,
  firebaseInitError,
  googleProvider,
  testFirestoreConnection,
} from '../lib/firebase';
import { initializeNativeShell, isNativeApp } from '../lib/nativePlatform';
import { DEFAULT_SITE_CONFIG } from '../lib/defaultSiteConfig';
import {
  DEFAULT_GUILD_SETTINGS,
  ensureOwnerBootstrapData,
  isUserOwner,
  reprocessMySavedProfile,
  subscribeActivityLogs,
  subscribeAllUsers,
  subscribeGuildMemberRequests,
  subscribeGuildMembers,
  subscribeGuildSettings,
  subscribeMyMemberRequests,
  subscribeMyUserProfile,
  subscribeOwnerChat,
  subscribeRbacRoles,
  subscribeSiteConfig,
  syncUserProfileOnSignIn,
} from '../lib/guildService';
import {
  removeChatPresence,
  subscribeMyChatNotifications,
} from '../lib/reportChatService';
import { EMPTY_PERMISSIONS, resolveEffectiveAccess } from '../lib/rbac';
import type {
  ActivityLogEntry,
  AppUserProfile,
  ChatNotificationRecord,
  GuildMember,
  GuildMemberRequest,
  GuildSettings,
  NavPage,
  OwnerChatMessage,
  RbacRoleDefinition,
  RolePermissionSet,
  SiteConfig,
  StaffRole,
} from '../types/guild';

export type ThemeMode = 'dark' | 'light';

function formatAuthErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: string }).code)
      : '';
  const rawMsg = error instanceof Error ? error.message : String(error);

  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Authentication. Add it in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In provider is disabled in Firebase Console -> Authentication -> Sign-in method. Please enable Google Sign-In.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in popup was closed before completing authentication.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google Authentication. Check your internet connection and retry.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email under another sign-in provider.';
  }
  if (
    code === 'USER_CANCELLED' ||
    rawMsg.toLowerCase().includes('cancelled by user') ||
    rawMsg.toLowerCase().includes('canceled by user')
  ) {
    if (isNativeApp()) {
      return 'Google Sign-In did not complete (cancelled or blocked by Android OAuth SHA-1 setup). If it closed right after picking an account, add this APK’s SHA-1 fingerprint to Firebase Console -> Project Settings -> Android app (com.flickwebstudio.primeflick), update google-services.json, and ensure this Gmail is allowed on the Google OAuth consent screen.';
    }
    return 'Google Sign-In was cancelled before completing.';
  }
  return rawMsg || 'Google sign-in failed.';
}

interface GuildContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  activePage: NavPage;
  setActivePage: (page: NavPage) => void;
  navigateBack: () => boolean;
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
  signingIn: boolean;
  isOwner: boolean;
  staffRole: StaffRole;
  roleLabel: string;
  permissions: RolePermissionSet;
  hasPanelAccess: boolean;
  userProfile: AppUserProfile | null;
  rbacRoles: RbacRoleDefinition[];
  allUsers: AppUserProfile[];
  myMemberRequests: GuildMemberRequest[];
  activeApplication: GuildMemberRequest | null;
  latestClosedApplication: GuildMemberRequest | null;
  verifiedMember: GuildMember | null;
  membersLoaded: boolean;
  userProfileLoaded: boolean;
  ownerBypassedOnboarding: boolean;
  setOwnerBypassedOnboarding: (bypass: boolean) => void;
  reprocessingProfile: boolean;
  reprocessError: string | null;
  reprocessSuccessMsg: string | null;
  reprocessSavedProfileNow: () => Promise<void>;
  authError: string | null;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;

  firestoreConnected: boolean | null;
  firestoreError: string | null;
  startupError: string | null;
  ownerPermissionError: string | null;
  loadingData: boolean;
  guildSettings: GuildSettings;
  siteConfig: SiteConfig;
  members: GuildMember[];
  activeMembers: GuildMember[];
  guildMemberRequests: GuildMemberRequest[];
  ownerChatMessages: OwnerChatMessage[];
  activityLogs: ActivityLogEntry[];
  myNotifications: ChatNotificationRecord[];
  unreadNotificationsCount: number;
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

  const [activePage, setActivePageState] = useState<NavPage>(() => {
    if (typeof window === 'undefined') return 'home';
    const rawPage = new URLSearchParams(window.location.search).get('page');
    const allowed: NavPage[] = ['home', 'player', 'leaderboard', 'chat', 'report', 'account', 'settings', 'about'];
    return allowed.includes(rawPage as NavPage) ? (rawPage as NavPage) : 'home';
  });
  const pageHistoryRef = useRef<NavPage[]>([]);
  const nativeSocialInitRef = useRef(false);

  const setActivePage = useCallback((nextPage: NavPage) => {
    setActivePageState((prev) => {
      if (prev === nextPage) return prev;
      pageHistoryRef.current = [...pageHistoryRef.current.slice(-15), prev];
      return nextPage;
    });
  }, []);

  const navigateBack = useCallback((): boolean => {
    const stack = pageHistoryRef.current;
    if (stack.length > 0) {
      const prevPage = stack[stack.length - 1];
      pageHistoryRef.current = stack.slice(0, -1);
      setActivePageState(prevPage);
      return true;
    }
    if (activePage !== 'home') {
      setActivePageState('home');
      return true;
    }
    return false;
  }, [activePage]);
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
  const [signingIn, setSigningIn] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<AppUserProfile | null>(null);
  const [rbacRoles, setRbacRoles] = useState<RbacRoleDefinition[]>([]);
  const [allUsers, setAllUsers] = useState<AppUserProfile[]>([]);
  const [myMemberRequests, setMyMemberRequests] = useState<GuildMemberRequest[]>([]);

  const [firestoreConnected, setFirestoreConnected] = useState<boolean | null>(null);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [ownerPermissionError, setOwnerPermissionError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [userProfileLoaded, setUserProfileLoaded] = useState(false);
  const [ownerBypassedOnboarding, setOwnerBypassedOnboarding] = useState(false);
  const [reprocessingProfile, setReprocessingProfile] = useState(false);
  const [reprocessError, setReprocessError] = useState<string | null>(null);
  const [reprocessSuccessMsg, setReprocessSuccessMsg] = useState<string | null>(null);

  const [guildSettings, setGuildSettings] = useState<GuildSettings>(DEFAULT_GUILD_SETTINGS);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [members, setMembers] = useState<GuildMember[]>([]);
  const [guildMemberRequests, setGuildMemberRequests] = useState<GuildMemberRequest[]>([]);
  const [ownerChatMessages, setOwnerChatMessages] = useState<OwnerChatMessage[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [myNotifications, setMyNotifications] = useState<ChatNotificationRecord[]>([]);

  const bootstrappedUidRef = useRef<string | null>(null);
  const reprocessedAttemptedUidRef = useRef<string | null>(null);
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

    void initializeNativeShell(theme);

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

  // Firebase Auth listener + Redirect Result handler
  useEffect(() => {
    if (firebaseInitError || !auth) {
      setAuthReady(true);
      return;
    }
    let active = true;

    getRedirectResult(auth).catch((err) => {
      if (!active) return;
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
      if (code && code !== 'auth/no-current-user') {
        setAuthError(formatAuthErrorMessage(err));
      }
    });

    const unsub = onAuthStateChanged(
      auth,
      (nextUser) => {
        if (!active) return;
        setUser(nextUser);
        const ownerFlag = isUserOwner(nextUser);
        setIsOwner(ownerFlag);

        if (!nextUser) {
          bootstrappedUidRef.current = null;
          setOnboardingModalOpen(false);
          setOwnerBypassedOnboarding(false);
          setUserProfile(null);
          setRbacRoles([]);
          setAllUsers([]);
          setMyMemberRequests([]);
          setAuthReady(true);
          return;
        }

        if (nextUser.emailVerified) {
          void syncUserProfileOnSignIn(nextUser)
            .then(() => {
              if (ownerFlag && bootstrappedUidRef.current !== nextUser.uid) {
                bootstrappedUidRef.current = nextUser.uid;
                void ensureOwnerBootstrapData();
              }
            })
            .catch((err) => {
              console.warn('User profile sync notice:', err);
            });
        }
        setAuthReady(true);
      },
      (err) => {
        if (!active) return;
        setAuthError(formatAuthErrorMessage(err));
        setAuthReady(true);
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Subscribe to signed-in user's own profile & personal application requests
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setUserProfile(null);
      setUserProfileLoaded(false);
      setMyMemberRequests([]);
      return;
    }

    setUserProfileLoaded(false);
    const unsubProfile = subscribeMyUserProfile(
      user.uid,
      (prof) => {
        setUserProfile(prof);
        setUserProfileLoaded(true);
        if (prof?.disabled && !isUserOwner(user)) {
          setAuthError('Your account access has been disabled by the Guild Owner.');
        }
      },
      (err) => {
        console.warn('User profile subscription notice:', err.message);
        setUserProfileLoaded(true);
      }
    );

    const unsubMyRequests = subscribeMyMemberRequests(
      user.uid,
      (reqs) => setMyMemberRequests(reqs),
      (err) => {
        console.warn('My requests subscription notice:', err.message);
      }
    );

    const unsubNotifs = subscribeMyChatNotifications(
      user.uid,
      (list) => setMyNotifications(list),
      (err) => {
        console.warn('Notifications subscription notice:', err.message);
      }
    );

    return () => {
      unsubProfile();
      unsubMyRequests();
      unsubNotifs();
    };
  }, [authReady, user]);

  const unreadNotificationsCount = useMemo(
    () => myNotifications.filter((n) => !n.read).length,
    [myNotifications]
  );

  const reprocessSavedProfileNow = async () => {
    if (!user || !user.emailVerified || reprocessingProfile) return;
    setReprocessingProfile(true);
    setReprocessError(null);
    setReprocessSuccessMsg(null);
    try {
      const updated = await reprocessMySavedProfile();
      setReprocessSuccessMsg(
        `Updated verified avatar & wide banner for ${updated.ign} (UID: ${updated.uid}).`
      );
    } catch (err) {
      setReprocessError(
        err instanceof Error
          ? err.message
          : 'Could not reprocess saved screenshot. Upload a clearer Free Fire profile screenshot.'
      );
    } finally {
      setReprocessingProfile(false);
    }
  };

  // Automatically reprocess legacy pre-v3 saved screenshots once per signed-in session
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !userProfileLoaded) return;
    const ff = userProfile?.freeFireProfile;
    if (!ff || !ff.screenshotUrl) return;
    if (typeof ff.modelUsed === 'string' && ff.modelUsed.includes('#v3')) return;
    if (reprocessedAttemptedUidRef.current === user.uid) return;

    reprocessedAttemptedUidRef.current = user.uid;
    void reprocessSavedProfileNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, userProfileLoaded, userProfile?.freeFireProfile?.screenshotUrl, userProfile?.freeFireProfile?.modelUsed]);

  // Compute effective RBAC permissions
  const effectiveAccess = useMemo(() => {
    return resolveEffectiveAccess({
      isVerifiedOwner: isOwner,
      userVerified: Boolean(user?.emailVerified),
      profile: userProfile,
      roles: rbacRoles,
    });
  }, [isOwner, user?.emailVerified, userProfile, rbacRoles]);

  const permissions: RolePermissionSet = effectiveAccess.permissions;
  const hasPanelAccess = Boolean(user?.emailVerified) && (isOwner || permissions.accessPanel);

  // Resolve verified player profile linked strictly to this signed-in Firebase UID
  const activeMembers = useMemo(() => members.filter((m) => m.status === 'active'), [members]);

  const activeApplication = useMemo(
    () =>
      myMemberRequests.find((r) => r.status === 'pending' || r.status === 'under_review') || null,
    [myMemberRequests]
  );

  const latestClosedApplication = useMemo(
    () =>
      myMemberRequests.find(
        (r) => r.status === 'approved' || r.status === 'rejected' || r.status === 'cancelled'
      ) || null,
    [myMemberRequests]
  );

  const verifiedMember = useMemo(() => {
    if (!user || !user.emailVerified) return null;
    const directMatch = members.find(
      (m) => m.verified === true && m.status === 'active' && m.userUid === user.uid
    );
    if (directMatch) return directMatch;

    const approvedReq = myMemberRequests.find((r) => r.status === 'approved' && r.uid);
    if (approvedReq) {
      const reqMatch = members.find(
        (m) => m.verified === true && m.status === 'active' && m.uid === approvedReq.uid
      );
      if (reqMatch) return reqMatch;
    }
    return null;
  }, [user, members, myMemberRequests]);

  // Public listeners: guild settings, live website config & approved members
  useEffect(() => {
    if (firebaseInitError) {
      setFirestoreConnected(false);
      setFirestoreError(firebaseInitError);
      setLoadingData(false);
      return;
    }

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
      try {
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
      } catch (err) {
        if (!mounted) return;
        setFirestoreConnected(false);
        setFirestoreError(
          err instanceof Error ? err.message : 'Unable to connect to guild database.'
        );
        setLoadingData(false);
      }
    })();

    return () => {
      mounted = false;
      unsubSettings?.();
      unsubSiteConfig?.();
      unsubMembers?.();
    };
  }, []);

  // Role-gated listeners: requests, chat, audit logs, RBAC roles, users directory
  useEffect(() => {
    if (!authReady || !user || !auth.currentUser || !hasPanelAccess) {
      setOwnerPermissionError(null);
      setGuildMemberRequests([]);
      setOwnerChatMessages([]);
      setActivityLogs([]);
      setRbacRoles([]);
      setAllUsers([]);
      return;
    }

    setOwnerPermissionError(null);
    const unsubs: Array<() => void> = [];

    const handleErr = (err: Error) => {
      console.warn('Staff/Owner subscription notice:', err.message);
      setOwnerPermissionError(
        err.message.includes('PERMISSION_DENIED') || err.message.includes('insufficient permissions')
          ? 'Firestore denied access to one or more restricted resources. Verify your role permissions and refresh your session.'
          : err.message
      );
    };

    unsubs.push(
      subscribeRbacRoles(
        (list) => setRbacRoles(list),
        (err) => console.warn('RBAC roles notice:', err.message)
      )
    );

    if (isOwner || permissions.reviewApplications) {
      unsubs.push(
        subscribeGuildMemberRequests((list) => setGuildMemberRequests(list), handleErr)
      );
    } else {
      setGuildMemberRequests([]);
    }

    if (isOwner) {
      unsubs.push(subscribeOwnerChat((list) => setOwnerChatMessages(list), handleErr));
    } else {
      setOwnerChatMessages([]);
    }

    if (isOwner || permissions.viewHealth) {
      unsubs.push(subscribeActivityLogs((list) => setActivityLogs(list), handleErr));
    } else {
      setActivityLogs([]);
    }

    if (isOwner || permissions.manageUsers) {
      unsubs.push(subscribeAllUsers((list) => setAllUsers(list), handleErr));
    } else {
      setAllUsers([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    authReady,
    user,
    hasPanelAccess,
    isOwner,
    permissions.reviewApplications,
    permissions.viewHealth,
    permissions.manageUsers,
  ]);

  const signInGoogle = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      if (isNativeApp()) {
        const webClientId = firebaseConfig?.oAuthClientId?.trim();
        if (!webClientId) {
          throw new Error('Firebase Web OAuth Client ID is missing for native Android Google Sign-In.');
        }
        if (!nativeSocialInitRef.current) {
          await SocialLogin.initialize({
            google: {
              webClientId,
              mode: 'online',
              skipAuthOnlyAuthorizationAfterSignIn: true,
            },
          });
          nativeSocialInitRef.current = true;
        }
        const loginResponse = await SocialLogin.login({
          provider: 'google',
          options: {
            style: 'standard',
          },
        });
        const idToken =
          loginResponse.result.responseType === 'online' ? loginResponse.result.idToken : null;
        if (!idToken) {
          throw new Error(
            'Android Google Sign-In did not return an ID token. Verify your Android SHA-1 fingerprint and OAuth client ID in Firebase Console.'
          );
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
        return;
      }

      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      const insideIframe = typeof window !== 'undefined' && window.self !== window.top;

      if (
        !isNativeApp() &&
        !insideIframe &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirErr) {
          setAuthError(formatAuthErrorMessage(redirErr));
          return;
        }
      }
      setAuthError(formatAuthErrorMessage(error));
    } finally {
      setSigningIn(false);
    }
  };

  const signOutUser = async () => {
    setAuthError(null);
    setOwnerPermissionError(null);
    setSignOutConfirmOpen(false);
    if (user?.uid) {
      await removeChatPresence(user.uid);
    }
    if (isNativeApp()) {
      await SocialLogin.logout({ provider: 'google' }).catch(() => undefined);
    }
    await signOut(auth);
    setIsOwner(false);
    setUserProfile(null);
    setRbacRoles([]);
    setAllUsers([]);
    setGuildMemberRequests([]);
    setMyMemberRequests([]);
    setMyNotifications([]);
    setOwnerChatMessages([]);
    setActivityLogs([]);
    pageHistoryRef.current = [];
    if (activePage === 'admin' || activePage === 'my_reports' || activePage === 'account') {
      setActivePageState('home');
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

  return (
    <GuildContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        activePage,
        setActivePage,
        navigateBack,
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
        signingIn,
        isOwner,
        staffRole: effectiveAccess.staffRole,
        roleLabel: effectiveAccess.roleLabel,
        permissions: isOwner ? { ...EMPTY_PERMISSIONS, ...permissions } : permissions,
        hasPanelAccess,
        userProfile,
        rbacRoles,
        allUsers,
        myMemberRequests,
        activeApplication,
        latestClosedApplication,
        verifiedMember,
        membersLoaded,
        userProfileLoaded,
        ownerBypassedOnboarding,
        setOwnerBypassedOnboarding,
        reprocessingProfile,
        reprocessError,
        reprocessSuccessMsg,
        reprocessSavedProfileNow,
        authError,
        signInGoogle,
        signOutUser,
        firestoreConnected,
        firestoreError,
        startupError: firebaseInitError,
        ownerPermissionError,
        loadingData,
        guildSettings,
        siteConfig,
        members,
        activeMembers,
        guildMemberRequests,
        ownerChatMessages,
        activityLogs,
        myNotifications,
        unreadNotificationsCount,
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
