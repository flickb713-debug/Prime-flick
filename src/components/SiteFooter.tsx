import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import type { NavPage, SiteConfig } from '../types/guild';

interface SiteFooterProps {
  previewConfig?: SiteConfig;
  editorActive?: boolean;
  selectedTargetId?: string | null;
  onSelectEditorTarget?: (targetId: string) => void;
  onNavigatePreview?: (page: NavPage) => void;
}

export function SiteFooter({
  previewConfig,
  editorActive = false,
  selectedTargetId = null,
  onSelectEditorTarget,
  onNavigatePreview,
}: SiteFooterProps) {
  const { siteConfig: liveConfig, setActivePage } = useGuild();
  const config = previewConfig || liveConfig;
  const footer = config.footer;

  if (!footer.visible && !editorActive) return null;

  const isSelected = editorActive && selectedTargetId === 'footer';
  const accent = config.theme.accentColor || '#DC143C';

  const handleLinkClick = (url: string, e: React.MouseEvent) => {
    if (editorActive) {
      e.preventDefault();
      e.stopPropagation();
      onSelectEditorTarget?.('footer');
      return;
    }
    if (url.startsWith('#')) {
      e.preventDefault();
      const target = url.slice(1) as NavPage;
      if (
        target === 'home' ||
        target === 'player' ||
        target === 'leaderboard' ||
        target === 'chat' ||
        target === 'report' ||
        target === 'my_reports' ||
        target === 'about'
      ) {
        if (onNavigatePreview) {
          onNavigatePreview(target);
        } else {
          setActivePage(target);
        }
      }
    }
  };

  return (
    <footer
      onClick={
        editorActive
          ? (e) => {
              e.stopPropagation();
              onSelectEditorTarget?.('footer');
            }
          : undefined
      }
      className={`mt-12 border-t border-zinc-200/90 dark:border-white/[0.08] pt-6 pb-8 pf-safe-bottom transition-all ${
        editorActive ? 'cursor-pointer rounded-xl px-4 hover:ring-2 hover:ring-[#DC143C]/60' : ''
      } ${isSelected ? 'ring-2 ring-[#DC143C] bg-[#DC143C]/5' : ''} ${
        !footer.visible && editorActive ? 'opacity-45' : ''
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
        <div className="space-y-1">
          <p className="font-semibold text-zinc-800 dark:text-zinc-200">
            {footer.copyrightText}
          </p>
          {footer.secondaryText && (
            <p className="text-zinc-500 dark:text-zinc-500">{footer.secondaryText}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {footer.links.map((link, idx) => {
            const isExternal = link.url.startsWith('https://') || link.url.startsWith('http://');
            return (
              <a
                key={`${link.label}-${idx}`}
                href={link.url || '#'}
                target={isExternal && !editorActive ? '_blank' : undefined}
                rel={isExternal ? 'noopener noreferrer' : undefined}
                onClick={(e) => handleLinkClick(link.url, e)}
                style={{ color: isExternal ? accent : undefined }}
                className="font-medium hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <span>{link.label}</span>
                {isExternal && <ArrowUpRight className="w-3 h-3" />}
              </a>
            );
          })}
        </div>
      </div>
    </footer>
  );
}
