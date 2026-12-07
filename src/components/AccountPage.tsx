import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import { updateAccountProfileMedia } from '../lib/guildService';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;

export function AccountPage() {
  const {
    user,
    signingIn,
    signInGoogle,
    isOwner,
    roleLabel,
    verifiedMember,
    userProfile,
    siteConfig,
    setOnboardingModalOpen,
  } = useGuild();

  const accent = siteConfig.theme.accentColor || '#DC143C';
  const ffProfile = userProfile?.freeFireProfile ?? null;

  const displayName =
    verifiedMember?.ign ||
    ffProfile?.ign ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'PRIME FLICK Player';

  const playerUid = verifiedMember?.uid || ffProfile?.uid || 'Not linked';
  const currentRoleText = verifiedMember
    ? isOwner
      ? `Owner · ${verifiedMember.role}`
      : `${roleLabel} · ${verifiedMember.role}`
    : isOwner
      ? 'Owner'
      : roleLabel;

  const currentLogoRaw =
    verifiedMember?.avatarUrl ||
    ffProfile?.avatarUrl ||
    userProfile?.photoURL ||
    user?.photoURL ||
    null;
  const currentBannerRaw =
    verifiedMember?.bannerUrl || ffProfile?.bannerUrl || userProfile?.accountBannerUrl || null;

  const currentLogoUrl = currentLogoRaw ? resolvePublicAssetUrl(currentLogoRaw) : null;
  const currentBannerUrl = currentBannerRaw ? resolvePublicAssetUrl(currentBannerRaw) : null;

  const [logoFailed, setLogoFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreview, setPendingLogoPreview] = useState<string | null>(null);
  const [pendingBannerFile, setPendingBannerFile] = useState<File | null>(null);
  const [pendingBannerPreview, setPendingBannerPreview] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [logoProgress, setLogoProgress] = useState<number | null>(null);
  const [bannerProgress, setBannerProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLogoFailed(false);
  }, [currentLogoUrl]);

  useEffect(() => {
    setBannerFailed(false);
  }, [currentBannerUrl]);

  useEffect(() => {
    return () => {
      if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
      if (pendingBannerPreview) URL.revokeObjectURL(pendingBannerPreview);
    };
  }, [pendingLogoPreview, pendingBannerPreview]);

  const clearPendingPreviews = () => {
    if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
    if (pendingBannerPreview) URL.revokeObjectURL(pendingBannerPreview);
    setPendingLogoFile(null);
    setPendingLogoPreview(null);
    setPendingBannerFile(null);
    setPendingBannerPreview(null);
    setLogoProgress(null);
    setBannerProgress(null);
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const openEditModal = () => {
    clearPendingPreviews();
    setSuccessMessage(null);
    setEditOpen(true);
  };

  const closeEditModal = () => {
    if (saving && uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    clearPendingPreviews();
    setSaving(false);
    setEditOpen(false);
  };

  const handleSelectImage = (files: FileList | null, target: 'logo' | 'banner') => {
    const file = files?.[0];
    if (!file) return;
    setErrorMessage(null);

    let mime = (file.type || '').trim().toLowerCase();
    if (!mime) {
      const lower = (file.name || '').toLowerCase();
      if (lower.endsWith('.png')) mime = 'image/png';
      else if (lower.endsWith('.webp')) mime = 'image/webp';
      else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mime = 'image/jpeg';
    }
    if (!ALLOWED_IMAGE_TYPES.has(mime)) {
      setErrorMessage('Please choose a valid JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_PROFILE_IMAGE_BYTES) {
      setErrorMessage('Image size must be 5 MB or smaller.');
      return;
    }

    const preview = URL.createObjectURL(file);
    if (target === 'logo') {
      if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
      setPendingLogoFile(file);
      setPendingLogoPreview(preview);
    } else {
      if (pendingBannerPreview) URL.revokeObjectURL(pendingBannerPreview);
      setPendingBannerFile(file);
      setPendingBannerPreview(preview);
    }
  };

  const handleSaveProfileMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!pendingLogoFile && !pendingBannerFile) {
      setErrorMessage('Select a new Profile Logo or Profile Banner image to upload.');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    if (pendingLogoFile) setLogoProgress(0);
    if (pendingBannerFile) setBannerProgress(0);

    try {
      await updateAccountProfileMedia({
        logoFile: pendingLogoFile,
        bannerFile: pendingBannerFile,
        onLogoProgress: (pct) => setLogoProgress(pct),
        onBannerProgress: (pct) => setBannerProgress(pct),
        onStatus: (msg) => setStatusMessage(msg),
        signal: controller.signal,
      });

      clearPendingPreviews();
      setEditOpen(false);
      setSuccessMessage(
        'Profile media updated! Your new Logo and/or Banner are saved in Supabase Storage and synced to your account.'
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to upload profile media to Supabase Storage.'
      );
    } finally {
      uploadAbortRef.current = null;
      setSaving(false);
      setStatusMessage(null);
      setLogoProgress(null);
      setBannerProgress(null);
    }
  };

  const copyUid = async () => {
    if (!playerUid || playerUid === 'Not linked') return;
    try {
      await navigator.clipboard.writeText(playerUid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1600);
    } catch {
      // ignore
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-10 text-center space-y-4">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#DC143C]/12 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
          <User className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white">
          PRIME FLICK Account
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
          Sign in with Google to view your Free Fire identity, role badge, and customize your Profile Logo and Banner.
        </p>
        <button
          type="button"
          disabled={signingIn}
          onClick={signInGoogle}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          <span>{signingIn ? 'Signing in...' : 'Google Sign-In'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-zinc-950 dark:text-white">
            Account Profile
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Manage your visual Profile Logo &amp; Banner. Verified Free Fire identity fields remain locked for guild integrity.
          </p>
        </div>

        <button
          type="button"
          onClick={openEditModal}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity cursor-pointer shrink-0 shadow-lg shadow-[#DC143C]/20 whitespace-nowrap"
        >
          <Pencil className="w-4 h-4" />
          <span>Edit Profile Media</span>
        </button>
      </div>

      {successMessage && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-3 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            aria-label="Dismiss success notice"
            className="text-emerald-600 dark:text-emerald-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Profile Banner + Overlapping Square Profile Logo Card */}
      <section
        aria-label="Account Overview"
        className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.09] overflow-hidden shadow-lg"
      >
        <div className="relative w-full aspect-[3/1] min-h-[120px] max-h-[220px] bg-gradient-to-r from-[#140509] via-[#280912] to-[#0B0B10] overflow-hidden">
          {currentBannerUrl && !bannerFailed ? (
            <img
              src={currentBannerUrl}
              alt={`${displayName} profile banner`}
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs font-mono-tabular text-zinc-400">
              No custom profile banner uploaded yet
            </div>
          )}

          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
          />

          <button
            type="button"
            onClick={openEditModal}
            aria-label="Edit profile banner and logo"
            className="absolute top-3 right-3 min-h-[40px] px-3 rounded-xl bg-black/75 hover:bg-black border border-white/15 hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 backdrop-blur-sm transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#DC143C]" />
            <span>Change Logo / Banner</span>
          </button>
        </div>

        <div className="relative px-5 pb-6 sm:px-7 -mt-10 sm:-mt-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4 min-w-0">
              <div className="relative shrink-0">
                {currentLogoUrl && !logoFailed ? (
                  <img
                    src={currentLogoUrl}
                    alt={`${displayName} profile logo`}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl object-contain object-center bg-black border-2 border-white dark:border-[#121218] ring-2 ring-[#DC143C]/70 p-1 shadow-xl"
                  />
                ) : (
                  <div className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-2xl bg-[#101015] border-2 border-white dark:border-[#121218] ring-2 ring-[#DC143C]/60 flex items-center justify-center p-2 shadow-xl">
                    <PrimeFlickEmblem size={56} customUrl={siteConfig.branding.logoUrl || null} />
                  </div>
                )}
                <button
                  type="button"
                  onClick={openEditModal}
                  aria-label="Update profile logo"
                  className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-xl bg-[#DC143C] hover:bg-[#b91032] border-2 border-white dark:border-[#121218] text-white flex items-center justify-center shadow-lg cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="min-w-0 pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-display font-bold text-zinc-950 dark:text-white truncate">
                    {displayName}
                  </h2>
                  {verifiedMember ? (
                    <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Verified Member</span>
                    </span>
                  ) : ffProfile ? (
                    <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[11px] font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Pending Verification</span>
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-[#DC143C]" />
                      <span>{currentRoleText}</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {user.email || 'Verified Google Account'}
                </p>
              </div>
            </div>

            {!verifiedMember && (
              <button
                type="button"
                onClick={() => setOnboardingModalOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-900 dark:text-white cursor-pointer shrink-0 whitespace-nowrap"
              >
                {ffProfile ? 'View Verification Request' : 'Submit Free Fire Verification'}
              </button>
            )}
          </div>

          {/* Read-Only Identity Details Grid */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <span>Free Fire Username</span>
                <Lock className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="text-sm font-bold text-zinc-950 dark:text-white truncate">
                {verifiedMember?.ign || ffProfile?.ign || 'Not verified yet'}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-500">Read-only identity</p>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <span>Free Fire UID</span>
                <Lock className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-sm font-bold text-zinc-950 dark:text-white truncate">
                  {playerUid}
                </span>
                {playerUid !== 'Not linked' && (
                  <button
                    type="button"
                    onClick={copyUid}
                    aria-label="Copy Free Fire UID"
                    className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-white/[0.08] cursor-pointer shrink-0"
                  >
                    {copiedUid ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-500">Locked after verification</p>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200/80 dark:border-white/[0.07] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <span>Current Role</span>
                <Lock className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <div className="text-sm font-bold text-zinc-950 dark:text-white truncate">
                {currentRoleText}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-500">Assigned by Guild Leadership</p>
            </div>
          </div>
        </div>
      </section>

      {/* Profile Edit Modal (ONLY Logo & Banner Editable) */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm pf-fade-enter"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-modal-title"
          onClick={closeEditModal}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] shadow-2xl overflow-hidden text-zinc-950 dark:text-white pf-modal-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div>
                <h2 id="edit-profile-modal-title" className="text-base font-display font-bold">
                  Edit Profile Media
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Update your Profile Logo and Banner via Supabase Storage
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                aria-label="Close Edit Profile"
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfileMedia} className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
              {/* Banner Picker */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Profile Banner (Wide JPG/PNG/WEBP, max 5 MB)
                </label>
                <div className="relative aspect-[3/1] w-full rounded-xl overflow-hidden bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1]">
                  {pendingBannerPreview || (currentBannerUrl && !bannerFailed) ? (
                    <img
                      src={pendingBannerPreview || currentBannerUrl!}
                      alt="Profile banner preview"
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
                      No banner selected
                    </div>
                  )}
                </div>
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleSelectImage(e.target.files, 'banner');
                    e.target.value = '';
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => bannerInputRef.current?.click()}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <ImagePlus className="w-4 h-4 text-[#DC143C]" />
                    <span>{pendingBannerFile ? 'Change Banner File' : 'Upload Banner from Gallery'}</span>
                  </button>
                  {pendingBannerFile && (
                    <span className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate max-w-[200px]">
                      {pendingBannerFile.name}
                    </span>
                  )}
                </div>
                {bannerProgress !== null && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400">
                      <span>Uploading banner...</span>
                      <span>{bannerProgress}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#DC143C] transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(4, bannerProgress))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Logo Picker */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Profile Logo / Avatar (Square JPG/PNG/WEBP, max 5 MB)
                </label>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 aspect-square rounded-2xl overflow-hidden bg-black border border-zinc-200 dark:border-white/[0.1] flex items-center justify-center shrink-0">
                    {pendingLogoPreview || (currentLogoUrl && !logoFailed) ? (
                      <img
                        src={pendingLogoPreview || currentLogoUrl!}
                        alt="Profile logo preview"
                        className="w-full h-full object-contain object-center p-1"
                      />
                    ) : (
                      <PrimeFlickEmblem size={44} customUrl={siteConfig.branding.logoUrl || null} />
                    )}
                  </div>

                  <div className="space-y-2 min-w-0 flex-1">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handleSelectImage(e.target.files, 'logo');
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => logoInputRef.current?.click()}
                      className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4 text-[#DC143C]" />
                      <span>{pendingLogoFile ? 'Change Logo File' : 'Upload Logo from Gallery'}</span>
                    </button>
                    {pendingLogoFile && (
                      <p className="text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400 truncate">
                        {pendingLogoFile.name}
                      </p>
                    )}
                  </div>
                </div>
                {logoProgress !== null && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400">
                      <span>Uploading logo...</span>
                      <span>{logoProgress}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/[0.1] overflow-hidden">
                      <div
                        className="h-full bg-[#DC143C] transition-all duration-150"
                        style={{ width: `${Math.min(100, Math.max(4, logoProgress))}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Locked Read-Only Identity Summary */}
              <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-zinc-200 dark:border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  <Lock className="w-3.5 h-3.5 text-[#DC143C]" />
                  <span>Locked Account Fields (Read-Only)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Free Fire Username</label>
                    <input
                      type="text"
                      value={verifiedMember?.ign || ffProfile?.ign || displayName}
                      readOnly
                      disabled
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.08] text-xs text-zinc-500 dark:text-zinc-400 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Free Fire UID</label>
                    <input
                      type="text"
                      value={playerUid}
                      readOnly
                      disabled
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.08] text-xs font-mono-tabular text-zinc-500 dark:text-zinc-400 cursor-not-allowed"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Role</label>
                    <input
                      type="text"
                      value={currentRoleText}
                      readOnly
                      disabled
                      className="w-full min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.08] text-xs text-zinc-500 dark:text-zinc-400 cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              {errorMessage && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/35 p-3 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-500 dark:text-red-400" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-white/[0.08]">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {statusMessage || 'Stored securely via Supabase Storage'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-white/[0.07] border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    {saving ? 'Cancel Upload' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving || (!pendingLogoFile && !pendingBannerFile)}
                    style={{ backgroundColor: accent }}
                    className="min-h-[42px] px-5 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    <span>{saving ? 'Uploading...' : 'Save Changes'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
