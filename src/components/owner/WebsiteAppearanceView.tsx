import React, { useEffect, useMemo, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { loadSiteDraftOwner, publishSiteConfigOwner } from '../../lib/guildService';
import type { SiteConfig, SiteThemeConfig } from '../../types/guild';
import { HomePage } from '../HomePage';
import { PrimeFlickWideLogo } from '../PrimeFlickLogo';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

type PresetKey = 'dark' | 'light' | 'black_crimson' | 'custom';

interface AppearancePreset {
  key: PresetKey;
  title: string;
  description: string;
  patch: Pick<
    SiteThemeConfig,
    'defaultMode' | 'accentColor' | 'darkBgColor' | 'sidebarBgColor' | 'cardBgColor' | 'borderColor'
  >;
}

const APPEARANCE_PRESETS: AppearancePreset[] = [
  {
    key: 'dark',
    title: 'Dark',
    description: 'Signature PRIME FLICK charcoal interface (#212121 / #303030) with Crimson accents.',
    patch: {
      defaultMode: 'dark',
      accentColor: '#DC143C',
      darkBgColor: '#212121',
      sidebarBgColor: '#171717',
      cardBgColor: '#303030',
      borderColor: '#3A3A3A',
    },
  },
  {
    key: 'light',
    title: 'Light',
    description: 'Clean crisp daylight surface (#FFFFFF / #F4F4F5) with high-contrast typography.',
    patch: {
      defaultMode: 'light',
      accentColor: '#DC143C',
      darkBgColor: '#212121',
      sidebarBgColor: '#F4F4F5',
      cardBgColor: '#FFFFFF',
      borderColor: '#E4E4E7',
    },
  },
  {
    key: 'black_crimson',
    title: 'Black and Crimson',
    description: 'Stealth esports midnight obsidian (#09090B) paired with intense Crimson highlights.',
    patch: {
      defaultMode: 'dark',
      accentColor: '#E11D48',
      darkBgColor: '#09090B',
      sidebarBgColor: '#050507',
      cardBgColor: '#141418',
      borderColor: '#2F151D',
    },
  },
];

function detectPreset(theme: SiteThemeConfig): PresetKey {
  for (const p of APPEARANCE_PRESETS) {
    if (
      theme.defaultMode === p.patch.defaultMode &&
      theme.accentColor.toLowerCase() === p.patch.accentColor.toLowerCase() &&
      theme.darkBgColor.toLowerCase() === p.patch.darkBgColor.toLowerCase() &&
      theme.sidebarBgColor.toLowerCase() === p.patch.sidebarBgColor.toLowerCase() &&
      theme.cardBgColor.toLowerCase() === p.patch.cardBgColor.toLowerCase()
    ) {
      return p.key;
    }
  }
  return 'custom';
}

interface WebsiteAppearanceViewProps {
  onDirtyChange: (dirty: boolean) => void;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function WebsiteAppearanceView({
  onDirtyChange,
  onFeedback,
}: WebsiteAppearanceViewProps) {
  const { siteConfig, setTheme } = useGuild();

  const [draftTheme, setDraftTheme] = useState<SiteThemeConfig>(() => ({ ...siteConfig.theme }));
  const [selectedKey, setSelectedKey] = useState<PresetKey>(() => detectPreset(siteConfig.theme));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftTheme({ ...siteConfig.theme });
    setSelectedKey(detectPreset(siteConfig.theme));
  }, [siteConfig.theme]);

  const diffItems: DiffFieldItem[] = useMemo(() => {
    const items: DiffFieldItem[] = [];
    const checks: Array<{ key: keyof SiteThemeConfig; label: string }> = [
      { key: 'defaultMode', label: 'Appearance Mode' },
      { key: 'accentColor', label: 'Accent Color' },
      { key: 'darkBgColor', label: 'Page Background Color' },
      { key: 'sidebarBgColor', label: 'Sidebar Background Color' },
      { key: 'cardBgColor', label: 'Card Surface Color' },
      { key: 'borderColor', label: 'Border Color' },
    ];
    for (const c of checks) {
      const before = String(siteConfig.theme[c.key]);
      const after = String(draftTheme[c.key]);
      if (before.toLowerCase() !== after.toLowerCase()) {
        items.push({ label: c.label, before, after });
      }
    }
    return items;
  }, [siteConfig.theme, draftTheme]);

  const isDirty = diffItems.length > 0;

  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const selectPreset = (preset: AppearancePreset) => {
    setSelectedKey(preset.key);
    setDraftTheme((prev) => ({
      ...prev,
      ...preset.patch,
    }));
  };

  const selectCustom = () => {
    setSelectedKey('custom');
  };

  const handleCancel = () => {
    setDraftTheme({ ...siteConfig.theme });
    setSelectedKey(detectPreset(siteConfig.theme));
    onFeedback({ type: 'ok', text: 'Appearance changes cancelled and live theme restored.' });
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    onFeedback(null);
    try {
      const { history } = await loadSiteDraftOwner();
      const updatedConfig: SiteConfig = {
        ...siteConfig,
        theme: draftTheme,
      };
      await publishSiteConfigOwner(updatedConfig, history);
      setTheme(draftTheme.defaultMode);
      setConfirmOpen(false);
      onFeedback({
        type: 'ok',
        text: 'Website appearance saved and published live!',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save website appearance.',
      });
    } finally {
      setSaving(false);
    }
  };

  const renderRealWebsitePreview = (previewTheme: SiteThemeConfig) => {
    const isLight = previewTheme.defaultMode === 'light';
    const previewCfg: SiteConfig = {
      ...siteConfig,
      theme: previewTheme,
    };

    return (
      <div
        className={`relative h-52 rounded-xl border overflow-hidden select-none pointer-events-none ${
          isLight
            ? 'pf-light-preview bg-[#F8FAFC] border-zinc-300 text-zinc-900'
            : 'border-[#3A3A3A] text-white'
        }`}
        style={{
          backgroundColor: isLight ? '#F8FAFC' : previewTheme.darkBgColor,
        }}
      >
        <div
          className="origin-top-left w-[200%] scale-50"
          style={{
            backgroundColor: isLight ? '#F8FAFC' : previewTheme.darkBgColor,
          }}
        >
          {/* Scaled Header */}
          <div
            className={`h-14 px-5 flex items-center justify-between border-b ${
              isLight ? 'border-zinc-200 bg-white' : 'border-[#3A3A3A]'
            }`}
            style={{ backgroundColor: isLight ? '#FFFFFF' : previewTheme.sidebarBgColor }}
          >
            <PrimeFlickWideLogo
              branding={siteConfig.branding}
              accentColor={previewTheme.accentColor}
            />
            <span
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase text-white"
              style={{ backgroundColor: previewTheme.accentColor }}
            >
              {isLight ? 'LIGHT MODE' : 'DARK MODE'}
            </span>
          </div>

          {/* Scaled Real HomePage Component */}
          <div className={`p-5 ${isLight ? 'opacity-95' : ''}`}>
            <HomePage previewConfig={previewCfg} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Website Appearance</h3>
            <p className="text-xs text-[#A1A1AA] mt-0.5">
              Compare live previews of your actual PRIME FLICK website and apply a visual theme.
            </p>
          </div>
        </div>

        {isDirty && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleCancel}
              className="min-h-[40px] px-4 rounded-xl bg-[#27272A] border border-[#3A3A3A] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              CANCEL
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="min-h-[40px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              SAVE
            </button>
          </div>
        )}
      </div>

      {/* 4 Real Rendered Website Previews */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {APPEARANCE_PRESETS.map((preset) => {
          const active = selectedKey === preset.key;
          const previewTheme: SiteThemeConfig = {
            ...siteConfig.theme,
            ...preset.patch,
          };

          return (
            <div
              key={preset.key}
              className={`rounded-2xl bg-[#303030] border p-4 space-y-3 transition-all ${
                active ? 'border-[#DC143C] ring-1 ring-[#DC143C]' : 'border-[#3A3A3A]'
              }`}
            >
              {renderRealWebsitePreview(previewTheme)}

              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pt-1">
                <div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <span>{preset.title}</span>
                    {active && (
                      <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 text-[#DC143C] text-[10px] font-bold uppercase">
                        Selected
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#A1A1AA] mt-0.5">{preset.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => selectPreset(preset)}
                  className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#DC143C] text-white'
                      : 'bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-white'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5" />}
                  <span>Select This Appearance</span>
                </button>
              </div>
            </div>
          );
        })}

        {/* Card 4: Custom Appearance */}
        <div
          className={`rounded-2xl bg-[#303030] border p-4 space-y-3 transition-all ${
            selectedKey === 'custom'
              ? 'border-[#DC143C] ring-1 ring-[#DC143C]'
              : 'border-[#3A3A3A]'
          }`}
        >
          {renderRealWebsitePreview(draftTheme)}

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pt-1">
            <div>
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <span>Custom</span>
                {selectedKey === 'custom' && (
                  <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 text-[#DC143C] text-[10px] font-bold uppercase">
                    Selected
                  </span>
                )}
              </div>
              <p className="text-xs text-[#A1A1AA] mt-0.5">
                Customize every color surface and light/dark appearance mode freely.
              </p>
            </div>

            <button
              type="button"
              onClick={selectCustom}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                selectedKey === 'custom'
                  ? 'bg-[#DC143C] text-white'
                  : 'bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-white'
              }`}
            >
              {selectedKey === 'custom' && <Check className="w-3.5 h-3.5" />}
              <span>Select This Appearance</span>
            </button>
          </div>
        </div>
      </div>

      {/* Custom Appearance Controls */}
      <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-white">
            Custom Palette & Mode Controls
          </h4>
          {isDirty && (
            <span className="text-[11px] font-semibold text-[#DC143C]">
              {diffItems.length} modified setting{diffItems.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <label className="block text-[11px] text-[#A1A1AA]">
            Base Mode
            <select
              value={draftTheme.defaultMode}
              onChange={(e) => {
                setSelectedKey('custom');
                setDraftTheme((prev) => ({
                  ...prev,
                  defaultMode: e.target.value as 'dark' | 'light',
                }));
              }}
              className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[#212121] border border-[#3A3A3A] text-xs text-white"
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>

          {[
            { key: 'accentColor' as const, label: 'Accent' },
            { key: 'darkBgColor' as const, label: 'Page Background' },
            { key: 'sidebarBgColor' as const, label: 'Sidebar' },
            { key: 'cardBgColor' as const, label: 'Card Surface' },
            { key: 'borderColor' as const, label: 'Borders' },
          ].map((c) => (
            <label key={c.key} className="block text-[11px] text-[#A1A1AA]">
              {c.label}
              <input
                type="color"
                value={draftTheme[c.key]}
                onChange={(e) => {
                  setSelectedKey('custom');
                  setDraftTheme((prev) => ({ ...prev, [c.key]: e.target.value }));
                }}
                className="mt-1 w-full h-9 rounded-lg bg-[#212121] border border-[#3A3A3A] cursor-pointer"
              />
            </label>
          ))}
        </div>

        {isDirty && (
          <div className="pt-3 border-t border-[#3A3A3A] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-[#D4D4D8]">
              Ready to save {diffItems.length} appearance change{diffItems.length === 1 ? '' : 's'}.
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleCancel}
                className="min-h-[40px] px-5 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="min-h-[40px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
              >
                SAVE
              </button>
            </div>
          </div>
        )}
      </div>

      <ChangeReviewConfirmModal
        open={confirmOpen}
        title="Save Website Appearance?"
        subtitle="Review color and theme mode changes before applying them to the live public website."
        changes={diffItems}
        confirmLabel="SAVE APPEARANCE"
        cancelLabel="CANCEL"
        loading={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSave}
      />
    </div>
  );
}
