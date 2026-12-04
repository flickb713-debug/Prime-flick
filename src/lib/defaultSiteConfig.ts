import type { SiteConfig } from '../types/guild.ts';

export const PRIME_FLICK_GUILD_ID = '3107533949';
export const PRIME_FLICK_WHATSAPP_URL =
  'https://chat.whatsapp.com/Cp4wWC50v4DDcHShy9q9lX?s=cl&p=a&iam=2';

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  id: PRIME_FLICK_GUILD_ID,
  version: 1,
  theme: {
    accentColor: '#DC143C',
    darkBgColor: '#212121',
    sidebarBgColor: '#171717',
    cardBgColor: '#303030',
    borderColor: '#3A3A3A',
    displayFont: 'Outfit',
    bodyFont: 'Plus Jakarta Sans',
    sectionSpacing: 'normal',
    cardRadius: '2xl',
    defaultMode: 'dark',
  },
  branding: {
    brandTitle: 'PRIME FLICK',
    brandSubtitle: 'FREE FIRE MAX · PK',
    logoUrl: null,
    emblemUrl: '/src/assets/images/prime_flick_emblem_1795790121582.jpg',
    heroBannerUrl: '/src/assets/images/guild_frame_backdrop_1795790121481.jpg',
  },
  navigation: [
    { id: 'home', label: 'Home', visible: true },
    { id: 'player', label: 'Player', visible: true },
    { id: 'leaderboard', label: 'Leaderboard', visible: true },
    { id: 'chat', label: 'PRIME FLICK Chat', visible: true },
    { id: 'report', label: 'Report / Feedback', visible: true },
    { id: 'about', label: 'About', visible: true },
  ],
  sections: [
    {
      id: 'hero-showcase',
      type: 'hero',
      label: 'Hero Showcase Banner',
      visible: true,
      hero: {
        kickerText: 'Official Guild Hub · Pakistan Region (PK) · Verified Owner Management',
        gameTag: 'Free Fire MAX',
        title: 'PRIME FLICK',
        description:
          'Elite Free Fire MAX guild based in Pakistan. Managed directly by owner flickblaze7@gmail.com with weekly guild level updates and verified Monday leaderboards.',
        regionLabel: 'Pakistan (PK)',
        showStatsGrid: true,
        primaryButtonLabel: 'View Guild Players',
        primaryButtonLink: 'player',
        secondaryButtonLabel: 'Monday Leaderboard',
        secondaryButtonLink: 'leaderboard',
        overlayOpacity: 75,
      },
    },
    {
      id: 'community-channels',
      type: 'community',
      label: 'Community Channels (WhatsApp & Discord)',
      visible: true,
      community: {
        whatsappTitle: 'WhatsApp Group',
        whatsappStatus: 'Active Channel',
        whatsappDescription:
          'Connect directly with PRIME FLICK officers and squad members for custom room matches, guild glory pushes, and Pakistan regional recruitment.',
        whatsappButtonLabel: 'JOIN WHATSAPP',
        whatsappUrl: PRIME_FLICK_WHATSAPP_URL,
        discordTitle: 'Discord',
        discordStatus: 'In Preparation',
        discordDescription:
          'Dedicated voice lobbies, tournament coordination channels, and verified guild roles for PRIME FLICK members are currently being prepared.',
        discordButtonLabel: 'JOIN DISCORD',
      },
    },
  ],
  playersPage: {
    title: 'GUILD PLAYERS',
    subtitle:
      'Approved guild roster for PRIME FLICK. Click any player card to view their verified profile.',
    layout: 'grid-3',
    showRoleFilter: true,
    showGlory: true,
    showLevel: true,
    cardBgColor: null,
  },
  leaderboardPage: {
    title: 'WEEKLY MONDAY LEADERBOARD',
    subtitle: 'Updated every Monday by guild owner. Sorted from highest to lowest Glory.',
    highlightTopRank: true,
    showUid: true,
    showRole: true,
    tableBgColor: null,
  },
  aboutPage: {
    title: 'About PRIME FLICK',
    subtitle: 'Official guild identity, regional details, rules, and verified community channels.',
    policyTitle: 'Data Integrity Policy',
    policyBody:
      'All guild levels, Glory totals, player profiles, and leaderboard rankings on PRIME FLICK come strictly from verified Firestore records or an authorized server-side data provider. When live game fields are unavailable, they are labeled honestly rather than simulated.',
  },
  footer: {
    visible: true,
    copyrightText: 'PRIME FLICK · Free Fire MAX Guild (Pakistan · ID: 3107533949)',
    secondaryText: 'Managed by flickblaze7@gmail.com',
    links: [
      { label: 'WhatsApp Squad', url: PRIME_FLICK_WHATSAPP_URL },
      { label: 'Players', url: '#player' },
      { label: 'Leaderboard', url: '#leaderboard' },
    ],
  },
  maintenanceMode: false,
  maintenanceMessage:
    'PRIME FLICK is currently undergoing scheduled maintenance by the Guild Owner. Please check back shortly.',
  seo: {
    metaTitle: 'PRIME FLICK — Free Fire MAX Guild (Pakistan)',
    metaDescription:
      'Official Free Fire MAX Pakistan Guild Hub for PRIME FLICK (Guild ID: 3107533949) featuring verified roster, Glory leaderboard, and AI member registration.',
  },
};

function mergeNavigationItems(rawNav: unknown): SiteConfig['navigation'] {
  if (!Array.isArray(rawNav) || rawNav.length === 0) {
    return structuredClone(DEFAULT_SITE_CONFIG.navigation);
  }
  const existingIds = new Set(
    rawNav
      .filter((item): item is { id: SiteConfig['navigation'][number]['id']; label: string; visible: boolean } =>
        Boolean(item && typeof item === 'object' && 'id' in item)
      )
      .map((item) => item.id)
  );
  const merged = rawNav
    .filter((item): item is SiteConfig['navigation'][number] =>
      Boolean(item && typeof item === 'object' && 'id' in item)
    )
    .map((item) => ({ ...item }));

  const requiredAdditions: SiteConfig['navigation'] = [
    { id: 'chat', label: 'PRIME FLICK Chat', visible: true },
    { id: 'report', label: 'Report / Feedback', visible: true },
  ];

  for (const reqItem of requiredAdditions) {
    if (!existingIds.has(reqItem.id)) {
      const aboutIdx = merged.findIndex((n) => n.id === 'about');
      if (aboutIdx !== -1) {
        merged.splice(aboutIdx, 0, reqItem);
      } else {
        merged.push(reqItem);
      }
    }
  }
  return merged;
}

export function mergeSiteConfig(raw: Partial<SiteConfig> | null | undefined): SiteConfig {
  if (!raw) return structuredClone(DEFAULT_SITE_CONFIG);
  return {
    ...DEFAULT_SITE_CONFIG,
    ...raw,
    theme: {
      ...DEFAULT_SITE_CONFIG.theme,
      ...(raw.theme ?? {}),
    },
    branding: {
      ...DEFAULT_SITE_CONFIG.branding,
      ...(raw.branding ?? {}),
    },
    navigation: mergeNavigationItems(raw.navigation),
    sections:
      Array.isArray(raw.sections) && raw.sections.length > 0
        ? raw.sections
        : DEFAULT_SITE_CONFIG.sections,
    playersPage: {
      ...DEFAULT_SITE_CONFIG.playersPage,
      ...(raw.playersPage ?? {}),
    },
    leaderboardPage: {
      ...DEFAULT_SITE_CONFIG.leaderboardPage,
      ...(raw.leaderboardPage ?? {}),
    },
    aboutPage: {
      ...DEFAULT_SITE_CONFIG.aboutPage,
      ...(raw.aboutPage ?? {}),
    },
    footer: {
      ...DEFAULT_SITE_CONFIG.footer,
      ...(raw.footer ?? {}),
    },
    seo: {
      ...DEFAULT_SITE_CONFIG.seo,
      ...(raw.seo ?? {}),
    },
  };
}
