import type { SiteConfig } from '../types/guild';
import type { DiffFieldItem } from '../components/owner/ChangeReviewConfirmModal';

export type WebsiteEditSectionKey =
  | 'homepage'
  | 'header_nav'
  | 'logo_banner'
  | 'hero_section'
  | 'player_section'
  | 'leaderboard_section'
  | 'guild_info'
  | 'buttons_links'
  | 'footer_section'
  | 'text_content'
  | 'images_backgrounds';

export interface SiteDiffEntry extends DiffFieldItem {
  sections: WebsiteEditSectionKey[];
}

export function computeSiteConfigDiffs(live: SiteConfig, draft: SiteConfig): SiteDiffEntry[] {
  const diffs: SiteDiffEntry[] = [];

  const pushIfChanged = (
    label: string,
    beforeVal: unknown,
    afterVal: unknown,
    sections: WebsiteEditSectionKey[]
  ) => {
    const b = beforeVal === null || beforeVal === undefined ? '' : String(beforeVal);
    const a = afterVal === null || afterVal === undefined ? '' : String(afterVal);
    if (b !== a) {
      diffs.push({ label, before: b || '(Empty)', after: a || '(Empty)', sections });
    }
  };

  // Branding & Header
  pushIfChanged('Brand Title', live.branding.brandTitle, draft.branding.brandTitle, [
    'header_nav',
    'text_content',
  ]);
  pushIfChanged('Brand Subtitle', live.branding.brandSubtitle, draft.branding.brandSubtitle, [
    'header_nav',
    'text_content',
  ]);
  pushIfChanged(
    'Header / Sidebar Logo',
    live.branding.logoUrl ? 'Custom Logo' : 'Default Crest',
    draft.branding.logoUrl ? 'Custom Logo' : 'Default Crest',
    ['logo_banner', 'images_backgrounds']
  );
  pushIfChanged(
    'Guild Emblem Artwork',
    live.branding.emblemUrl,
    draft.branding.emblemUrl,
    ['logo_banner', 'images_backgrounds']
  );
  pushIfChanged(
    'Home Hero Banner',
    live.branding.heroBannerUrl,
    draft.branding.heroBannerUrl,
    ['logo_banner', 'images_backgrounds']
  );

  // Navigation
  draft.navigation.forEach((nav, idx) => {
    const prev = live.navigation[idx];
    if (!prev || prev.label !== nav.label || prev.visible !== nav.visible || prev.id !== nav.id) {
      pushIfChanged(
        `Navigation Item (${nav.id})`,
        prev ? `${prev.label} (${prev.visible ? 'Visible' : 'Hidden'})` : 'None',
        `${nav.label} (${nav.visible ? 'Visible' : 'Hidden'})`,
        ['header_nav']
      );
    }
  });

  // Hero section
  const liveHero = live.sections.find((s) => s.type === 'hero')?.hero;
  const draftHero = draft.sections.find((s) => s.type === 'hero')?.hero;
  if (liveHero && draftHero) {
    pushIfChanged('Hero Top Tagline', liveHero.kickerText, draftHero.kickerText, [
      'hero_section',
      'text_content',
    ]);
    pushIfChanged('Hero Title', liveHero.title, draftHero.title, [
      'hero_section',
      'text_content',
    ]);
    pushIfChanged('Hero Description', liveHero.description, draftHero.description, [
      'hero_section',
      'text_content',
    ]);
    pushIfChanged('Hero Game Tag', liveHero.gameTag, draftHero.gameTag, ['hero_section']);
    pushIfChanged('Hero Region Label', liveHero.regionLabel, draftHero.regionLabel, [
      'hero_section',
      'guild_info',
    ]);
    pushIfChanged('Hero Stats Grid', liveHero.showStatsGrid, draftHero.showStatsGrid, [
      'hero_section',
      'guild_info',
    ]);
    pushIfChanged(
      'Hero Primary Button Label',
      liveHero.primaryButtonLabel,
      draftHero.primaryButtonLabel,
      ['buttons_links', 'hero_section']
    );
    pushIfChanged(
      'Hero Primary Button Link',
      liveHero.primaryButtonLink,
      draftHero.primaryButtonLink,
      ['buttons_links']
    );
    pushIfChanged(
      'Hero Secondary Button Label',
      liveHero.secondaryButtonLabel,
      draftHero.secondaryButtonLabel,
      ['buttons_links', 'hero_section']
    );
    pushIfChanged(
      'Hero Secondary Button Link',
      liveHero.secondaryButtonLink,
      draftHero.secondaryButtonLink,
      ['buttons_links']
    );
    pushIfChanged(
      'Hero Overlay Darkness',
      `${liveHero.overlayOpacity}%`,
      `${draftHero.overlayOpacity}%`,
      ['images_backgrounds', 'hero_section']
    );
  }

  // Homepage Sections Structure
  const liveSecSummary = live.sections.map((s) => `${s.id}:${s.visible}:${s.label}`).join('|');
  const draftSecSummary = draft.sections.map((s) => `${s.id}:${s.visible}:${s.label}`).join('|');
  if (liveSecSummary !== draftSecSummary) {
    pushIfChanged(
      'Homepage Sections Layout / Order',
      `${live.sections.length} sections`,
      `${draft.sections.length} sections (Modified)`,
      ['homepage']
    );
  } else {
    const liveCustom = JSON.stringify(live.sections.filter((s) => s.type === 'custom'));
    const draftCustom = JSON.stringify(draft.sections.filter((s) => s.type === 'custom'));
    if (liveCustom !== draftCustom) {
      pushIfChanged('Homepage Custom Sections', 'Original Content', 'Edited Custom Content', [
        'homepage',
        'text_content',
      ]);
    }
  }

  // Community / Guild Info
  const liveComm = live.sections.find((s) => s.type === 'community')?.community;
  const draftComm = draft.sections.find((s) => s.type === 'community')?.community;
  if (liveComm && draftComm) {
    pushIfChanged('WhatsApp Card Title', liveComm.whatsappTitle, draftComm.whatsappTitle, [
      'guild_info',
      'text_content',
    ]);
    pushIfChanged(
      'WhatsApp Description',
      liveComm.whatsappDescription,
      draftComm.whatsappDescription,
      ['guild_info', 'text_content']
    );
    pushIfChanged(
      'WhatsApp Button Label',
      liveComm.whatsappButtonLabel,
      draftComm.whatsappButtonLabel,
      ['buttons_links']
    );
    pushIfChanged('WhatsApp Invite URL', liveComm.whatsappUrl, draftComm.whatsappUrl, [
      'buttons_links',
    ]);
    pushIfChanged('Discord Card Title', liveComm.discordTitle, draftComm.discordTitle, [
      'guild_info',
      'text_content',
    ]);
    pushIfChanged(
      'Discord Description',
      liveComm.discordDescription,
      draftComm.discordDescription,
      ['guild_info', 'text_content']
    );
    pushIfChanged(
      'Discord Button Label',
      liveComm.discordButtonLabel,
      draftComm.discordButtonLabel,
      ['buttons_links']
    );
  }

  // Players Section Page
  pushIfChanged('Players Page Title', live.playersPage.title, draft.playersPage.title, [
    'player_section',
    'text_content',
  ]);
  pushIfChanged('Players Page Subtitle', live.playersPage.subtitle, draft.playersPage.subtitle, [
    'player_section',
    'text_content',
  ]);
  pushIfChanged('Players Layout Mode', live.playersPage.layout, draft.playersPage.layout, [
    'player_section',
  ]);
  pushIfChanged(
    'Players Role Filter Visibility',
    live.playersPage.showRoleFilter,
    draft.playersPage.showRoleFilter,
    ['player_section']
  );
  pushIfChanged(
    'Players Show Level',
    live.playersPage.showLevel,
    draft.playersPage.showLevel,
    ['player_section']
  );
  pushIfChanged(
    'Players Show Glory',
    live.playersPage.showGlory,
    draft.playersPage.showGlory,
    ['player_section']
  );

  // Leaderboard Page
  pushIfChanged('Leaderboard Title', live.leaderboardPage.title, draft.leaderboardPage.title, [
    'leaderboard_section',
    'text_content',
  ]);
  pushIfChanged(
    'Leaderboard Subtitle',
    live.leaderboardPage.subtitle,
    draft.leaderboardPage.subtitle,
    ['leaderboard_section', 'text_content']
  );
  pushIfChanged(
    'Leaderboard Highlight #1 Rank',
    live.leaderboardPage.highlightTopRank,
    draft.leaderboardPage.highlightTopRank,
    ['leaderboard_section']
  );
  pushIfChanged(
    'Leaderboard Show UID',
    live.leaderboardPage.showUid,
    draft.leaderboardPage.showUid,
    ['leaderboard_section']
  );
  pushIfChanged(
    'Leaderboard Show Role',
    live.leaderboardPage.showRole,
    draft.leaderboardPage.showRole,
    ['leaderboard_section']
  );

  // About / Guild Information
  pushIfChanged('About Page Title', live.aboutPage.title, draft.aboutPage.title, [
    'guild_info',
    'text_content',
  ]);
  pushIfChanged('About Page Subtitle', live.aboutPage.subtitle, draft.aboutPage.subtitle, [
    'guild_info',
    'text_content',
  ]);
  pushIfChanged(
    'About Policy Heading',
    live.aboutPage.policyTitle,
    draft.aboutPage.policyTitle,
    ['guild_info', 'text_content']
  );
  pushIfChanged('About Policy Body', live.aboutPage.policyBody, draft.aboutPage.policyBody, [
    'guild_info',
    'text_content',
  ]);

  // Footer
  pushIfChanged('Footer Visible', live.footer.visible, draft.footer.visible, ['footer_section']);
  pushIfChanged(
    'Footer Copyright Text',
    live.footer.copyrightText,
    draft.footer.copyrightText,
    ['footer_section', 'text_content']
  );
  pushIfChanged(
    'Footer Secondary Text',
    live.footer.secondaryText,
    draft.footer.secondaryText,
    ['footer_section', 'text_content']
  );
  if (JSON.stringify(live.footer.links) !== JSON.stringify(draft.footer.links)) {
    pushIfChanged(
      'Footer Links',
      `${live.footer.links.length} links`,
      `${draft.footer.links.length} links (Modified)`,
      ['footer_section', 'buttons_links']
    );
  }

  // Backgrounds & Theme
  pushIfChanged('Accent Color', live.theme.accentColor, draft.theme.accentColor, [
    'images_backgrounds',
  ]);
  pushIfChanged('Background Color', live.theme.darkBgColor, draft.theme.darkBgColor, [
    'images_backgrounds',
  ]);
  pushIfChanged('Sidebar Background', live.theme.sidebarBgColor, draft.theme.sidebarBgColor, [
    'images_backgrounds',
  ]);
  pushIfChanged('Card Surface Color', live.theme.cardBgColor, draft.theme.cardBgColor, [
    'images_backgrounds',
  ]);
  pushIfChanged('Display Font', live.theme.displayFont, draft.theme.displayFont, ['homepage']);
  pushIfChanged('Body Font', live.theme.bodyFont, draft.theme.bodyFont, ['homepage']);
  pushIfChanged('Section Spacing', live.theme.sectionSpacing, draft.theme.sectionSpacing, [
    'homepage',
  ]);
  pushIfChanged('Card Radius', live.theme.cardRadius, draft.theme.cardRadius, ['homepage']);

  // SEO & Maintenance
  pushIfChanged('Meta Title', live.seo.metaTitle, draft.seo.metaTitle, ['text_content']);
  pushIfChanged('Meta Description', live.seo.metaDescription, draft.seo.metaDescription, [
    'text_content',
  ]);
  pushIfChanged('Maintenance Mode', live.maintenanceMode, draft.maintenanceMode, ['homepage']);

  return diffs;
}
