import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CopyPlus,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  History,
  Image as ImageIcon,
  Layers,
  Layout,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Navigation,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Shield,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  Users,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import { mergeSiteConfig } from '../lib/defaultSiteConfig';
import {
  loadSiteDraftOwner,
  publishSiteConfigOwner,
  saveSiteDraftOwner,
  uploadImageAsset,
} from '../lib/guildService';
import { computeSiteConfigDiffs, type WebsiteEditSectionKey } from '../lib/siteConfigDiff';
import type {
  BodyFontOption,
  DisplayFontOption,
  HomeSection,
  NavPage,
  SiteConfig,
  SiteVersionSnapshot,
} from '../types/guild';
import { AboutPage } from './AboutPage';
import { GroupChatPage } from './GroupChatPage';
import { HomePage } from './HomePage';
import { LeaderboardPage } from './LeaderboardPage';
import { PlayerPage } from './PlayerPage';
import { PrimeFlickWideLogo } from './PrimeFlickLogo';
import { ReportCenterPage } from './ReportCenterPage';
import { Sidebar } from './Sidebar';
import { SiteFooter } from './SiteFooter';
import { ChangeReviewConfirmModal } from './owner/ChangeReviewConfirmModal';

interface VisualSiteEditorProps {
  initialTarget?: string | null;
  onDirtyChange?: (dirty: boolean) => void;
}

const DISPLAY_FONTS: DisplayFontOption[] = [
  'Outfit',
  'Plus Jakarta Sans',
  'Manrope',
  'Archivo',
  'Oswald',
];

const BODY_FONTS: BodyFontOption[] = ['Plus Jakarta Sans', 'DM Sans', 'Manrope', 'Public Sans'];

const WEBSITE_EDIT_OPTIONS: Array<{
  key: WebsiteEditSectionKey;
  label: string;
  previewPage?: NavPage;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'homepage', label: 'Homepage', previewPage: 'home', icon: Layout },
  { key: 'header_nav', label: 'Header and Navigation', icon: Navigation },
  { key: 'logo_banner', label: 'Logo and Banner', previewPage: 'home', icon: ImageIcon },
  { key: 'hero_section', label: 'Hero Section', previewPage: 'home', icon: Sparkles },
  { key: 'player_section', label: 'Player Section', previewPage: 'player', icon: Users },
  { key: 'leaderboard_section', label: 'Leaderboard', previewPage: 'leaderboard', icon: Trophy },
  { key: 'guild_info', label: 'Guild Information', previewPage: 'about', icon: Shield },
  { key: 'buttons_links', label: 'Buttons and Links', previewPage: 'home', icon: Link2 },
  { key: 'footer_section', label: 'Footer', icon: Layers },
  { key: 'text_content', label: 'Text and Content', icon: FileText },
  { key: 'images_backgrounds', label: 'Images and Backgrounds', icon: Palette },
];

async function compressFileToDataUrl(file: File, maxDim = 1400): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = raw;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return raw;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function VisualSiteEditor({ initialTarget = null, onDirtyChange }: VisualSiteEditorProps) {
  const { siteConfig: liveConfig } = useGuild();

  const [draft, setDraft] = useState<SiteConfig>(() => mergeSiteConfig(liveConfig));
  const [history, setHistory] = useState<SiteVersionSnapshot[]>([]);
  const [undoStack, setUndoStack] = useState<SiteConfig[]>([]);
  const [redoStack, setRedoStack] = useState<SiteConfig[]>([]);

  const [loadingDraft, setLoadingDraft] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [fullscreen, setFullscreen] = useState(false);
  const [previewPage, setPreviewPage] = useState<NavPage>('home');
  const [activeOption, setActiveOption] = useState<WebsiteEditSectionKey>('homepage');
  const [selectedCustomSecId, setSelectedCustomSecId] = useState<string | null>(null);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showVersionsModal, setShowVersionsModal] = useState(false);
  const [confirmSaveModal, setConfirmSaveModal] = useState(false);

  const diffEntries = useMemo(() => computeSiteConfigDiffs(liveConfig, draft), [liveConfig, draft]);
  const isDirty = diffEntries.length > 0;

  const changedSectionsSet = useMemo(() => {
    const s = new Set<WebsiteEditSectionKey>();
    for (const d of diffEntries) {
      for (const sec of d.sections) s.add(sec);
    }
    return s;
  }, [diffEntries]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget === 'players_page') {
      setActiveOption('player_section');
      setPreviewPage('player');
    } else if (initialTarget === 'leaderboard_page') {
      setActiveOption('leaderboard_section');
      setPreviewPage('leaderboard');
    } else if (initialTarget === 'about_page') {
      setActiveOption('guild_info');
      setPreviewPage('about');
    } else if (initialTarget === 'branding') {
      setActiveOption('logo_banner');
    } else if (initialTarget === 'navigation') {
      setActiveOption('header_nav');
    } else if (initialTarget === 'footer') {
      setActiveOption('footer_section');
    } else if (initialTarget === 'section:hero-showcase') {
      setActiveOption('hero_section');
      setPreviewPage('home');
    }
  }, [initialTarget]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await loadSiteDraftOwner();
        if (!mounted) return;
        setDraft(res.draft);
        setHistory(res.history);
      } catch (err) {
        if (!mounted) return;
        setNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to load draft configuration.',
        });
      } finally {
        if (mounted) setLoadingDraft(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const applyDraftChange = (updater: (prev: SiteConfig) => SiteConfig) => {
    setDraft((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-24), prev]);
      setRedoStack([]);
      return next;
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, draft]);
    setUndoStack((u) => u.slice(0, -1));
    setDraft(previous);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, draft]);
    setRedoStack((r) => r.slice(0, -1));
    setDraft(next);
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setNotice(null);
    try {
      await saveSiteDraftOwner(draft, history);
      setNotice({
        type: 'ok',
        text: 'Draft saved to Firebase. Click SAVE to publish changes live.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save draft.' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleConfirmPublish = async () => {
    setPublishing(true);
    setNotice(null);
    try {
      const nextHistory = await publishSiteConfigOwner(draft, history);
      setHistory(nextHistory);
      setDraft((d) => ({ ...d, version: (d.version || 1) + 1 }));
      setConfirmSaveModal(false);
      setNotice({
        type: 'ok',
        text: 'Website changes saved and published live to public PRIME FLICK!',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish website.',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleCancelAll = async () => {
    const reverted = mergeSiteConfig(liveConfig);
    setUndoStack((u) => [...u.slice(-24), draft]);
    setDraft(reverted);
    setSelectedCustomSecId(null);
    try {
      await saveSiteDraftOwner(reverted, history);
    } catch {
      // ignore non-fatal draft clear
    }
    setNotice({
      type: 'ok',
      text: 'All unsaved Website Edit changes cancelled and original live website restored.',
    });
  };

  const handleRestoreSnapshot = (snap: SiteVersionSnapshot) => {
    applyDraftChange(() => mergeSiteConfig(snap.config));
    setShowVersionsModal(false);
    setNotice({
      type: 'ok',
      text: `Restored snapshot v${snap.version} into editor. Click SAVE to publish live.`,
    });
  };

  const handleUploadAsset = async (
    file: File | undefined,
    key: string,
    onDone: (url: string) => void
  ) => {
    if (!file) return;
    setUploadingKey(key);
    setNotice(null);
    try {
      const dataUrl = await compressFileToDataUrl(file);
      const url = await uploadImageAsset(dataUrl, 'site-assets', key);
      if (!url) throw new Error('Image could not be stored.');
      onDone(url);
      setNotice({ type: 'ok', text: 'Image uploaded and updated in live preview.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Image upload failed.' });
    } finally {
      setUploadingKey(null);
    }
  };

  const handlePreviewTargetClick = (targetId: string) => {
    if (targetId === 'branding') {
      setActiveOption('logo_banner');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId === 'navigation') {
      setActiveOption('header_nav');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId === 'players_page') {
      setActiveOption('player_section');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId === 'leaderboard_page') {
      setActiveOption('leaderboard_section');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId === 'about_page') {
      setActiveOption('guild_info');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId === 'footer') {
      setActiveOption('footer_section');
      setSelectedCustomSecId(null);
      return;
    }
    if (targetId.startsWith('section:')) {
      const secId = targetId.slice('section:'.length);
      const found = draft.sections.find((s) => s.id === secId);
      if (found?.type === 'hero') {
        setActiveOption('hero_section');
        setSelectedCustomSecId(null);
      } else if (found?.type === 'community') {
        setActiveOption('guild_info');
        setSelectedCustomSecId(null);
      } else if (found?.type === 'custom') {
        setActiveOption('homepage');
        setSelectedCustomSecId(secId);
      }
    }
  };

  // --- Home Section Operations ---
  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= draft.sections.length || from === to) return;
    applyDraftChange((prev) => {
      const next = [...prev.sections];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return { ...prev, sections: next };
    });
  };

  const toggleSectionVisible = (id: string) => {
    applyDraftChange((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s)),
    }));
  };

  const duplicateSection = (sec: HomeSection) => {
    const newId = `custom-${Date.now()}`;
    const copy: HomeSection =
      sec.type === 'custom' && sec.custom
        ? {
            id: newId,
            type: 'custom',
            label: `${sec.label} (Copy)`,
            visible: true,
            custom: { ...sec.custom },
          }
        : sec.type === 'hero' && sec.hero
          ? {
              id: newId,
              type: 'custom',
              label: `Custom Banner (${sec.hero.title})`,
              visible: true,
              custom: {
                kicker: sec.hero.kickerText,
                heading: sec.hero.title,
                body: sec.hero.description,
                imageUrl: draft.branding.heroBannerUrl,
                buttonLabel: sec.hero.primaryButtonLabel,
                buttonLink: sec.hero.primaryButtonLink,
                layout: 'banner',
                backgroundColor: draft.theme.cardBgColor,
              },
            }
          : {
              id: newId,
              type: 'custom',
              label: `${sec.label} (Copy)`,
              visible: true,
              custom: {
                kicker: 'PRIME FLICK',
                heading: 'Guild Announcement',
                body: 'Add tournament announcements, recruitment rules, or squad updates here.',
                imageUrl: null,
                buttonLabel: 'View Players',
                buttonLink: 'player',
                layout: 'centered',
                backgroundColor: draft.theme.cardBgColor,
              },
            };

    applyDraftChange((prev) => ({ ...prev, sections: [...prev.sections, copy] }));
    setActiveOption('homepage');
    setSelectedCustomSecId(newId);
    setPreviewPage('home');
  };

  const addNewSection = () => {
    const newId = `custom-${Date.now()}`;
    const newSec: HomeSection = {
      id: newId,
      type: 'custom',
      label: 'Custom Feature Section',
      visible: true,
      custom: {
        kicker: 'GUILD UPDATE',
        heading: 'Join the Weekly Glory Push',
        body: 'Squad rooms and ranked glory pushes run daily in Pakistan region. Verified members rank on the Monday leaderboard.',
        imageUrl: null,
        buttonLabel: 'Explore Leaderboard',
        buttonLink: 'leaderboard',
        layout: 'centered',
        backgroundColor: draft.theme.cardBgColor,
      },
    };
    applyDraftChange((prev) => ({ ...prev, sections: [...prev.sections, newSec] }));
    setActiveOption('homepage');
    setSelectedCustomSecId(newId);
    setPreviewPage('home');
  };

  const deleteSection = (id: string) => {
    setConfirmDeleteId(null);
    applyDraftChange((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.id !== id),
    }));
    if (selectedCustomSecId === id) setSelectedCustomSecId(null);
  };

  const heroSec = draft.sections.find((s) => s.type === 'hero');
  const communitySec = draft.sections.find((s) => s.type === 'community');
  const selectedCustomSec = selectedCustomSecId
    ? draft.sections.find((s) => s.id === selectedCustomSecId && s.type === 'custom') || null
    : null;

  const viewportWidthClass =
    viewport === 'mobile'
      ? 'w-[390px] max-w-full mx-auto'
      : viewport === 'tablet'
        ? 'w-[768px] max-w-full mx-auto'
        : 'w-full';

  if (loadingDraft) {
    return (
      <div className="p-12 flex items-center justify-center gap-3 text-sm text-[#A1A1AA]">
        <Loader2 className="w-5 h-5 animate-spin text-[#DC143C]" />
        <span>Loading Full Website Visual Editor...</span>
      </div>
    );
  }

  const previewTargetId =
    activeOption === 'logo_banner'
      ? 'branding'
      : activeOption === 'header_nav'
        ? 'navigation'
        : activeOption === 'player_section'
          ? 'players_page'
          : activeOption === 'leaderboard_section'
            ? 'leaderboard_page'
            : activeOption === 'footer_section'
              ? 'footer'
              : activeOption === 'hero_section' && heroSec
                ? `section:${heroSec.id}`
                : activeOption === 'guild_info'
                  ? 'about_page'
                  : selectedCustomSecId
                    ? `section:${selectedCustomSecId}`
                    : null;

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-[75] bg-[#141416] flex flex-col overflow-hidden'
          : 'flex flex-col bg-[#141416] rounded-2xl border border-[#3A3A3A] overflow-hidden min-h-[760px]'
      }
    >
      {/* Top Toolbar */}
      <div className="px-4 py-3 bg-[#171717] border-b border-[#3A3A3A] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {fullscreen && (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="px-3 py-1.5 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#212121] border border-[#3A3A3A]">
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                mode === 'edit' ? 'bg-[#DC143C] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Mode</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                mode === 'preview' ? 'bg-[#DC143C] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Live Preview</span>
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#212121] border border-[#3A3A3A]">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Desktop preview"
              className={`p-1.5 rounded-lg cursor-pointer ${
                viewport === 'desktop' ? 'bg-[#303030] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Monitor className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              title="Tablet preview"
              className={`p-1.5 rounded-lg cursor-pointer ${
                viewport === 'tablet' ? 'bg-[#303030] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Tablet className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Mobile preview"
              className={`p-1.5 rounded-lg cursor-pointer ${
                viewport === 'mobile' ? 'bg-[#303030] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Smartphone className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="px-3 py-1.5 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {fullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-[#DC143C]" />
                <span>Exit Full Screen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-[#DC143C]" />
                <span>Open in Full Screen</span>
              </>
            )}
          </button>

          {isDirty && (
            <span className="px-2.5 py-1 rounded-lg bg-[#DC143C]/15 border border-[#DC143C]/45 text-[11px] font-semibold text-red-200 inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[#DC143C]" />
              <span>{diffEntries.length} Unsaved Change{diffEntries.length === 1 ? '' : 's'}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo"
            className="p-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo"
            className="p-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowVersionsModal(true)}
            className="px-3 py-1.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs text-[#D4D4D8] hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Versions</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveDraft()}
            disabled={savingDraft}
            className="px-3 py-1.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            disabled={!isDirty || publishing}
            onClick={() => void handleCancelAll()}
            className="px-4 py-1.5 rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] disabled:opacity-40 text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
          >
            CANCEL
          </button>

          <button
            type="button"
            disabled={!isDirty || publishing}
            onClick={() => setConfirmSaveModal(true)}
            className="px-4 py-1.5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-45 text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
          >
            SAVE
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 text-xs border-b flex items-center justify-between ${
            notice.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Three-Pane Visual Builder */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[250px_1fr_340px] min-h-0 overflow-hidden">
        {/* LEFT PANE: 11 Website Edit Options + Page Switcher */}
        {mode === 'edit' && (
          <div className="bg-[#171717] border-b lg:border-b-0 lg:border-r border-[#3A3A3A] p-3.5 overflow-y-auto space-y-5">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-2">
                Website Edit Sections (11)
              </div>
              <div className="space-y-1">
                {WEBSITE_EDIT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = activeOption === opt.key;
                  const changed = changedSectionsSet.has(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setActiveOption(opt.key);
                        setSelectedCustomSecId(null);
                        if (opt.previewPage) setPreviewPage(opt.previewPage);
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 cursor-pointer text-left transition-colors ${
                        active
                          ? 'bg-[#DC143C] text-white shadow-md shadow-[#DC143C]/20'
                          : 'bg-[#212121] border border-[#2C2C32] text-[#D4D4D8] hover:border-[#DC143C]/60 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {changed && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                            active ? 'bg-white text-[#DC143C]' : 'bg-[#DC143C]/25 text-[#DC143C]'
                          }`}
                        >
                          Changed
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA] mb-2">
                Preview Page Switch
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(['home', 'player', 'leaderboard', 'chat', 'report', 'about'] as NavPage[]).map((pg) => (
                  <button
                    key={pg}
                    type="button"
                    onClick={() => setPreviewPage(pg)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer border ${
                      previewPage === pg
                        ? 'bg-[#303030] border-[#DC143C] text-white'
                        : 'bg-[#212121] border-[#3A3A3A] text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {pg === 'player' ? 'Players' : pg}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* CENTER PANE: Real Public PRIME FLICK Website Live Render */}
        <div
          className={`bg-[#0E0E10] p-3 sm:p-5 overflow-auto ${
            mode === 'preview' ? 'lg:col-span-3' : ''
          }`}
        >
          <div
            style={{
              backgroundColor: draft.theme.darkBgColor || '#212121',
              fontFamily: `'${draft.theme.bodyFont || 'Plus Jakarta Sans'}', system-ui, sans-serif`,
            }}
            className={`${viewportWidthClass} min-h-[680px] rounded-2xl border border-[#3A3A3A] shadow-2xl overflow-hidden flex text-white transition-all`}
          >
            {viewport === 'desktop' && (
              <Sidebar
                previewConfig={draft}
                editorActive={mode === 'edit'}
                selectedTargetId={previewTargetId}
                onSelectEditorTarget={handlePreviewTargetClick}
                embeddedPreview
                activePreviewPage={previewPage}
                onNavigatePreview={setPreviewPage}
              />
            )}

            <div className="flex-1 min-w-0 flex flex-col">
              <header className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-[#3A3A3A] bg-black/20">
                <div
                  onClick={mode === 'edit' ? () => setActiveOption('logo_banner') : undefined}
                  className={mode === 'edit' ? 'cursor-pointer' : ''}
                >
                  <PrimeFlickWideLogo
                    branding={draft.branding}
                    accentColor={draft.theme.accentColor}
                  />
                </div>
                <span className="text-[10px] font-mono px-2 py-1 rounded bg-black/40 border border-[#3A3A3A] text-[#A1A1AA]">
                  {mode === 'edit' ? 'CLICK ANY ELEMENT TO EDIT' : 'LIVE WEBSITE PREVIEW'}
                </span>
              </header>

              <div className="flex-1 p-4 sm:p-6">
                {previewPage === 'home' && (
                  <HomePage
                    previewConfig={draft}
                    editorActive={mode === 'edit'}
                    selectedTargetId={previewTargetId}
                    onSelectEditorTarget={handlePreviewTargetClick}
                    onNavigatePreview={setPreviewPage}
                  />
                )}
                {previewPage === 'player' && (
                  <PlayerPage
                    previewConfig={draft}
                    editorActive={mode === 'edit'}
                    selectedTargetId={previewTargetId}
                    onSelectEditorTarget={handlePreviewTargetClick}
                  />
                )}
                {previewPage === 'leaderboard' && (
                  <LeaderboardPage
                    previewConfig={draft}
                    editorActive={mode === 'edit'}
                    selectedTargetId={previewTargetId}
                    onSelectEditorTarget={handlePreviewTargetClick}
                  />
                )}
                {previewPage === 'chat' && <GroupChatPage />}
                {previewPage === 'report' && <ReportCenterPage />}
                {previewPage === 'about' && (
                  <AboutPage
                    previewConfig={draft}
                    editorActive={mode === 'edit'}
                    selectedTargetId={previewTargetId}
                    onSelectEditorTarget={handlePreviewTargetClick}
                  />
                )}

                <SiteFooter
                  previewConfig={draft}
                  editorActive={mode === 'edit'}
                  selectedTargetId={previewTargetId}
                  onSelectEditorTarget={handlePreviewTargetClick}
                  onNavigatePreview={setPreviewPage}
                />
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: Dedicated Inspector for Each of the 11 Website Edit Options */}
        {mode === 'edit' && (
          <div className="bg-[#171717] border-t lg:border-t-0 lg:border-l border-[#3A3A3A] p-4 overflow-y-auto space-y-5">
            {/* 1. HOMEPAGE */}
            {activeOption === 'homepage' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                    1. Homepage Layout & Sections
                  </h4>
                  <button
                    type="button"
                    onClick={addNewSection}
                    className="px-2.5 py-1 rounded-lg bg-[#DC143C] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Section</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {draft.sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) moveSection(dragIndex, idx);
                        setDragIndex(null);
                      }}
                      className={`p-2.5 rounded-xl border transition-colors ${
                        selectedCustomSecId === sec.id
                          ? 'bg-[#25252A] border-[#DC143C]'
                          : 'bg-[#212121] border-[#3A3A3A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewPage('home');
                            if (sec.type === 'hero') setActiveOption('hero_section');
                            else if (sec.type === 'community') setActiveOption('guild_info');
                            else setSelectedCustomSecId(sec.id);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <GripVertical className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <span className="text-xs font-medium text-white truncate">
                            {sec.label}
                          </span>
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => moveSection(idx, idx - 1)}
                          disabled={idx === 0}
                          className="p-1 rounded hover:bg-[#303030] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(idx, idx + 1)}
                          disabled={idx === draft.sections.length - 1}
                          className="p-1 rounded hover:bg-[#303030] text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSectionVisible(sec.id)}
                          className="p-1 rounded hover:bg-[#303030] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          {sec.visible ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3 text-amber-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateSection(sec)}
                          className="p-1 rounded hover:bg-[#303030] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <CopyPlus className="w-3 h-3" />
                        </button>
                        {sec.type === 'custom' && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(sec.id)}
                            className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Selected custom section editor */}
                {selectedCustomSec?.custom && (
                  <div className="p-3 rounded-xl bg-[#212121] border border-[#DC143C]/45 space-y-2.5">
                    <div className="text-xs font-bold text-white">
                      Edit: {selectedCustomSec.label}
                    </div>
                    <input
                      type="text"
                      value={selectedCustomSec.custom.heading}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === selectedCustomSec.id && s.custom
                              ? { ...s, custom: { ...s.custom, heading: e.target.value } }
                              : s
                          ),
                        }))
                      }
                      placeholder="Heading"
                      className="w-full px-3 py-1.5 rounded-lg bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                    />
                    <textarea
                      rows={3}
                      value={selectedCustomSec.custom.body}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === selectedCustomSec.id && s.custom
                              ? { ...s, custom: { ...s.custom, body: e.target.value } }
                              : s
                          ),
                        }))
                      }
                      placeholder="Section content"
                      className="w-full px-3 py-1.5 rounded-lg bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                    />
                  </div>
                )}

                <hr className="border-[#2F2F35]" />

                <div className="space-y-2.5">
                  <div className="text-[11px] font-mono uppercase text-[#A1A1AA]">
                    Typography & Spacing
                  </div>
                  <label className="block text-xs text-[#A1A1AA]">
                    Heading Font
                    <select
                      value={draft.theme.displayFont}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          theme: {
                            ...prev.theme,
                            displayFont: e.target.value as DisplayFontOption,
                          },
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    >
                      {DISPLAY_FONTS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-[#A1A1AA]">
                    Body Font
                    <select
                      value={draft.theme.bodyFont}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          theme: { ...prev.theme, bodyFont: e.target.value as BodyFontOption },
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    >
                      {BODY_FONTS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-[#A1A1AA]">
                    Section Spacing
                    <select
                      value={draft.theme.sectionSpacing}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          theme: {
                            ...prev.theme,
                            sectionSpacing: e.target.value as 'compact' | 'normal' | 'relaxed',
                          },
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    >
                      <option value="compact">Compact</option>
                      <option value="normal">Normal</option>
                      <option value="relaxed">Relaxed</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between text-xs text-white p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A]">
                    <span>Maintenance Mode</span>
                    <input
                      type="checkbox"
                      checked={draft.maintenanceMode}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          maintenanceMode: e.target.checked,
                        }))
                      }
                    />
                  </label>
                </div>
              </div>
            )}

            {/* 2. HEADER AND NAVIGATION */}
            {activeOption === 'header_nav' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  2. Header & Navigation
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  Header Brand Title
                  <input
                    type="text"
                    value={draft.branding.brandTitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        branding: { ...prev.branding, brandTitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Header Subtitle
                  <input
                    type="text"
                    value={draft.branding.brandSubtitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        branding: { ...prev.branding, brandSubtitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>

                <div className="text-[11px] font-mono uppercase text-[#A1A1AA] pt-2">
                  Navigation Menu Links
                </div>
                {draft.navigation.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={item.label}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          navigation: prev.navigation.map((n) =>
                            n.id === item.id ? { ...n, label: e.target.value } : n
                          ),
                        }))
                      }
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          navigation: prev.navigation.map((n) =>
                            n.id === item.id ? { ...n, visible: !n.visible } : n
                          ),
                        }))
                      }
                      className="p-1.5 rounded-lg bg-[#171717] cursor-pointer"
                    >
                      {item.visible ? (
                        <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-zinc-500" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() =>
                        applyDraftChange((prev) => {
                          const next = [...prev.navigation];
                          const [moved] = next.splice(idx, 1);
                          next.splice(idx - 1, 0, moved);
                          return { ...prev, navigation: next };
                        })
                      }
                      className="p-1 text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* 3. LOGO AND BANNER */}
            {activeOption === 'logo_banner' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  3. Logo & Banner Manager
                </h4>
                {[
                  { key: 'logoUrl' as const, label: 'Header / Sidebar Logo' },
                  { key: 'emblemUrl' as const, label: 'Guild Emblem Artwork' },
                  { key: 'heroBannerUrl' as const, label: 'Hero Showcase Banner' },
                ].map((asset) => (
                  <div
                    key={asset.key}
                    className="p-3 rounded-xl bg-[#212121] border border-[#3A3A3A] space-y-2"
                  >
                    <div className="text-xs font-medium text-white">{asset.label}</div>
                    {draft.branding[asset.key] && (
                      <img
                        src={resolvePublicAssetUrl(draft.branding[asset.key]) || ''}
                        alt={asset.label}
                        className="w-full h-24 object-cover rounded-lg border border-[#3A3A3A]"
                      />
                    )}
                    <div className="flex gap-2">
                      <label className="flex-1 px-3 py-1.5 rounded-lg bg-[#303030] hover:bg-[#3A3A3A] text-[11px] font-semibold text-white text-center cursor-pointer inline-flex items-center justify-center gap-1.5">
                        {uploadingKey === asset.key ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Upload className="w-3 h-3 text-[#DC143C]" />
                        )}
                        <span>{draft.branding[asset.key] ? 'Replace' : 'Upload'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) =>
                            void handleUploadAsset(e.target.files?.[0], asset.key, (url) =>
                              applyDraftChange((prev) => ({
                                ...prev,
                                branding: { ...prev.branding, [asset.key]: url },
                              }))
                            )
                          }
                          className="hidden"
                        />
                      </label>
                      {draft.branding[asset.key] && (
                        <button
                          type="button"
                          onClick={() =>
                            applyDraftChange((prev) => ({
                              ...prev,
                              branding: { ...prev.branding, [asset.key]: null },
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-400 text-[11px] cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 4. HERO SECTION */}
            {activeOption === 'hero_section' && heroSec?.hero && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  4. Hero Section
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  Top Tagline
                  <input
                    type="text"
                    value={heroSec.hero.kickerText}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        sections: prev.sections.map((s) =>
                          s.id === heroSec.id && s.hero
                            ? { ...s, hero: { ...s.hero, kickerText: e.target.value } }
                            : s
                        ),
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Main Hero Title
                  <input
                    type="text"
                    value={heroSec.hero.title}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        sections: prev.sections.map((s) =>
                          s.id === heroSec.id && s.hero
                            ? { ...s, hero: { ...s.hero, title: e.target.value } }
                            : s
                        ),
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-semibold text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Hero Description
                  <textarea
                    rows={4}
                    value={heroSec.hero.description}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        sections: prev.sections.map((s) =>
                          s.id === heroSec.id && s.hero
                            ? { ...s, hero: { ...s.hero, description: e.target.value } }
                            : s
                        ),
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-[#A1A1AA]">
                    Game Tag
                    <input
                      type="text"
                      value={heroSec.hero.gameTag}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === heroSec.id && s.hero
                              ? { ...s, hero: { ...s.hero, gameTag: e.target.value } }
                              : s
                          ),
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    />
                  </label>
                  <label className="block text-xs text-[#A1A1AA]">
                    Region Text
                    <input
                      type="text"
                      value={heroSec.hero.regionLabel}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === heroSec.id && s.hero
                              ? { ...s, hero: { ...s.hero, regionLabel: e.target.value } }
                              : s
                          ),
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    />
                  </label>
                </div>
                <label className="flex items-center justify-between text-xs text-white p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A]">
                  <span>Show Guild Stats Grid</span>
                  <input
                    type="checkbox"
                    checked={heroSec.hero.showStatsGrid}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        sections: prev.sections.map((s) =>
                          s.id === heroSec.id && s.hero
                            ? { ...s, hero: { ...s.hero, showStatsGrid: e.target.checked } }
                            : s
                        ),
                      }))
                    }
                  />
                </label>
              </div>
            )}

            {/* 5. PLAYER SECTION */}
            {activeOption === 'player_section' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  5. Player Section Design
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  Section Heading
                  <input
                    type="text"
                    value={draft.playersPage.title}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        playersPage: { ...prev.playersPage, title: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Subtitle
                  <textarea
                    rows={2}
                    value={draft.playersPage.subtitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        playersPage: { ...prev.playersPage, subtitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Card Grid Layout
                  <select
                    value={draft.playersPage.layout}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        playersPage: {
                          ...prev.playersPage,
                          layout: e.target.value as 'grid-3' | 'grid-2' | 'list',
                        },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  >
                    <option value="grid-3">3-Column Grid</option>
                    <option value="grid-2">2-Column Grid</option>
                    <option value="list">List View</option>
                  </select>
                </label>
                {[
                  { key: 'showRoleFilter' as const, label: 'Show Role Filter' },
                  { key: 'showLevel' as const, label: 'Show Player Level' },
                  { key: 'showGlory' as const, label: 'Show Player Glory' },
                ].map((t) => (
                  <label
                    key={t.key}
                    className="flex items-center justify-between text-xs text-white p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A]"
                  >
                    <span>{t.label}</span>
                    <input
                      type="checkbox"
                      checked={draft.playersPage[t.key]}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          playersPage: { ...prev.playersPage, [t.key]: e.target.checked },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            )}

            {/* 6. LEADERBOARD SECTION */}
            {activeOption === 'leaderboard_section' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  6. Leaderboard Appearance
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  Leaderboard Title
                  <input
                    type="text"
                    value={draft.leaderboardPage.title}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        leaderboardPage: { ...prev.leaderboardPage, title: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Subtitle
                  <textarea
                    rows={2}
                    value={draft.leaderboardPage.subtitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        leaderboardPage: { ...prev.leaderboardPage, subtitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                {[
                  { key: 'highlightTopRank' as const, label: 'Highlight #1 Top Player' },
                  { key: 'showUid' as const, label: 'Show Player UID Column' },
                  { key: 'showRole' as const, label: 'Show Guild Role Label' },
                ].map((t) => (
                  <label
                    key={t.key}
                    className="flex items-center justify-between text-xs text-white p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A]"
                  >
                    <span>{t.label}</span>
                    <input
                      type="checkbox"
                      checked={draft.leaderboardPage[t.key]}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          leaderboardPage: {
                            ...prev.leaderboardPage,
                            [t.key]: e.target.checked,
                          },
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            )}

            {/* 7. GUILD INFORMATION */}
            {activeOption === 'guild_info' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  7. Guild Information & Channels
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  About Page Title
                  <input
                    type="text"
                    value={draft.aboutPage.title}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        aboutPage: { ...prev.aboutPage, title: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  About Subtitle
                  <input
                    type="text"
                    value={draft.aboutPage.subtitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        aboutPage: { ...prev.aboutPage, subtitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Policy Heading
                  <input
                    type="text"
                    value={draft.aboutPage.policyTitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        aboutPage: { ...prev.aboutPage, policyTitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Policy Body
                  <textarea
                    rows={3}
                    value={draft.aboutPage.policyBody}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        aboutPage: { ...prev.aboutPage, policyBody: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                {communitySec?.community && (
                  <>
                    <hr className="border-[#2F2F35]" />
                    <label className="block text-xs text-[#A1A1AA]">
                      WhatsApp Card Title
                      <input
                        type="text"
                        value={communitySec.community.whatsappTitle}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === communitySec.id && s.community
                                ? {
                                    ...s,
                                    community: { ...s.community, whatsappTitle: e.target.value },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                    <label className="block text-xs text-[#A1A1AA]">
                      Discord Card Title
                      <input
                        type="text"
                        value={communitySec.community.discordTitle}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === communitySec.id && s.community
                                ? {
                                    ...s,
                                    community: { ...s.community, discordTitle: e.target.value },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                  </>
                )}
              </div>
            )}

            {/* 8. BUTTONS AND LINKS */}
            {activeOption === 'buttons_links' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  8. Buttons & Links
                </h4>
                {heroSec?.hero && (
                  <>
                    <label className="block text-xs text-[#A1A1AA]">
                      Hero Primary Button Text
                      <input
                        type="text"
                        value={heroSec.hero.primaryButtonLabel}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === heroSec.id && s.hero
                                ? { ...s, hero: { ...s.hero, primaryButtonLabel: e.target.value } }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                    <label className="block text-xs text-[#A1A1AA]">
                      Hero Primary Target Page / Link
                      <input
                        type="text"
                        value={heroSec.hero.primaryButtonLink}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === heroSec.id && s.hero
                                ? { ...s, hero: { ...s.hero, primaryButtonLink: e.target.value } }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                    <label className="block text-xs text-[#A1A1AA]">
                      Hero Secondary Button Text
                      <input
                        type="text"
                        value={heroSec.hero.secondaryButtonLabel}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === heroSec.id && s.hero
                                ? {
                                    ...s,
                                    hero: { ...s.hero, secondaryButtonLabel: e.target.value },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                  </>
                )}

                {communitySec?.community && (
                  <>
                    <hr className="border-[#2F2F35]" />
                    <label className="block text-xs text-[#A1A1AA]">
                      WhatsApp Button Label
                      <input
                        type="text"
                        value={communitySec.community.whatsappButtonLabel}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === communitySec.id && s.community
                                ? {
                                    ...s,
                                    community: {
                                      ...s.community,
                                      whatsappButtonLabel: e.target.value,
                                    },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                    <label className="block text-xs text-[#A1A1AA]">
                      WhatsApp Group Invite URL
                      <input
                        type="url"
                        value={communitySec.community.whatsappUrl}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === communitySec.id && s.community
                                ? {
                                    ...s,
                                    community: { ...s.community, whatsappUrl: e.target.value },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                    <label className="block text-xs text-[#A1A1AA]">
                      Discord Button Label
                      <input
                        type="text"
                        value={communitySec.community.discordButtonLabel}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            sections: prev.sections.map((s) =>
                              s.id === communitySec.id && s.community
                                ? {
                                    ...s,
                                    community: {
                                      ...s.community,
                                      discordButtonLabel: e.target.value,
                                    },
                                  }
                                : s
                            ),
                          }))
                        }
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </label>
                  </>
                )}
              </div>
            )}

            {/* 9. FOOTER */}
            {activeOption === 'footer_section' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  9. Footer Content & Links
                </h4>
                <label className="flex items-center justify-between text-xs text-white p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A]">
                  <span>Show Website Footer</span>
                  <input
                    type="checkbox"
                    checked={draft.footer.visible}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        footer: { ...prev.footer, visible: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Copyright Line
                  <input
                    type="text"
                    value={draft.footer.copyrightText}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        footer: { ...prev.footer, copyrightText: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  Secondary Credit Line
                  <input
                    type="text"
                    value={draft.footer.secondaryText}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        footer: { ...prev.footer, secondaryText: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
                    <span>Footer Links</span>
                    <button
                      type="button"
                      onClick={() =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          footer: {
                            ...prev.footer,
                            links: [...prev.footer.links, { label: 'New Link', url: '#home' }],
                          },
                        }))
                      }
                      className="text-[#DC143C] font-semibold cursor-pointer"
                    >
                      + Add Link
                    </button>
                  </div>
                  {draft.footer.links.map((lk, idx) => (
                    <div
                      key={idx}
                      className="p-2 rounded-xl bg-[#212121] border border-[#3A3A3A] space-y-1.5"
                    >
                      <input
                        type="text"
                        value={lk.label}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            footer: {
                              ...prev.footer,
                              links: prev.footer.links.map((x, i) =>
                                i === idx ? { ...x, label: e.target.value } : x
                              ),
                            },
                          }))
                        }
                        className="w-full px-2.5 py-1 rounded bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={lk.url}
                          onChange={(e) =>
                            applyDraftChange((prev) => ({
                              ...prev,
                              footer: {
                                ...prev.footer,
                                links: prev.footer.links.map((x, i) =>
                                  i === idx ? { ...x, url: e.target.value } : x
                                ),
                              },
                            }))
                          }
                          className="flex-1 px-2.5 py-1 rounded bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            applyDraftChange((prev) => ({
                              ...prev,
                              footer: {
                                ...prev.footer,
                                links: prev.footer.links.filter((_, i) => i !== idx),
                              },
                            }))
                          }
                          className="px-2 rounded bg-red-500/15 text-red-400 text-xs cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 10. TEXT AND CONTENT */}
            {activeOption === 'text_content' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  10. All Website Text & SEO
                </h4>
                <label className="block text-xs text-[#A1A1AA]">
                  Browser SEO Title
                  <input
                    type="text"
                    value={draft.seo.metaTitle}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        seo: { ...prev.seo, metaTitle: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                <label className="block text-xs text-[#A1A1AA]">
                  SEO Meta Description
                  <textarea
                    rows={3}
                    value={draft.seo.metaDescription}
                    onChange={(e) =>
                      applyDraftChange((prev) => ({
                        ...prev,
                        seo: { ...prev.seo, metaDescription: e.target.value },
                      }))
                    }
                    className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                  />
                </label>
                {communitySec?.community && (
                  <label className="block text-xs text-[#A1A1AA]">
                    WhatsApp Card Description
                    <textarea
                      rows={3}
                      value={communitySec.community.whatsappDescription}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === communitySec.id && s.community
                              ? {
                                  ...s,
                                  community: {
                                    ...s.community,
                                    whatsappDescription: e.target.value,
                                  },
                                }
                              : s
                          ),
                        }))
                      }
                      className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                    />
                  </label>
                )}
              </div>
            )}

            {/* 11. IMAGES AND BACKGROUNDS */}
            {activeOption === 'images_backgrounds' && (
              <div className="space-y-3">
                <h4 className="text-xs font-mono uppercase tracking-wider text-[#DC143C] font-bold">
                  11. Images & Background Colors
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'accentColor' as const, label: 'Accent Color' },
                    { key: 'darkBgColor' as const, label: 'Background' },
                    { key: 'sidebarBgColor' as const, label: 'Sidebar BG' },
                    { key: 'cardBgColor' as const, label: 'Card BG' },
                  ].map((item) => (
                    <label key={item.key} className="block text-xs text-[#A1A1AA]">
                      {item.label}
                      <input
                        type="color"
                        value={draft.theme[item.key]}
                        onChange={(e) =>
                          applyDraftChange((prev) => ({
                            ...prev,
                            theme: { ...prev.theme, [item.key]: e.target.value },
                          }))
                        }
                        className="mt-1 w-full h-9 rounded-lg bg-[#212121] border border-[#3A3A3A] cursor-pointer"
                      />
                    </label>
                  ))}
                </div>

                {heroSec?.hero && (
                  <label className="block text-xs text-[#A1A1AA]">
                    Hero Overlay Darkness ({heroSec.hero.overlayOpacity}%)
                    <input
                      type="range"
                      min={20}
                      max={95}
                      value={heroSec.hero.overlayOpacity}
                      onChange={(e) =>
                        applyDraftChange((prev) => ({
                          ...prev,
                          sections: prev.sections.map((s) =>
                            s.id === heroSec.id && s.hero
                              ? {
                                  ...s,
                                  hero: { ...s.hero, overlayOpacity: Number(e.target.value) },
                                }
                              : s
                          ),
                        }))
                      }
                      className="mt-1 w-full"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Changed Elements Diff Summary inside Inspector */}
            {isDirty && (
              <div className="pt-3 border-t border-[#3A3A3A] space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#DC143C]">
                  Modified Fields ({diffEntries.length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {diffEntries.map((d, idx) => (
                    <div
                      key={`${d.label}-${idx}`}
                      className="p-2 rounded-lg bg-[#212121] border border-[#DC143C]/35 text-[11px]"
                    >
                      <div className="font-semibold text-white">{d.label}</div>
                      <div className="text-[#A1A1AA] truncate">
                        {d.before} → <span className="text-white">{d.after}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirm Publish [ SAVE ] Modal */}
      <ChangeReviewConfirmModal
        open={confirmSaveModal}
        title="Save Website Changes Live?"
        subtitle="Review every modified element before publishing updates to PRIME FLICK."
        changes={diffEntries}
        confirmLabel="SAVE CHANGES"
        cancelLabel="CANCEL"
        loading={publishing}
        onCancel={() => setConfirmSaveModal(false)}
        onConfirm={handleConfirmPublish}
      />

      {/* Delete Section Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 space-y-4">
            <h4 className="text-base font-bold text-white">Delete Custom Section?</h4>
            <p className="text-xs text-[#A1A1AA]">
              Are you sure you want to remove this section from your website draft?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-xl bg-[#27272A] text-xs font-semibold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => deleteSection(confirmDeleteId)}
                className="px-4 py-2 rounded-xl bg-[#DC143C] text-xs font-semibold text-white cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Previous Version Modal */}
      {showVersionsModal && (
        <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-white">Restore Previous Version</h4>
              <button
                type="button"
                onClick={() => setShowVersionsModal(false)}
                className="text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-[#A1A1AA] py-4">
                No previous published snapshots stored yet.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2">
                {history.map((snap, idx) => (
                  <div
                    key={`${snap.version}-${idx}`}
                    className="p-3 rounded-xl bg-[#27272A] border border-[#3A3A3A] flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">Version v{snap.version}</div>
                      <div className="text-[11px] text-[#A1A1AA]">
                        {snap.savedAt} · {snap.savedBy}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreSnapshot(snap)}
                      className="px-3 py-1.5 rounded-lg bg-[#DC143C] text-xs font-semibold text-white cursor-pointer"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
