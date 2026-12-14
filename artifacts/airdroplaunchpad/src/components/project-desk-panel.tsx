import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowUpRight, Bell, Check, Coins, FileCheck2, FolderKanban, History, ImagePlus, LayoutDashboard, ListChecks, LoaderCircle, Lock, Plus, ShieldCheck, UploadCloud, Vote } from 'lucide-react';
import {
  getGetDiscoveryConfigQueryKey, getGetMyProjectAnalyticsQueryKey, getGetMyProjectQueryKey, getGetProjectOwnerAccessQueryKey, getGetProjectPricingCatalogQueryKey, getGetProjectListingSettingsQueryKey, getListMyProjectPaymentsQueryKey, getListMyProjectsQueryKey, getListMyProjectCampaignsQueryKey,
  useCreateProject, useCreateProjectCampaign, useEstimateCampaignGasFunding, useGetProjectOwnerAccess, useListMyProjectCampaigns, useListMyProjects,
  useGetBlockchainNetworks, useGetDiscoveryConfig, useGetMyProject, useGetMyProjectAnalytics, useGetProjectPricingCatalog, useGetProjectListingSettings, useListMyProjectPayments, useRequestProjectAssetUploadUrl, useRequestProjectOwnerAccess, useSubmitProjectCampaignForReview, useSubmitProjectForReview, useSubmitProjectPayment,
  useUpdateMyProject, useUpdateProjectCampaign,
} from '@workspace/api-client-react';
import type { CampaignGasEstimate, ProjectCampaignInput, ProjectCampaignPatch, ProjectCampaignRecord, ProjectCampaignWriteInput, ProjectInput, ProjectRecord, ProjectSocialLink } from '@workspace/api-client-react';
import { isValidTokenAmount, multiplyTokenAmount, splitTokenAmountIntoFive, sumTokenAmounts } from '@/lib/token-amount';
import FormErrorNotice from '@/components/form-error-notice';
import { focusFormError } from '@/lib/form-validation';
import { uploadSignedImage, uploadSignedProjectDocument } from '@/lib/upload';
import { resizeProjectImage } from '@/lib/project-image';
import * as QRCode from 'qrcode';
import { CampaignFundingPanel } from '@/components/campaign-funding-panel';
import SupportInbox from '@/components/support-inbox';
import { CommunityVotingOwner } from '@/components/community-voting-owner';

const control = 'mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';
const labelStyle = 'block text-xs font-semibold text-muted-foreground';
const panel = 'rounded-2xl border border-card-border bg-card shadow-sm';
const dateText = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
const ownerApprovalLabel = (status: ProjectRecord['status']) => ({
  draft: 'Draft',
  review_pending: 'Pending',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  rejected: 'Rejected',
}[status]);
const asLocalDate = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function isValidPromotionTarget(value: string): boolean {
  if (!/^[1-9]\d*$/.test(value)) return false;
  const target = Number(value);
  return Number.isSafeInteger(target) && target <= 2_147_483_647;
}

function campaignTaskIdentity(task: ProjectCampaignInput['tasks'][number]): string {
  return [
    task.type.trim().toLocaleLowerCase(),
    task.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
    task.url?.trim().replace(/\/+$/, '').toLocaleLowerCase() ?? '',
  ].join('\u0000');
}

function hasDuplicateCampaignTasks(
  tasks: readonly ProjectCampaignInput['tasks'][number][],
  existingTasks: readonly ProjectCampaignInput['tasks'][number][] = [],
): boolean {
  const existingCounts = new Map<string, number>();
  for (const task of existingTasks) {
    const key = campaignTaskIdentity(task);
    existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
  }
  const submittedCounts = new Map<string, number>();
  for (const task of tasks) {
    const key = campaignTaskIdentity(task);
    const count = (submittedCounts.get(key) ?? 0) + 1;
    submittedCounts.set(key, count);
    if (count > Math.max(existingCounts.get(key) ?? 0, 1)) return true;
  }
  return false;
}

function validIanaTimezone(value: string): boolean {
  if (!value.trim()) return true;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

function LocalImagePreview({ file, kind }: { file: File | null; kind: 'logo' | 'banner' | 'token_logo' | 'gallery' }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!file) { setSrc(''); return; }
    const objectUrl = URL.createObjectURL(file);
    setSrc(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return src ? <img src={src} alt={`${kind.replace('_', ' ')} preview`} className={kind === 'banner' ? 'mt-3 max-h-36 w-full rounded-lg object-cover' : 'mt-3 h-16 w-16 rounded-lg border border-border object-cover'} data-testid={`preview-project-${kind}`} /> : null;
}

type ListingFormProps = {
  initial?: ProjectRecord | null;
  busy?: boolean;
  busyMessage?: string;
  allowDraftSave?: boolean;
  approvalRestricted?: boolean;
  paymentExemptOverride?: boolean;
  onSubmit: (data: ProjectInput, files: { logo: File | null; banner: File | null; tokenLogo: File | null; gallery: File[]; documents: { file: File; role: ProjectDocumentRole }[] }, payment: { planNumber: number; paymentMethodId: string; transactionHash: string; proof: File | null } | null, intent?: 'draft' | 'submit') => Promise<void> | void;
};

type ProjectListingPreview = Partial<ProjectInput> & {
  previewDocuments: Array<{ fileName: string; role: string }>;
  previewImageCount: number;
};

const requiredSocialLabels = ['Telegram Group', 'X/Twitter', 'YouTube', 'Official Blog'] as const;
const optionalSocialLabels = ['Telegram Channel', 'Discord', 'Medium / Blog', 'GitHub'] as const;
type ProjectDocumentRole = NonNullable<ProjectInput['projectDocuments']>[number]['role'] & string;

function initialSocialLinks(initial?: ProjectRecord | null): ProjectSocialLink[] {
  const existing = [...(initial?.socialLinks ?? [])];
  const matches = (link: ProjectSocialLink, label: string) => {
    const normalized = link.label.trim().toLowerCase();
    return label === 'Telegram Group' ? normalized.includes('telegram') && normalized.includes('group')
      : label === 'X/Twitter' ? normalized === 'x' || normalized.includes('twitter') || normalized === 'x/twitter'
        : label === 'YouTube' ? normalized.includes('youtube')
          : label === 'Official Blog' ? normalized === 'blog' || normalized === 'official blog'
            : label === 'Telegram Channel' ? normalized.includes('telegram') && normalized.includes('channel')
              : label === 'Discord' ? normalized.includes('discord')
                : label === 'Medium / Blog' ? normalized.includes('medium') || normalized === 'blog'
                  : normalized.includes('github');
  };
  const takeMatching = (label: string) => {
    const foundIndex = existing.findIndex((link) => matches(link, label));
    const [found] = foundIndex >= 0 ? existing.splice(foundIndex, 1) : [];
    return { label, url: found?.url ?? '' };
  };
  return [...requiredSocialLabels.map(takeMatching), ...optionalSocialLabels.map(takeMatching), ...existing];
}

export function ProjectListingForm({ initial, busy = false, busyMessage, allowDraftSave = false, approvalRestricted = false, paymentExemptOverride, onSubmit }: ListingFormProps) {
  const networkCatalog = useGetBlockchainNetworks();
  const discoveryConfig = useGetDiscoveryConfig({ query: { queryKey: getGetDiscoveryConfigQueryKey() } });
  const listingSettings = useGetProjectListingSettings({ query: { enabled: !approvalRestricted, queryKey: getGetProjectListingSettingsQueryKey() } });
  const pricing = useGetProjectPricingCatalog({ query: { enabled: !approvalRestricted, queryKey: getGetProjectPricingCatalogQueryKey() } });
  const savedPayments = useListMyProjectPayments(initial?.id ?? '', { query: { enabled: Boolean(initial?.id) && !approvalRestricted, queryKey: getListMyProjectPaymentsQueryKey(initial?.id ?? '') } });
  const formRef = useRef<HTMLFormElement>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [reviewSummary, setReviewSummary] = useState({ name: '', company: '', category: '', website: '', network: '', documents: 0 });
  const [selectedNetwork, setSelectedNetwork] = useState(initial?.network ?? '');
  const [tokenDeployed, setTokenDeployed] = useState(initial?.tokenDeployed ?? Boolean(initial?.tokenContractAddress?.trim()));
  const [socialLinks, setSocialLinks] = useState<ProjectSocialLink[]>(() => initialSocialLinks(initial));
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [tokenLogoFile, setTokenLogoFile] = useState<File | null>(null);
  const [logoPath, setLogoPath] = useState(initial?.logoPath ?? '');
  const [bannerPath, setBannerPath] = useState(initial?.bannerPath ?? '');
  const [tokenLogoPath, setTokenLogoPath] = useState(initial?.tokenLogoPath ?? '');
  const [galleryPaths, setGalleryPaths] = useState<string[]>(initial?.projectImages ?? []);
  const [galleryFiles, setGalleryFiles] = useState<File[]>([]);
  const [projectDocuments, setProjectDocuments] = useState<NonNullable<ProjectInput['projectDocuments']>>(initial?.projectDocuments ?? []);
  const [documentFiles, setDocumentFiles] = useState<{ file: File; role: ProjectDocumentRole }[]>([]);
  const [planNumber, setPlanNumber] = useState<number | null>(null);
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [transactionHash, setTransactionHash] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [receivingQr, setReceivingQr] = useState('');
  const [processingImages, setProcessingImages] = useState(0);
  const [error, setError] = useState('');
  const [previewData, setPreviewData] = useState<ProjectListingPreview | null>(null);
  const steps = ['Project details', 'Branding', 'Token & contract', 'Listing payment', 'Documents', 'Official links & submit'];
  const paymentExempt = paymentExemptOverride ?? initial?.paymentExempt ?? false;
  const availablePlans = pricing.data?.plans ?? [];
  const chosenPlan = availablePlans.find((plan) => plan.planNumber === planNumber);
  const chosenPaymentChoice = chosenPlan?.paymentMethods.find((choice) => choice.method.id === paymentMethodId);
  const currentPayments = savedPayments.data?.items ?? [];
  const latestPayment = currentPayments[0];
  useEffect(() => {
    if (!chosenPaymentChoice?.method.receivingAddress) { setReceivingQr(''); return; }
    let active = true;
    void QRCode.toDataURL(chosenPaymentChoice.method.receivingAddress, { width: 180, margin: 1, color: { dark: '#173f45', light: '#ffffff' } })
      .then((url) => { if (active) setReceivingQr(url); })
      .catch(() => { if (active) setReceivingQr(''); });
    return () => { active = false; };
  }, [chosenPaymentChoice?.method.receivingAddress]);
  const downloadReceipt = (payment: typeof currentPayments[number]) => {
    const text = [
      'Airdrop Launchpad — Project Desk payment receipt',
      `Receipt: ${payment.receiptNumber}`,
      `Project: ${initial?.name ?? payment.projectId}`,
      `Plan: ${payment.planName} (Plan ${payment.planNumber})`,
      `USD amount: ${payment.usdAmount}`,
      `Payment method: ${payment.paymentMethodLabel}`,
      `Token amount: ${payment.tokenAmount} ${payment.currencySymbol}`,
      `Receiving address: ${payment.receivingAddress}`,
      `Transaction hash: ${payment.transactionHash}`,
      `Status: ${payment.status}`,
      `Verification: ${payment.verificationType ?? 'Not verified'}`,
      `Submitted: ${payment.submittedAt}`,
      `Verified: ${payment.verifiedAt ?? 'Not verified'}`,
      `Admin note: ${payment.verificationReason ?? '—'}`,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${payment.receiptNumber}.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const prepareReview = () => {
    const form = formRef.current;
    if (!form) return;
    const values = new FormData(form);
    setReviewSummary({
      name: String(values.get('name') ?? '').trim(),
      company: String(values.get('companyName') ?? '').trim(),
      category: String(values.get('category') ?? '').trim(),
      website: String(values.get('website') ?? '').trim(),
      network: String(values.get('network') ?? '').trim(),
      documents: projectDocuments.length + documentFiles.length,
    });
  };
  const continueStep = () => {
    const currentSection = formRef.current?.querySelector<HTMLElement>(`[data-project-step="${activeStep}"]`);
    if (activeStep === 4 && (listingSettings.data?.requiredDocuments ?? ['whitepaper']).some((role) => !projectDocuments.some((document) => document.role === role) && !documentFiles.some((item) => item.role === role))) {
      const missingRole = (listingSettings.data?.requiredDocuments ?? ['whitepaper']).find((role) => !projectDocuments.some((document) => document.role === role) && !documentFiles.some((item) => item.role === role));
      const message = `Upload the required ${String(missingRole).replaceAll('_', ' ')} document before continuing.`;
      setError(message);
      focusFormError(formRef.current!, '[data-testid="input-project-documents"]', message);
      return;
    }
    if (activeStep === 5) {
      const invalidSocialIndex = socialLinks.findIndex((link) => link.label.trim() && link.url.trim() && !/^https?:\/\//i.test(link.url));
      if (invalidSocialIndex >= 0 && formRef.current) {
        const message = 'Social links need a complete https:// or http:// address.';
        setError(message);
        focusFormError(formRef.current, `[aria-label="Social link ${invalidSocialIndex + 1} URL"]`, message);
        return;
      }
      const missingRequired = requiredSocialLabels.find((label) => !socialLinks.some((link) => link.label === label && /^https:\/\//i.test(link.url)));
      if (missingRequired) {
        const message = `Add the official ${missingRequired} link before continuing.`;
        setError(message);
        const index = socialLinks.findIndex((link) => link.label === missingRequired);
        if (index >= 0 && formRef.current) focusFormError(formRef.current, `[aria-label="Social link ${index + 1} URL"]`, message);
        return;
      }
    }
    const invalid = currentSection?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(':invalid');
    if (invalid) {
      setError(invalid.validationMessage || 'Complete this field before continuing.');
      invalid.focus();
      return;
    }
    setError('');
    if (activeStep === 5) prepareReview();
    setActiveStep((step) => Math.min(step + 1, steps.length - 1));
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (approvalRestricted) {
      setError('Admin approval of your Project Owner access request is required before saving or submitting a project listing.');
      return;
    }
    const formElement = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.dataset.submitIntent === 'draft' ? 'draft' : 'submit';
    if (intent === 'draft') {
      if (processingImages) {
        setError('Please wait for image preparation to finish before saving this draft.');
        return;
      }
      const form = new FormData(formElement);
      const text = (key: string) => String(form.get(key) ?? '').trim();
      const draftData: ProjectInput = {
        name: text('name'), description: text('description'),
        companyName: text('companyName') || null,
        companyRegistrationCountry: text('companyRegistrationCountry') || null,
        companyRegistrationNumber: text('companyRegistrationNumber') || null,
        companyWebsite: text('companyWebsite') || null,
        companyProfile: text('companyProfile') || null,
        category: text('category') || null, projectType: text('projectType') || null,
        projectLaunchInfo: text('projectLaunchInfo') || null, aboutProject: text('aboutProject') || null,
        projectVision: text('projectVision') || null, projectMission: text('projectMission') || null,
        problemBeingSolved: text('problemBeingSolved') || null, projectSolution: text('projectSolution') || null,
        mainFeatures: text('mainFeatures') || null, productUtility: text('productUtility') || null,
        ecosystemInformation: text('ecosystemInformation') || null,
        developmentStage: text('developmentStage') || null, targetAudience: text('targetAudience') || null,
        logoPath: logoPath || null, bannerPath: bannerPath || null, tokenLogoPath: initial?.tokenLogoPath ?? null,
        projectImages: galleryPaths, projectDocuments,
        tokenName: text('tokenName'), tokenSymbol: text('tokenSymbol'), tokenDetails: text('tokenDetails'),
        tokenTotalSupply: text('tokenTotalSupply') || null, tokenUtility: text('tokenUtility') || null,
        tokenDistribution: text('tokenDistribution') || null, tokenLaunchInfo: text('tokenLaunchInfo') || null,
        tokenDeployed, tokenContractAddress: text('tokenContractAddress') || null,
        network: text('network'), smartContractDetails: text('smartContractDetails'),
        website: text('website') || null, documentationUrl: text('documentationUrl') || null,
        socialLinks: socialLinks.filter((link) => link.label.trim() && link.url.trim()),
        ownerRepresentativeName: text('ownerRepresentativeName') || null,
        ownerContactEmail: text('ownerContactEmail').toLowerCase() || null,
        ownerTelegramHandle: text('ownerTelegramHandle') || null,
        additionalInformation: text('additionalInformation') || null,
      };
      setError('');
      draftData.tokenLogoPath = tokenLogoPath || null;
      void onSubmit(draftData, { logo: logoFile, banner: bannerFile, tokenLogo: tokenLogoFile, gallery: galleryFiles, documents: documentFiles }, null, 'draft');
      return;
    }
    if (activeStep < steps.length - 1) {
      continueStep();
      return;
    }
    const invalidSocialIndex = socialLinks.findIndex((link) => link.label.trim() && link.url.trim() && !/^https?:\/\//i.test(link.url));
    if (invalidSocialIndex >= 0) {
      const message = 'Social links need a complete https:// or http:// address.';
      setError(message);
      setActiveStep(5);
      focusFormError(formElement, `[aria-label="Social link ${invalidSocialIndex + 1} URL"]`, message);
      return;
    }
    const missingRequired = requiredSocialLabels.find((label) => !socialLinks.some((link) => link.label === label && /^https:\/\//i.test(link.url)));
    if (missingRequired) {
      const message = `Add the official ${missingRequired} link before submitting.`;
      setError(message);
      setActiveStep(5);
      requestAnimationFrame(() => {
        const index = socialLinks.findIndex((link) => link.label === missingRequired);
        if (index >= 0) focusFormError(formElement, `[aria-label="Social link ${index + 1} URL"]`, message);
      });
      return;
    }
    const invalid = Array.from(formElement.elements).find((element): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => (
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
    ) && !element.checkValidity());
    if (invalid) {
      const section = invalid.closest<HTMLElement>('[data-project-step]');
      setActiveStep(Number(section?.dataset.projectStep ?? 0));
      setError(invalid.validationMessage || 'Complete the required project information.');
      requestAnimationFrame(() => invalid.focus());
      return;
    }
    if (processingImages) {
      setError('Please wait for image preparation to finish before saving.');
      return;
    }
    const form = new FormData(formElement);
    const data: ProjectInput = {
      name: String(form.get('name') ?? '').trim(),
      description: String(form.get('description') ?? '').trim(),
      companyName: String(form.get('companyName') ?? '').trim() || null,
      companyRegistrationCountry: String(form.get('companyRegistrationCountry') ?? '').trim() || null,
      companyRegistrationNumber: String(form.get('companyRegistrationNumber') ?? '').trim() || null,
      companyWebsite: String(form.get('companyWebsite') ?? '').trim() || null,
      companyProfile: String(form.get('companyProfile') ?? '').trim() || null,
      category: String(form.get('category') ?? '').trim() || null,
      projectType: String(form.get('projectType') ?? '').trim() || null,
      projectLaunchInfo: String(form.get('projectLaunchInfo') ?? '').trim() || null,
      aboutProject: String(form.get('aboutProject') ?? '').trim() || null,
      projectVision: String(form.get('projectVision') ?? '').trim() || null,
      projectMission: String(form.get('projectMission') ?? '').trim() || null,
      problemBeingSolved: String(form.get('problemBeingSolved') ?? '').trim() || null,
      projectSolution: String(form.get('projectSolution') ?? '').trim() || null,
      mainFeatures: String(form.get('mainFeatures') ?? '').trim() || null,
      productUtility: String(form.get('productUtility') ?? '').trim() || null,
      ecosystemInformation: String(form.get('ecosystemInformation') ?? '').trim() || null,
      developmentStage: String(form.get('developmentStage') ?? '').trim() || null,
      targetAudience: String(form.get('targetAudience') ?? '').trim() || null,
      ownerRepresentativeName: String(form.get('ownerRepresentativeName') ?? '').trim(),
      ownerContactEmail: String(form.get('ownerContactEmail') ?? '').trim().toLowerCase(),
      ownerTelegramHandle: String(form.get('ownerTelegramHandle') ?? '').trim(),
      logoPath: logoPath || null,
      bannerPath: bannerPath || null,
      tokenLogoPath: tokenLogoPath || null,
      projectImages: galleryPaths,
      projectDocuments,
      tokenName: String(form.get('tokenName') ?? '').trim(),
      tokenSymbol: String(form.get('tokenSymbol') ?? '').trim(),
      tokenDetails: String(form.get('tokenDetails') ?? '').trim(),
      tokenTotalSupply: String(form.get('tokenTotalSupply') ?? '').trim() || null,
      tokenUtility: String(form.get('tokenUtility') ?? '').trim() || null,
      tokenDistribution: String(form.get('tokenDistribution') ?? '').trim() || null,
      tokenLaunchInfo: String(form.get('tokenLaunchInfo') ?? '').trim() || null,
      tokenDeployed,
      tokenContractAddress: String(form.get('tokenContractAddress') ?? '').trim() || null,
      network: String(form.get('network') ?? '').trim(),
      smartContractDetails: String(form.get('smartContractDetails') ?? '').trim(),
      website: String(form.get('website') ?? '').trim(),
      documentationUrl: String(form.get('documentationUrl') ?? '').trim() || null,
      socialLinks: socialLinks.filter((link) => link.label.trim() && link.url.trim()),
      additionalInformation: String(form.get('additionalInformation') ?? '').trim() || null,
    };
    if (!networkCatalog.data?.items.some((network) => network.name === data.network)) {
      const message = 'Choose one of the supported blockchain networks.';
      setError(message);
      setActiveStep(2);
      requestAnimationFrame(() => focusFormError(formElement, 'select[name="network"]', message));
      return;
    }
    setError('');
    if (!paymentExempt && (latestPayment?.status === 'submitted' || latestPayment?.status === 'manual_review')) {
      setError('This payment is awaiting verification. The project stays a draft until Admin confirms it; do not submit another payment.');
      setActiveStep(3);
      return;
    }
    if (!paymentExempt && latestPayment?.status !== 'confirmed' && (!planNumber || !paymentMethodId || !transactionHash.trim())) {
      setError('Choose an active listing plan and payment method, then enter the transaction hash.');
      setActiveStep(3);
      return;
    }
    void onSubmit(data, { logo: logoFile, banner: bannerFile, tokenLogo: tokenLogoFile, gallery: galleryFiles, documents: documentFiles }, paymentExempt || latestPayment?.status === 'confirmed' ? null : {
      planNumber: planNumber ?? 0,
      paymentMethodId,
      transactionHash: transactionHash.trim(),
      proof: proofFile,
    }, 'submit');
  };
  const uploadField = (kind: 'logo' | 'banner' | 'token_logo', current: string, file: File | null, setFile: (file: File | null) => void, setPath: (value: string) => void) => (
    <label className={`${labelStyle} rounded-xl border border-dashed border-border bg-background/60 p-3.5`}>
      <span className="flex items-center gap-2 text-foreground"><ImagePlus className="h-4 w-4 text-primary" />{kind === 'logo' ? 'Project logo' : kind === 'banner' ? 'Project banner' : 'Token logo'} <span className="font-normal text-muted-foreground">· PNG, JPG or WebP · up to 5 MB</span></span>
      {current && !file && <span className="mt-2 block truncate font-mono text-[10px] font-normal text-primary">{current}</span>}
      {file && <span className="mt-2 block truncate font-mono text-[10px] font-normal text-primary">{file.name}</span>}
      <LocalImagePreview file={file} kind={kind} />
      <input aria-label={kind === 'logo' ? 'Upload project logo' : kind === 'banner' ? 'Upload project banner' : 'Upload token logo'} data-testid={`input-project-${kind}`} className="mt-2 block w-full text-xs font-normal file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-secondary-foreground" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
        const next = event.target.files?.[0] ?? null;
        const input = event.currentTarget;
        if (next && (!['image/png', 'image/jpeg', 'image/webp'].includes(next.type) || next.size > 5242880)) {
          const message = 'Choose a PNG, JPG or WebP image no larger than 5 MB.';
          setError(message);
          focusFormError(event.currentTarget.form!, `[data-testid="input-project-${kind}"]`, message);
          event.currentTarget.value = '';
          return;
        }
        if (!next) {
          setFile(null);
          setPath('');
          setError('');
          return;
        }
        setFile(null);
        setProcessingImages((count) => count + 1);
        setError('');
        void resizeProjectImage(next, kind).then((prepared) => {
          setFile(prepared);
          setPath('');
          setError('');
        }).catch((reason: unknown) => {
          const message = reason instanceof Error ? reason.message : 'Image preparation failed. Please choose another image.';
          setError(message);
          input.value = '';
        }).finally(() => setProcessingImages((count) => Math.max(0, count - 1)));
      }} />
      {processingImages > 0 && <span role="status" className="mt-2 block text-[10px] font-normal text-primary">Preparing image preview and resizing if needed…</span>}
    </label>
  );
  const field = (key: keyof ProjectInput, title: string, required = false, type = 'text', placeholder = '') => (
    <label className={labelStyle}>{title}<input name={key} type={type} required={required} defaultValue={String(initial?.[key] ?? '')} placeholder={placeholder} className={control} /></label>
  );
  const area = (key: keyof ProjectInput, title: string, rows = 3) => (
    <label className={labelStyle}>{title}<textarea name={key} rows={rows} defaultValue={String(initial?.[key] ?? '')} className={`${control} resize-y`} /></label>
  );
  const previewImages: Array<{ label: string; path: string; file: File | null; kind: 'logo' | 'banner' | 'token_logo' }> = [
    { label: 'Project logo', path: logoPath, file: logoFile, kind: 'logo' },
    { label: 'Project banner', path: bannerPath, file: bannerFile, kind: 'banner' },
    { label: 'Token logo', path: tokenLogoPath, file: tokenLogoFile, kind: 'token_logo' },
  ];
  return <form ref={formRef} noValidate onSubmit={submit} onInput={() => { setError(''); if (activeStep === 5) prepareReview(); }} onChange={() => { setError(''); if (activeStep === 5) prepareReview(); }} className="space-y-6" data-testid="form-project-listing">
    <nav aria-label="Project listing steps" className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="project-listing-stepper">
      {steps.map((step, index) => <button key={step} type="button" aria-current={activeStep === index ? 'step' : undefined} aria-label={`Step ${index + 1}: ${step}`} onClick={() => { if (index < activeStep) { setError(''); setActiveStep(index); } }} disabled={index > activeStep || busy} className={`min-h-12 rounded-lg border px-3 text-left text-[11px] font-semibold transition disabled:cursor-not-allowed ${activeStep === index ? 'border-primary bg-primary text-primary-foreground' : index < activeStep ? 'border-primary/25 bg-primary/5 text-primary' : 'border-border bg-background text-muted-foreground'}`} data-testid={`button-project-step-${index}`}>{index < activeStep ? <Check className="mr-1 inline h-3.5 w-3.5" /> : <span className="mr-1 font-mono">{index + 1}.</span>}{step}</button>)}
    </nav>

    <section data-project-step="0" hidden={activeStep !== 0} className="space-y-4">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 1 of 6</p><h3 className="mt-1 text-base font-bold">Project details</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Give reviewers the project identity and a clear description. Required fields are marked in the form.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('name', 'Project name', true, 'text', 'e.g. Meridian Protocol')}
        {field('companyName', 'Project company', false, 'text', 'Company or team name')}
        {field('companyRegistrationCountry', 'Company registration country')}
        {field('companyRegistrationNumber', 'Company registration number')}
        {field('companyWebsite', 'Company website', false, 'url', 'https://')}
        {field('ownerRepresentativeName', 'Representative name', true, 'text', 'Primary project contact')}
        {field('ownerContactEmail', 'Official contact email', true, 'email', 'team@example.com')}
        {field('ownerTelegramHandle', 'Telegram handle', true, 'text', '@project')}
        <p className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-950">Registration details and owner contacts are private. They are shared with reviewers only and never shown on public project pages.</p>
        <label className={labelStyle}>Category<select name="category" defaultValue={initial?.category ?? ''} className={control} data-testid="select-project-category"><option value="">Not classified</option>{(discoveryConfig.data?.categories ?? []).map((category) => <option key={category} value={category}>{category}</option>)}</select>{discoveryConfig.isError && <span role="alert" className="mt-1 block text-[10px] text-destructive">Category options could not load. <button type="button" onClick={() => void discoveryConfig.refetch()} className="underline" data-testid="button-retry-project-categories">Retry</button></span>}</label>
        {field('projectType', 'Project type')}
        <label className={`${labelStyle} sm:col-span-2`}>Project description<textarea name="description" required minLength={20} maxLength={10000} defaultValue={initial?.description ?? ''} placeholder="What is the project building, and why does it matter?" className={`${control} min-h-28 resize-y`} /></label>
        {area('projectLaunchInfo', 'Project launch information')}
        {area('aboutProject', 'About the project')}
        {area('projectVision', 'Project vision')}
        {area('projectMission', 'Project mission')}
        {area('problemBeingSolved', 'Problem being solved')}
        {area('projectSolution', 'Project solution')}
        {area('mainFeatures', 'Main features')}
        {area('productUtility', 'Product utility')}
        {area('ecosystemInformation', 'Ecosystem information')}
        {field('developmentStage', 'Development stage')}
        {area('targetAudience', 'Target audience')}
        {area('companyProfile', 'Company profile')}
      </div>
    </section>

    <section data-project-step="1" hidden={activeStep !== 1} className="space-y-4">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 2 of 6</p><h3 className="mt-1 text-base font-bold">Branding and images</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Upload the project logo, banner, and optional gallery. Existing images stay attached unless you remove them.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
      {uploadField('logo', logoPath, logoFile, setLogoFile, setLogoPath)}
      {uploadField('banner', bannerPath, bannerFile, setBannerFile, setBannerPath)}
      {uploadField('token_logo', tokenLogoPath, tokenLogoFile, setTokenLogoFile, setTokenLogoPath)}
      <label className={`${labelStyle} rounded-xl border border-dashed border-border bg-background/60 p-3.5 sm:col-span-2`}>
        <span className="flex items-center gap-2 text-foreground"><ImagePlus className="h-4 w-4 text-primary" />Project gallery <span className="font-normal text-muted-foreground">· up to 8 images</span></span>
        <input type="file" multiple accept="image/png,image/jpeg,image/webp" data-testid="input-project-gallery" className="mt-2 block w-full text-xs font-normal file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-secondary-foreground" onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          const input = event.currentTarget;
          const currentTotal = galleryPaths.length + galleryFiles.length;
          if (selected.some((file) => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5_242_880) || selected.length + currentTotal > 8) {
            setError('Choose PNG, JPG or WebP images up to 5 MB each, with no more than 8 gallery images.');
            event.currentTarget.value = '';
            return;
          }
          setError('');
          setProcessingImages((count) => count + 1);
          void Promise.all(selected.map((file) => resizeProjectImage(file, 'gallery'))).then((prepared) => {
            setGalleryFiles((files) => [...files, ...prepared]);
            setError('');
          }).catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : 'One of the gallery images could not be prepared.');
            input.value = '';
          }).finally(() => {
            setProcessingImages((count) => Math.max(0, count - 1));
            input.value = '';
          });
        }} />
        <span className="mt-2 flex flex-wrap gap-2">{galleryPaths.map((path, index) => <span key={`${path}-${index}`} className="inline-flex items-center gap-2 rounded-md bg-secondary px-2 py-1 font-mono text-[9px] text-secondary-foreground">{path.split('/').at(-1)}<button type="button" aria-label={`Remove gallery image ${index + 1}`} onClick={() => setGalleryPaths((paths) => paths.filter((_, i) => i !== index))} data-testid={`button-remove-gallery-existing-${index}`}>×</button></span>)}{galleryFiles.map((file, index) => <span key={`${file.name}-${index}`} className="inline-flex items-center gap-2 rounded-md bg-primary/10 px-2 py-1 font-mono text-[9px] text-primary"><LocalImagePreview file={file} kind="gallery" />{file.name}<button type="button" aria-label={`Remove ${file.name}`} onClick={() => setGalleryFiles((files) => files.filter((_, i) => i !== index))} data-testid={`button-remove-gallery-new-${index}`}>×</button></span>)}</span>
        {processingImages > 0 && <span role="status" className="mt-2 block text-[10px] font-normal text-primary">Preparing selected images…</span>}
      </label>
      </div>
    </section>

    <section data-project-step="2" hidden={activeStep !== 2} className="space-y-4">
    <div className="rounded-xl border border-border/80 bg-background/50 p-4 sm:p-5">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 3 of 6</p><h3 className="mt-1 text-base font-bold">Token and contract</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">These details identify the token and network. Admin reviews them before approval. A contract address is required only after the token is deployed.</p></div>
      <div className="mb-4 flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="h-4 w-4" /></span><div><h3 className="text-sm font-bold">Token & contract</h3><p className="text-[11px] text-muted-foreground">Details are reviewed before they appear publicly.</p></div></div>
      <label className="mb-4 flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 text-xs font-semibold"><input type="checkbox" checked={tokenDeployed} onChange={(event) => setTokenDeployed(event.target.checked)} data-testid="checkbox-token-deployed" className="mt-0.5 h-4 w-4 accent-primary" /><span>Token is deployed<p className="mt-1 font-normal leading-5 text-muted-foreground">Enable this only when the token contract is deployed on the selected network.</p></span></label>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('tokenName', 'Token name', true)}
        {field('tokenSymbol', 'Token symbol', true)}
        {field('tokenTotalSupply', 'Total token supply')}
        {field('tokenContractAddress', 'Contract address', tokenDeployed)}
        <label className={labelStyle}>Network<select name="network" required value={selectedNetwork} onChange={(event) => setSelectedNetwork(event.target.value)} data-testid="select-project-network" className={control}><option value="" disabled>Select a supported network</option>{initial?.network && !networkCatalog.data?.items.some((network) => network.name === initial.network) && <option value={initial.network} disabled>{initial.network} — select a supported network</option>}{networkCatalog.data?.items.map((network) => <option value={network.name} key={network.id}>{network.name}</option>)}</select>{networkCatalog.isError && <span role="alert" className="mt-1 block text-[11px] text-destructive">Network options could not load. <button type="button" onClick={() => networkCatalog.refetch()} className="underline">Retry</button></span>}</label>
        <label className={`${labelStyle} sm:col-span-2`}>Token details<textarea name="tokenDetails" required minLength={10} maxLength={10000} defaultValue={initial?.tokenDetails ?? ''} className={`${control} min-h-20`} placeholder="Utility, supply, and other token information" /></label>
        <label className={labelStyle}>Token utility<textarea name="tokenUtility" defaultValue={initial?.tokenUtility ?? ''} className={`${control} min-h-20`} /></label>
        <label className={labelStyle}>Token distribution<textarea name="tokenDistribution" defaultValue={initial?.tokenDistribution ?? ''} className={`${control} min-h-20`} /></label>
        <label className={`${labelStyle} sm:col-span-2`}>Token launch information<textarea name="tokenLaunchInfo" defaultValue={initial?.tokenLaunchInfo ?? ''} className={`${control} min-h-20`} /></label>
        <label className={`${labelStyle} sm:col-span-2`}>Smart-contract details<textarea name="smartContractDetails" required minLength={10} maxLength={10000} defaultValue={initial?.smartContractDetails ?? ''} className={`${control} min-h-20`} placeholder="Audit status, verification, and relevant contract notes" /></label>
      </div>
    </div>
    </section>

    <section data-project-step="3" hidden={activeStep !== 3} className="space-y-4">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 4 of 6</p><h3 className="mt-1 text-base font-bold">Listing plan and payment</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Select an Admin-configured plan and method. Amounts and destinations below are provided by the payment catalog; this form never initiates a transfer.</p></div>
      {paymentExempt ? <div className="rounded-xl border border-primary/20 bg-primary/[.04] p-4 text-sm leading-6"><strong>Payment-exempt listing.</strong> This project keeps its existing review flow and does not need a new payment.</div>
        : <div className="space-y-4">
          {pricing.isLoading ? <div role="status" className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 4 }, (_, index) => <div className="skeleton h-28 rounded-xl" key={index} />)}</div>
            : pricing.isError ? <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">Pricing and payment destinations could not load. <button type="button" onClick={() => void pricing.refetch()} className="font-semibold underline">Retry</button></div>
              : availablePlans.length === 0 ? <div className="rounded-xl border border-border bg-background/70 p-5 text-sm leading-6 text-muted-foreground">No active listing plans are available yet. An Admin must configure an active plan and payment method before payment can be submitted.</div>
                : <div className="grid gap-3 sm:grid-cols-2">{availablePlans.map((plan) => <button type="button" key={plan.planNumber} aria-pressed={planNumber === plan.planNumber} onClick={() => { setPlanNumber(plan.planNumber); setPaymentMethodId(''); }} className={`rounded-xl border p-4 text-left transition ${planNumber === plan.planNumber ? 'border-primary bg-primary/[.05] ring-2 ring-primary/10' : 'border-border bg-card hover:border-primary/35'}`} data-testid={`button-select-plan-${plan.planNumber}`}>
                  <span className="flex items-start justify-between gap-3"><span><span className="font-mono text-[9px] uppercase tracking-wide text-primary">Plan {plan.planNumber}</span><strong className="mt-1 block text-sm">{plan.name}</strong></span><span className="font-mono text-base font-bold">${plan.priceUsd}</span></span>
                  {plan.description && <span className="mt-2 block text-xs leading-5 text-muted-foreground">{plan.description}</span>}
                  <span className="mt-3 block text-[10px] text-muted-foreground">{plan.paymentMethods.length} configured payment method{plan.paymentMethods.length === 1 ? '' : 's'}</span>
                </button>)}</div>}
          {chosenPlan && <section className="rounded-xl border border-border/80 bg-background/60 p-4">
            <label className={labelStyle}>Payment method<select value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.target.value)} className={control} data-testid="select-listing-payment-method"><option value="">Select a configured method</option>{chosenPlan.paymentMethods.map(({ method }) => <option key={method.id} value={method.id}>{method.label} · {method.networkId}</option>)}</select></label>
            {chosenPaymentChoice && <div className="mt-4 grid gap-4 md:grid-cols-[1fr_auto]">
              <dl className="grid gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-lg bg-card p-3"><dt className="text-muted-foreground">Plan price</dt><dd className="mt-1 font-mono text-sm font-bold">${chosenPlan.priceUsd} USD</dd></div>
                <div className="rounded-lg bg-card p-3"><dt className="text-muted-foreground">Exact token amount</dt><dd className="mt-1 break-all font-mono text-sm font-bold">{chosenPaymentChoice.tokenAmount} {chosenPaymentChoice.method.currencySymbol}</dd></div>
                <div className="rounded-lg bg-card p-3 sm:col-span-2"><dt className="text-muted-foreground">Receiving address</dt><dd className="mt-1 break-all font-mono text-[11px]">{chosenPaymentChoice.method.receivingAddress}</dd><button type="button" onClick={() => void navigator.clipboard?.writeText(chosenPaymentChoice.method.receivingAddress)} className="mt-2 text-[10px] font-semibold text-primary underline">Copy address</button></div>
                {chosenPaymentChoice.method.instructions && <div className="rounded-lg bg-card p-3 sm:col-span-2"><dt className="text-muted-foreground">Admin instructions</dt><dd className="mt-1 whitespace-pre-wrap leading-5">{chosenPaymentChoice.method.instructions}</dd></div>}
              </dl>
              {receivingQr && <figure className="w-fit rounded-lg border border-border bg-white p-3"><img src={receivingQr} alt={`QR code for ${chosenPaymentChoice.method.receivingAddress}`} className="h-36 w-36" /><figcaption className="mt-2 max-w-36 break-all text-center font-mono text-[8px] text-muted-foreground">Address only · amount entered separately</figcaption></figure>}
            </div>}
          </section>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={`${labelStyle} sm:col-span-2`}>Transaction hash<input value={transactionHash} onChange={(event) => setTransactionHash(event.target.value)} required={!paymentExempt && latestPayment?.status !== 'confirmed'} maxLength={256} className={control} placeholder="Paste the transaction hash after sending independently" data-testid="input-listing-transaction-hash" /><span className="mt-1 block font-normal leading-4 text-muted-foreground">No wallet connection or transfer is started here. Payment is reviewed after you submit the transaction reference.</span></label>
            <label className={`${labelStyle} sm:col-span-2`}>Payment proof PDF <span className="font-normal">(optional, up to 20 MB)</span><input type="file" accept="application/pdf,.pdf" onChange={(event) => { const file = event.target.files?.[0] ?? null; if (file && (file.type !== 'application/pdf' || file.size < 1 || file.size > 20_971_520)) { setError('Choose a PDF smaller than 20 MB.'); event.currentTarget.value = ''; return; } setProofFile(file); setError(''); }} className={`${control} file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-semibold`} data-testid="input-payment-proof" />{proofFile && <span className="mt-1 block font-normal text-primary">{proofFile.name}</span>}</label>
          </div>
        </div>}
      {savedPayments.isLoading && initial?.id && <p role="status" className="text-xs text-muted-foreground">Loading saved payment records…</p>}
      {savedPayments.isError && initial?.id && <p role="alert" className="text-xs text-destructive">Saved payment history could not load. <button type="button" onClick={() => void savedPayments.refetch()} className="underline">Retry</button></p>}
      {currentPayments.length > 0 && <section className="space-y-2" aria-label="Saved payment history"><h4 className="text-xs font-bold">Payment history</h4>{currentPayments.map((payment) => <article key={payment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
        <div><p className="font-mono text-[10px] text-muted-foreground">{payment.receiptNumber} · {payment.submittedAt}</p><p className="mt-1 text-xs font-semibold">{payment.planName} · {payment.tokenAmount} {payment.currencySymbol}</p><p className="mt-1 text-[10px] capitalize text-muted-foreground">Status: {payment.status.replace('_', ' ')} · Hash: <span className="font-mono">{payment.transactionHash}</span></p>{payment.verificationReason && <p className="mt-1 text-[10px] text-destructive">{payment.verificationReason}</p>}</div>
        <button type="button" onClick={() => downloadReceipt(payment)} className="rounded-lg border border-border px-3 py-2 text-[10px] font-semibold hover:bg-secondary" data-testid={`button-download-receipt-${payment.id}`}>Download receipt</button>
      </article>)}</section>}
      {latestPayment?.status === 'confirmed' && <p className="rounded-lg border border-primary/20 bg-primary/[.04] p-3 text-xs leading-5">Payment is confirmed. Submitting this saved listing will send it to Admin for review.</p>}
      {latestPayment?.status === 'submitted' || latestPayment?.status === 'manual_review' ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">Payment is awaiting verification. The listing remains a draft until confirmation.</p> : null}
      {latestPayment?.status === 'rejected' && <p className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs leading-5 text-destructive">Payment was rejected: {latestPayment.verificationReason || 'No reason was returned.'}</p>}
    </section>

    <section data-project-step="4" hidden={activeStep !== 4} className="space-y-4">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 5 of 6</p><h3 className="mt-1 text-base font-bold">Project documents</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Upload the configured required documents and any supporting PDFs. Maximum file size: {((listingSettings.data?.maxDocumentSizeBytes ?? 20_971_520) / 1_048_576).toLocaleString()} MB; maximum five files.</p>{listingSettings.isError && <p role="alert" className="mt-1 text-[11px] text-amber-900">Document requirements could not load. <button type="button" onClick={() => void listingSettings.refetch()} className="underline">Retry</button></p>}</div>
      <label className={`${labelStyle} rounded-xl border border-dashed border-border bg-background/60 p-4`}>
        <span className="flex items-center gap-2 text-foreground"><FileCheck2 className="h-4 w-4 text-primary" />Upload PDF documents <span className="font-normal text-muted-foreground">· up to 5 files</span></span>
        <input type="file" multiple accept="application/pdf,.pdf" data-testid="input-project-documents" className="mt-3 block w-full text-xs font-normal file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-semibold file:text-secondary-foreground" onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          const input = event.currentTarget;
          const maxSize = listingSettings.data?.maxDocumentSizeBytes ?? 20_971_520;
          if (selected.some((file) => file.type !== 'application/pdf' || file.size <= 0 || file.size > maxSize) || selected.length + projectDocuments.length + documentFiles.length > 5) {
            setError(`Choose PDF files no larger than ${(maxSize / 1_048_576).toLocaleString()} MB each, with no more than five project documents.`);
            input.value = '';
            return;
          }
          setDocumentFiles((files) => {
            const required = listingSettings.data?.requiredDocuments ?? ['whitepaper'];
            const used = new Set([...projectDocuments.map((document) => document.role), ...files.map((item) => item.role)]);
            return [...files, ...selected.map((file) => {
              const requiredRole = required.find((role) => !used.has(role));
              if (requiredRole) used.add(requiredRole);
              return { file, role: (requiredRole ?? 'other') as ProjectDocumentRole };
            })];
          });
          setError('');
          input.value = '';
        }} />
        <span className="mt-3 flex flex-wrap gap-2">
          {projectDocuments.map((document, index) => <span key={document.id} className="inline-flex flex-wrap items-center gap-2 rounded-md bg-secondary px-2 py-1.5 text-[10px] text-secondary-foreground"><FileCheck2 className="h-3.5 w-3.5 shrink-0" />{document.fileName}<select aria-label={`Document role for ${document.fileName}`} value={document.role ?? 'other'} onChange={(event) => setProjectDocuments((items) => items.map((item, i) => i === index ? { ...item, role: event.target.value as ProjectDocumentRole } : item))} className="rounded border border-input bg-background px-1.5 py-1">{['whitepaper','roadmap','pitch_deck','tokenomics','audit','supporting','other'].map((role) => <option key={role} value={role}>{role.replaceAll('_', ' ')}</option>)}</select><button type="button" aria-label={`Remove ${document.fileName}`} onClick={() => setProjectDocuments((items) => items.filter((_, i) => i !== index))} data-testid={`button-remove-project-document-${index}`}>×</button></span>)}
          {documentFiles.map(({ file, role }, index) => <span key={`${file.name}-${index}`} className="inline-flex flex-wrap items-center gap-2 rounded-md bg-primary/10 px-2 py-1.5 text-[10px] text-primary"><FileCheck2 className="h-3.5 w-3.5 shrink-0" />{file.name}<select aria-label={`Document role for ${file.name}`} value={role} onChange={(event) => setDocumentFiles((items) => items.map((item, i) => i === index ? { ...item, role: event.target.value as ProjectDocumentRole } : item))} className="rounded border border-input bg-background px-1.5 py-1 text-foreground">{['whitepaper','roadmap','pitch_deck','tokenomics','audit','supporting','other'].map((item) => <option key={item} value={item}>{item.replaceAll('_', ' ')}</option>)}</select><button type="button" aria-label={`Remove ${file.name}`} onClick={() => setDocumentFiles((items) => items.filter((_, i) => i !== index))} data-testid={`button-remove-new-project-document-${index}`}>×</button></span>)}
        </span>
      </label>
    </section>

    <section data-project-step="5" hidden={activeStep !== 5} className="space-y-4">
      <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Step 6 of 6</p><h3 className="mt-1 text-base font-bold">Official links and submit</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Add the required public project links, check the summary, and submit for Admin review.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">{field('website', 'Official website', true, 'url', 'https://')}{field('documentationUrl', 'Project documentation', false, 'url', 'https://')}</div>
      <div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-bold">Social channels</h3><p className="text-[11px] text-muted-foreground">Add official, publicly accessible links.</p></div><button type="button" data-testid="button-add-social-link" onClick={() => setSocialLinks((items) => items.length < 20 ? [...items, { label: '', url: '' }] : items)} disabled={socialLinks.length >= 20} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-40"><Plus className="h-3.5 w-3.5" />Add link</button></div>
      {socialLinks.length > 0 ? <div className="space-y-2">{socialLinks.map((link, index) => <div key={index} className="grid gap-2 sm:grid-cols-[.6fr_1.4fr_auto]"><input aria-label={`Social link ${index + 1} label`} className={control} placeholder="X, Telegram…" value={link.label} onChange={(e) => setSocialLinks((items) => items.map((item, i) => i === index ? { ...item, label: e.target.value } : item))} /><input aria-label={`Social link ${index + 1} URL`} className={control} type="url" placeholder="https://" value={link.url} onChange={(e) => setSocialLinks((items) => items.map((item, i) => i === index ? { ...item, url: e.target.value } : item))} /><button type="button" aria-label={`Remove social link ${index + 1}`} onClick={() => setSocialLinks((items) => items.filter((_, i) => i !== index))} className="rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary">Remove</button></div>)}</div> : <p className="rounded-lg bg-muted/60 px-3 py-3 text-xs text-muted-foreground">No social channels added.</p>}
        <label className={labelStyle}>Additional information <span className="font-normal">(optional)</span><textarea name="additionalInformation" maxLength={5000} defaultValue={initial?.additionalInformation ?? ''} className={`${control} min-h-20`} placeholder="Anything else reviewers should know" /></label>
        <div className="grid gap-3 rounded-xl border border-border bg-background/60 p-4 sm:grid-cols-2">
          {[['Project', reviewSummary.name || 'Not entered'], ['Category', reviewSummary.category || 'Not classified'], ['Website', reviewSummary.website || 'Not entered'], ['Network', reviewSummary.network || 'Not selected'], ['Images', `${Number(Boolean(logoPath || logoFile)) + Number(Boolean(bannerPath || bannerFile)) + galleryPaths.length + galleryFiles.length} attached`], ['PDF documents', `${projectDocuments.length + documentFiles.length} attached`]].map(([label, value]) => <div key={label}><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 break-all text-xs font-semibold">{value}</p></div>)}
        </div>
        <button type="button" onClick={() => {
          const form = formRef.current;
          if (!form) return;
          const values = new FormData(form);
          const read = (key: string) => String(values.get(key) ?? '').trim();
          setPreviewData({
            name: read('name'), description: read('description'), companyName: read('companyName') || null,
            companyRegistrationCountry: read('companyRegistrationCountry') || null,
            companyRegistrationNumber: read('companyRegistrationNumber') || null,
            companyWebsite: read('companyWebsite') || null, companyProfile: read('companyProfile') || null,
            category: read('category') || null, projectType: read('projectType') || null,
            projectLaunchInfo: read('projectLaunchInfo') || null, aboutProject: read('aboutProject') || null,
            projectVision: read('projectVision') || null, projectMission: read('projectMission') || null,
            problemBeingSolved: read('problemBeingSolved') || null, projectSolution: read('projectSolution') || null,
            mainFeatures: read('mainFeatures') || null, productUtility: read('productUtility') || null,
            ecosystemInformation: read('ecosystemInformation') || null, developmentStage: read('developmentStage') || null,
            targetAudience: read('targetAudience') || null, tokenName: read('tokenName'), tokenSymbol: read('tokenSymbol'),
            tokenDetails: read('tokenDetails'), tokenTotalSupply: read('tokenTotalSupply') || null,
            tokenUtility: read('tokenUtility') || null, tokenDistribution: read('tokenDistribution') || null,
            tokenLaunchInfo: read('tokenLaunchInfo') || null, tokenDeployed,
            tokenContractAddress: read('tokenContractAddress') || null,
            tokenLogoPath: tokenLogoPath || null, network: read('network'), website: read('website') || null,
            documentationUrl: read('documentationUrl') || null,
            ownerRepresentativeName: read('ownerRepresentativeName') || null,
            ownerContactEmail: read('ownerContactEmail').toLowerCase() || null,
            ownerTelegramHandle: read('ownerTelegramHandle') || null,
            additionalInformation: read('additionalInformation') || null,
            socialLinks: socialLinks.filter((link) => link.label.trim() && link.url.trim()),
            projectImages: galleryPaths,
            projectDocuments,
            previewDocuments: [
              ...projectDocuments.map((document) => ({ fileName: document.fileName, role: document.role ?? 'other' })),
              ...documentFiles.map(({ file, role }) => ({ fileName: file.name, role })),
            ],
            previewImageCount: Number(Boolean(logoPath || logoFile)) + Number(Boolean(bannerPath || bannerFile)) + Number(Boolean(tokenLogoPath || tokenLogoFile)) + galleryPaths.length + galleryFiles.length,
          });
        }} className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary" data-testid="button-preview-project">Preview listing</button>
        <p className="rounded-lg border border-primary/15 bg-primary/[.035] px-3 py-2.5 text-xs leading-5 text-muted-foreground">Submitting sends this project listing to Admin. Only Admin approval adds it to a public project category.</p>
    </section>

    {approvalRestricted && <div role="note" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-5 text-amber-950" data-testid="notice-listing-approval-required"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>You can explore every step of the project listing workflow now. Saving a draft or submitting a listing unlocks automatically once Admin approves your Project Owner access request.</span></div>}
    {error && <FormErrorNotice message={error} testId="alert-project-form" />}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
      {busy && <p role="status" aria-live="polite" className="w-full text-xs text-primary">{busyMessage || 'Saving project details…'}</p>}
      <button type="button" onClick={() => { setError(''); setActiveStep((step) => Math.max(0, step - 1)); }} disabled={activeStep === 0 || busy} className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold disabled:opacity-40" data-testid="button-project-step-back">Back</button>
      <p className="text-xs font-semibold text-muted-foreground">Step {activeStep + 1} of {steps.length}</p>
      {allowDraftSave && <button type="submit" data-submit-intent="draft" disabled={approvalRestricted || busy || processingImages > 0} title={approvalRestricted ? 'Admin approval is required before saving a project draft.' : undefined} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-save-project-draft">{busy ? 'Saving…' : 'Save draft'}</button>}
      {activeStep < steps.length - 1
        ? <button type="button" onClick={continueStep} disabled={busy || processingImages > 0} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50" data-testid="button-project-step-continue">{processingImages > 0 ? 'Preparing images…' : 'Continue'}<ArrowUpRight className="h-4 w-4" /></button>
         : <button type="submit" disabled={approvalRestricted || busy || processingImages > 0 || networkCatalog.isPending || networkCatalog.isError} title={approvalRestricted ? 'Admin approval is required before submitting a project listing.' : undefined} data-testid="button-save-project" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">{busy || processingImages > 0 ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{processingImages > 0 ? 'Preparing images…' : busy ? 'Submitting listing…' : 'Submit project listing'}</button>}
    </div>
    {previewData && <div role="dialog" aria-modal="true" aria-labelledby="project-preview-heading" className="fixed inset-0 z-50 grid place-items-center bg-[#102d32]/55 p-4" data-testid="dialog-project-preview">
      <section className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-card-border bg-card p-5 shadow-2xl sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Private preview</p><h2 id="project-preview-heading" className="font-display mt-1 text-2xl font-bold">{previewData.name || 'Untitled project'}</h2><p className="mt-1 text-xs text-muted-foreground">{previewData.companyName || 'Company not provided'}{previewData.category ? ` · ${previewData.category}` : ''}{previewData.projectType ? ` · ${previewData.projectType}` : ''}</p></div><button type="button" onClick={() => setPreviewData(null)} className="min-h-9 rounded-lg border border-border px-3 text-xs font-semibold" data-testid="button-close-project-preview">Close preview</button></div>
        <p className="mt-4 whitespace-pre-wrap text-sm leading-6">{previewData.description || 'No description provided yet.'}</p>
        <div className="mt-4 flex flex-wrap items-start gap-3">{previewImages.map(({ label, path, file, kind }) => <div key={kind} className="min-w-28 rounded-lg border border-border p-3"><p className="text-[10px] font-semibold">{label}</p>{file ? <LocalImagePreview file={file} kind={kind} /> : path ? <p className="mt-2 text-[10px] text-primary">Image attached</p> : <p className="mt-2 text-[10px] text-muted-foreground">Not provided</p>}</div>)}</div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">{[
          ['About', previewData.aboutProject], ['Vision', previewData.projectVision], ['Mission', previewData.projectMission],
          ['Problem', previewData.problemBeingSolved], ['Solution', previewData.projectSolution], ['Features', previewData.mainFeatures],
          ['Product utility', previewData.productUtility], ['Ecosystem', previewData.ecosystemInformation],
          ['Development stage', previewData.developmentStage], ['Target audience', previewData.targetAudience],
          ['Project launch', previewData.projectLaunchInfo], ['Company profile', previewData.companyProfile],
          ['Company website', previewData.companyWebsite], ['Company registration country', previewData.companyRegistrationCountry],
          ['Company registration number · private', previewData.companyRegistrationNumber],
          ['Representative · private', previewData.ownerRepresentativeName], ['Contact email · private', previewData.ownerContactEmail],
          ['Telegram handle · private', previewData.ownerTelegramHandle],
        ].filter((item): item is [string, string] => Boolean(item[1])).map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-background/60 p-3"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5">{value}</p></div>)}</div>
        <div className="mt-5 rounded-xl border border-border p-4"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Token · {previewData.network || 'Network not selected'}</p><p className="mt-2 font-semibold">{previewData.tokenName || 'Token name'} <span className="font-mono text-primary">{previewData.tokenSymbol || 'SYMBOL'}</span></p><p className="mt-1 text-xs">{previewData.tokenDeployed ? `Contract: ${previewData.tokenContractAddress || 'Not provided'}` : 'Token not deployed'}</p>{previewData.tokenTotalSupply && <p className="mt-1 text-xs">Total supply: {previewData.tokenTotalSupply}</p>}{previewData.tokenDetails && <p className="mt-2 whitespace-pre-wrap text-xs leading-5">{previewData.tokenDetails}</p>}{previewData.tokenUtility && <p className="mt-2 whitespace-pre-wrap text-xs leading-5">Utility: {previewData.tokenUtility}</p>}{previewData.tokenDistribution && <p className="mt-2 whitespace-pre-wrap text-xs leading-5">Distribution: {previewData.tokenDistribution}</p>}{previewData.tokenLaunchInfo && <p className="mt-2 whitespace-pre-wrap text-xs leading-5">Launch: {previewData.tokenLaunchInfo}</p>}</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border p-4"><h3 className="text-sm font-bold">Official links</h3>{previewData.website && <a className="mt-2 block break-all text-xs text-primary underline" href={previewData.website} target="_blank" rel="noreferrer">{previewData.website}</a>}{previewData.documentationUrl && <a className="mt-2 block break-all text-xs text-primary underline" href={previewData.documentationUrl} target="_blank" rel="noreferrer">Documentation · {previewData.documentationUrl}</a>}{previewData.socialLinks?.map((link, index) => <a key={`${link.label}-${index}`} className="mt-2 block break-all text-xs text-primary underline" href={link.url} target="_blank" rel="noreferrer">{link.label} · {link.url}</a>)}</div>
          <div className="rounded-xl border border-border p-4"><h3 className="text-sm font-bold">Documents and images</h3><p className="mt-1 text-xs text-muted-foreground">{previewData.previewImageCount} image{previewData.previewImageCount === 1 ? '' : 's'} attached</p>{previewData.previewDocuments.length ? <ul className="mt-2 space-y-1 text-xs">{previewData.previewDocuments.map((document, index) => <li key={`${document.fileName}-${index}`}>{document.role.replaceAll('_', ' ')} · {document.fileName}</li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">No PDF documents attached</p>}</div>
        </div>
        {previewData.additionalInformation && <div className="mt-4 rounded-xl border border-border p-4"><h3 className="text-sm font-bold">Additional information</h3><p className="mt-2 whitespace-pre-wrap text-xs leading-5">{previewData.additionalInformation}</p></div>}
        <p className="mt-4 rounded-lg bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">Preview only. This draft is not public until you submit it and Admin approves it.</p>
      </section>
    </div>}
  </form>;
}

export function CampaignConfigurationForm({ initial, tokenSymbol = 'tokens', busy, fixedCampaignName, projectId, projectLocked = false, approvalRestricted = false, sectionedEdit = false, onSectionSave, onSubmit }: { initial?: ProjectCampaignInput | null; tokenSymbol?: string; busy?: boolean; fixedCampaignName?: string; projectId?: string; projectLocked?: boolean; approvalRestricted?: boolean; sectionedEdit?: boolean; onSectionSave?: (data: ProjectCampaignPatch) => Promise<ProjectCampaignRecord | null>; onSubmit: (data: ProjectCampaignWriteInput) => void }) {
  const networkCatalog = useGetBlockchainNetworks();
  const formRef = useRef<HTMLFormElement>(null);
  const [selectedNetwork, setSelectedNetwork] = useState(initial?.network ?? '');
  const [airdropType, setAirdropType] = useState(initial?.airdropType ?? '');
  const typeRequiredMessage = 'Choose Testnet or Mainnet in Airdrop type before saving the campaign.';
  const [tasks, setTasks] = useState(initial?.tasks ?? []);
  const [referralRewardAmount, setReferralRewardAmount] = useState(initial?.referralRewardAmount ?? '0');
  const [promotionTarget, setPromotionTarget] = useState(initial?.promotionTarget == null ? '' : String(initial.promotionTarget));
  const [error, setError] = useState('');
  const referralSplit = isValidTokenAmount(referralRewardAmount.trim())
    ? splitTokenAmountIntoFive(referralRewardAmount.trim())
    : null;
  const rewardsComplete = tasks.length > 0 && tasks.every((task) => isValidTokenAmount(task.rewardAmount.trim()));
  const totalTaskReward = useMemo(
    () => rewardsComplete ? sumTokenAmounts(tasks.map((task) => task.rewardAmount.trim())) : null,
    [rewardsComplete, tasks],
  );
  const targetCount = isValidPromotionTarget(promotionTarget) ? Number(promotionTarget) : null;
  const taskTokensRequired = totalTaskReward !== null && targetCount !== null
    ? multiplyTokenAmount(totalTaskReward, targetCount)
    : null;
  const referralTokensRequired = isValidTokenAmount(referralRewardAmount.trim()) && targetCount !== null
    ? multiplyTokenAmount(referralRewardAmount.trim(), targetCount)
    : null;
  const totalTokenRequirement = taskTokensRequired !== null && referralTokensRequired !== null
    ? sumTokenAmounts([taskTokensRequired, referralTokensRequired])
    : null;
  const showSectionError = (selector: string, message: string) => {
    setError(message);
    if (formRef.current) focusFormError(formRef.current, selector, message);
  };
  const saveSection = async (section: 'information' | 'tasks' | 'rewards') => {
    if (approvalRestricted) {
      setError('Admin approval of your Project Owner access request is required before saving campaign changes.');
      return;
    }
    const form = formRef.current;
    if (!form || !onSectionSave) return;
    const formData = new FormData(form);
    const read = (name: string) => String(formData.get(name) ?? '');
    const patch: ProjectCampaignPatch = {};

    if (section === 'information') {
      const name = read('name').trim();
      if (name !== (initial?.name ?? '')) {
        if (name.length < 2 || name.length > 120) {
          showSectionError('input[name="name"]', 'Campaign name must be between 2 and 120 characters.');
          return;
        }
        patch.name = name;
      }

      const description = read('description').trim();
      if (description !== (initial?.description ?? '')) {
        if (description.length < 20 || description.length > 10000) {
          showSectionError('textarea[name="description"]', 'Campaign description must be between 20 and 10,000 characters.');
          return;
        }
        patch.description = description;
      }

      const dateToIso = (value: string) => {
        if (!value) return null;
        const date = new Date(value);
        return Number.isFinite(date.getTime()) ? date.toISOString() : null;
      };
      const startsAt = dateToIso(read('startsAt'));
      const endsAt = dateToIso(read('endsAt'));
      const originalStart = initial?.startsAt ? new Date(initial.startsAt).toISOString() : null;
      const originalEnd = initial?.endsAt ? new Date(initial.endsAt).toISOString() : null;
      const startChanged = startsAt !== originalStart;
      const endChanged = endsAt !== originalEnd;
      if (startChanged || endChanged) {
        if (!startsAt || !endsAt || new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
          showSectionError('input[name="endsAt"]', 'Choose valid start and end times. The end must be later than the start.');
          return;
        }
        if (startChanged) patch.startsAt = startsAt;
        if (endChanged) patch.endsAt = endsAt;
      }

      const network = read('network').trim();
      if (network !== (initial?.network ?? '')) {
        if (!networkCatalog.data?.items.some((item) => item.name === network)) {
          showSectionError('select[name="network"]', 'Choose one of the supported blockchain networks.');
          return;
        }
        patch.network = network;
      }

      if (airdropType !== (initial?.airdropType ?? '')) {
        if (airdropType !== 'testnet' && airdropType !== 'mainnet') {
          showSectionError('select[name="airdropType"]', typeRequiredMessage);
          return;
        }
        patch.airdropType = airdropType;
      }

      const contractAddress = read('campaignContractAddress').trim() || null;
      const originalContractAddress = initial?.campaignContractAddress?.trim() || null;
      if (contractAddress !== originalContractAddress) patch.campaignContractAddress = contractAddress;
      const timezone = read('timezone').trim() || null;
      if (timezone && !validIanaTimezone(timezone)) {
        showSectionError('input[name="timezone"]', 'Enter a valid IANA timezone such as UTC or Asia/Kolkata.');
        return;
      }
      if (timezone !== (initial?.timezone ?? null)) patch.timezone = timezone;
      const campaignInstructions = read('campaignInstructions').trim() || null;
      if (campaignInstructions !== (initial?.campaignInstructions ?? null)) patch.campaignInstructions = campaignInstructions;
      const eligibilityConditions = read('eligibilityConditions').trim() || null;
      if (eligibilityConditions !== (initial?.eligibilityConditions ?? null)) patch.eligibilityConditions = eligibilityConditions;
      const limitText = read('participationLimit').trim();
      const participationLimit = limitText ? Number(limitText) : null;
      if (participationLimit !== (initial?.participationLimit ?? null)) {
        if (participationLimit !== null && (!Number.isInteger(participationLimit) || participationLimit < 1 || participationLimit > 2_147_483_647)) {
          showSectionError('input[name="participationLimit"]', 'Participation limit must be a positive whole number.');
          return;
        }
        patch.participationLimit = participationLimit;
      }
    } else if (section === 'tasks') {
      if (tasks.length < 1 || tasks.length > 50) {
        showSectionError('[data-testid="button-add-campaign-task"]', 'A campaign must contain between 1 and 50 tasks.');
        return;
      }
      for (const [index, task] of tasks.entries()) {
        const name = task.name.trim();
        const instructions = task.instructions.trim();
        if (name.length < 2 || name.length > 120) {
          showSectionError(`[aria-label="Task ${index + 1} name"]`, `Task ${index + 1} name must be between 2 and 120 characters.`);
          return;
        }
        if (!instructions || instructions.length > 5000) {
          showSectionError(`[aria-label="Task ${index + 1} instructions"]`, `Task ${index + 1} instructions must contain 1 to 5,000 characters.`);
          return;
        }
        if (!isValidTokenAmount(task.rewardAmount.trim())) {
          showSectionError(`[data-testid="input-task-reward-${index}"]`, `Task ${index + 1} reward must be a non-negative amount with up to 18 decimal places.`);
          return;
        }
        if (!task.id && !task.url?.trim()) {
          showSectionError(`[aria-label="Task ${index + 1} link"]`, `Add a URL for new task ${index + 1}.`);
          return;
        }
        if (task.url?.trim()) {
          try {
            new URL(task.url.trim());
          } catch {
            showSectionError(`[aria-label="Task ${index + 1} link"]`, `Task ${index + 1} link must be a complete URL.`);
            return;
          }
        }
      }
      if (hasDuplicateCampaignTasks(tasks, initial?.tasks ?? [])) {
        showSectionError('[data-testid="button-add-campaign-task"]', 'Remove duplicate campaign tasks before saving.');
        return;
      }
      const submittedTasks = tasks.map((task) => ({
        ...(task.id ? { id: task.id } : {}),
        type: task.type,
        name: task.name.trim(),
        instructions: task.instructions.trim(),
        url: task.url?.trim() || null,
        rewardAmount: task.rewardAmount.trim(),
        required: task.required,
      }));
      const originalTasks = (initial?.tasks ?? []).map((task) => ({
        ...(task.id ? { id: task.id } : {}),
        type: task.type,
        name: task.name,
        instructions: task.instructions,
        url: task.url ?? null,
        rewardAmount: task.rewardAmount,
        required: task.required,
      }));
      if (JSON.stringify(submittedTasks) === JSON.stringify(originalTasks)) {
        setError('No task changes to save.');
        return;
      }
      patch.tasks = submittedTasks;
    } else {
      const target = read('promotionTarget').trim();
      if (target !== String(initial?.promotionTarget ?? '')) {
        if (!isValidPromotionTarget(target)) {
          showSectionError('input[name="promotionTarget"]', 'Promotion target must be a positive whole number.');
          return;
        }
        patch.promotionTarget = Number(target);
      }

      const amount = referralRewardAmount.trim();
      if (amount !== (initial?.referralRewardAmount ?? '0')) {
        if (!isValidTokenAmount(amount)) {
          showSectionError('input[name="referralRewardAmount"]', 'Referral allocation must be a non-negative amount with up to 18 decimal places.');
          return;
        }
        patch.referralRewardAmount = amount;
      }

      const referralDetails = read('referralRewardDetails').trim() || null;
      if (referralDetails !== (initial?.referralRewardDetails ?? null)) patch.referralRewardDetails = referralDetails;

      const distributionDetails = read('tokenDistributionDetails').trim();
      if (distributionDetails !== (initial?.tokenDistributionDetails ?? '')) {
        if (distributionDetails.length < 10 || distributionDetails.length > 5000) {
          showSectionError('textarea[name="tokenDistributionDetails"]', 'Token distribution details must be between 10 and 5,000 characters.');
          return;
        }
        patch.tokenDistributionDetails = distributionDetails;
      }

      const gasPayer = read('gasPayer');
      if (gasPayer !== (initial?.gasPayer ?? '')) {
        if (gasPayer !== 'user') {
          showSectionError('input[name="gasPayer"]', 'Campaign participants sign and pay their own network gas.');
          return;
        }
        patch.gasPayer = gasPayer;
      }
    }

    if (Object.keys(patch).length === 0) {
      setError(`No ${section === 'information' ? 'campaign information' : 'reward'} changes to save.`);
      return;
    }

    setError('');
    try {
      const saved = await onSectionSave(patch);
      if (!saved) {
        setError('The server did not confirm this save. Review the Admin message and retry.');
        return;
      }
      if (patch.tasks) setTasks(saved.tasks);
    } catch {
      setError('This section could not be saved. Review the Admin message and retry.');
    }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (approvalRestricted) {
      setError('Admin approval of your Project Owner access request is required before saving a campaign.');
      return;
    }
    if (sectionedEdit) return;
    const form = new FormData(event.currentTarget);
    if (airdropType !== 'testnet' && airdropType !== 'mainnet') {
      setError(typeRequiredMessage);
      focusFormError(event.currentTarget, 'select[name="airdropType"]', typeRequiredMessage);
      return;
    }
    const timezone = String(form.get('timezone') ?? '').trim();
    if (!validIanaTimezone(timezone)) {
      const message = 'Enter a valid IANA timezone such as UTC or Asia/Kolkata.';
      setError(message);
      focusFormError(event.currentTarget, 'input[name="timezone"]', message);
      return;
    }
    const startsAt = new Date(String(form.get('startsAt') ?? ''));
    const endsAt = new Date(String(form.get('endsAt') ?? ''));
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
      const message = 'Choose a valid start and end time. The end must be later than the start.';
      setError(message);
      focusFormError(event.currentTarget, 'input[name="endsAt"]', message);
      return;
    }
    const configuredTasks = tasks.map((task) => ({
      ...task,
      name: task.name.trim(),
      instructions: task.instructions.trim(),
      rewardAmount: task.rewardAmount.trim(),
      url: task.url?.trim() || null,
    })).filter((task) => task.name && task.instructions);
    if (!configuredTasks.length) {
      const message = 'Add at least one complete campaign task with its reward before saving.';
      setError(message);
      const incompleteTask = tasks.findIndex((task) => !task.name.trim() || !task.instructions.trim());
      focusFormError(
        event.currentTarget,
        incompleteTask >= 0
          ? !tasks[incompleteTask].name.trim()
            ? `[aria-label="Task ${incompleteTask + 1} name"]`
            : `[aria-label="Task ${incompleteTask + 1} instructions"]`
          : '[data-testid="button-add-campaign-task"]',
        message,
      );
      return;
    }
    if (hasDuplicateCampaignTasks(configuredTasks, initial?.tasks ?? [])) {
      const message = 'Remove duplicate campaign tasks before saving.';
      setError(message);
      focusFormError(event.currentTarget, '[data-testid="button-add-campaign-task"]', message);
      return;
    }
    const missingNewTaskLinkIndex = configuredTasks.findIndex((task) => !task.id && !task.url);
    if (missingNewTaskLinkIndex >= 0) {
      const message = `Add a URL for task ${missingNewTaskLinkIndex + 1}.`;
      setError(message);
      focusFormError(event.currentTarget, `[aria-label="Task ${missingNewTaskLinkIndex + 1} link"]`, message);
      return;
    }
    if (!networkCatalog.data?.items.some((network) => network.name === String(form.get('network') ?? '').trim())) {
      const message = 'Choose one of the supported blockchain networks.';
      setError(message);
      focusFormError(event.currentTarget, 'select[name="network"]', message);
      return;
    }
    const invalidRewardIndex = configuredTasks.findIndex((task) => !/^[0-9]+(?:\.[0-9]{1,18})?$/.test(task.rewardAmount));
    if (invalidRewardIndex >= 0) {
      const message = 'Each task reward must be a non-negative amount with up to 18 decimal places.';
      setError(message);
      focusFormError(event.currentTarget, `[data-testid="input-task-reward-${invalidRewardIndex}"]`, message);
      return;
    }
    const referralRewardDetails = String(form.get('referralRewardDetails') ?? '').trim();
    const targetValue = String(form.get('promotionTarget') ?? '').trim();
    if (!isValidPromotionTarget(targetValue)) {
      const message = 'Promotion target must be a positive whole number.';
      setError(message);
      focusFormError(event.currentTarget, 'input[name="promotionTarget"]', message);
      return;
    }
    if (!isValidTokenAmount(referralRewardAmount.trim())) {
      const message = 'Referral allocation must be a non-negative amount with up to 18 decimal places.';
      setError(message);
      focusFormError(event.currentTarget, 'input[name="referralRewardAmount"]', message);
      return;
    }
    setError('');
    onSubmit({
      name: String(form.get('name') ?? '').trim(),
      description: String(form.get('description') ?? '').trim(),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      network: String(form.get('network') ?? '').trim(),
      airdropType,
      timezone: String(form.get('timezone') ?? '').trim() || null,
      campaignInstructions: String(form.get('campaignInstructions') ?? '').trim() || null,
      eligibilityConditions: String(form.get('eligibilityConditions') ?? '').trim() || null,
      participationLimit: String(form.get('participationLimit') ?? '').trim() ? Number(form.get('participationLimit')) : null,
      campaignContractAddress: String(form.get('campaignContractAddress') ?? '').trim() || null,
      tasks: configuredTasks,
      referralRewardAmount: referralRewardAmount.trim(),
      referralRewardDetails: referralRewardDetails || null,
      promotionTarget: Number(targetValue),
      tokenDistributionDetails: String(form.get('tokenDistributionDetails') ?? '').trim(),
      gasPayer: String(form.get('gasPayer') ?? 'user') as ProjectCampaignWriteInput['gasPayer'],
    });
  };
  const saveSectionButton = (section: 'information' | 'tasks' | 'rewards', label: string) => sectionedEdit && <button type="button" onClick={() => void saveSection(section)} disabled={approvalRestricted || busy} aria-busy={busy} title={approvalRestricted ? 'Admin approval is required before saving campaign changes.' : undefined} data-testid={`button-save-campaign-${section}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{busy ? 'Saving section…' : label}</button>;
  const removeTask = (index: number) => {
    if (sectionedEdit) {
      if (tasks.length <= 1) {
        setError('A campaign must keep at least one task. Add another task before removing this one.');
        return;
      }
      const taskName = tasks[index]?.name.trim() || `Task ${index + 1}`;
      if (!window.confirm(`Remove “${taskName}” from this campaign? Existing participation and claim records are not deleted. Tasks with recorded participation cannot be removed.`)) return;
    }
    setTasks((items) => items.filter((_, i) => i !== index));
  };
  const campaignContractSection = <section className="rounded-xl border border-border/80 bg-background/50 p-4" data-testid="section-campaign-contract">
    <div className="mb-3"><h3 className="text-sm font-bold">Campaign smart contract</h3><p className="mt-1 text-[11px] text-muted-foreground">Attach the campaign contract address after deployment. Leave blank until a real address is supplied; this configuration does not submit or verify transactions.</p></div>
    <label className={labelStyle}>Campaign contract address <span className="font-normal">(optional)</span><input name="campaignContractAddress" type="text" maxLength={256} defaultValue={initial?.campaignContractAddress ?? ''} placeholder="Not attached yet" data-testid="input-campaign-contract-address" className={control} /></label>
  </section>;
  return <form ref={formRef} onSubmit={submit} onInput={() => setError('')} onChange={() => setError('')} className="space-y-5" data-testid="form-campaign">
    {sectionedEdit && <p className="rounded-lg border border-primary/15 bg-primary/[.035] px-3 py-2.5 text-xs leading-5 text-muted-foreground">Save campaign information, participation tasks, and reward settings separately. Each save changes only that section; Admin review rules remain in effect.</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={labelStyle}>Campaign name<input name="name" required minLength={2} maxLength={120} readOnly={Boolean(fixedCampaignName)} defaultValue={fixedCampaignName ?? initial?.name ?? ''} className={control} data-testid="input-campaign-name" /></label>
      <label className={labelStyle}>Network<select name="network" required value={selectedNetwork} onChange={(event) => setSelectedNetwork(event.target.value)} data-testid="select-campaign-network" className={control}><option value="" disabled>Select a supported network</option>{initial?.network && !networkCatalog.data?.items.some((network) => network.name === initial.network) && <option value={initial.network} disabled>{initial.network} — select a supported network</option>}{networkCatalog.data?.items.map((network) => <option value={network.name} key={network.id}>{network.name}</option>)}</select><span className="mt-1 block text-[10px] font-normal leading-4 text-muted-foreground" data-testid="campaign-gas-network-coverage">Free public 24-hour receipt estimates are available for Ethereum, Base, BNB Smart Chain, Arbitrum One, Polygon PoS, and Avalanche. Other networks show unavailable; no fee is estimated without live receipts.</span>{networkCatalog.isError && <span role="alert" className="mt-1 block text-[11px] text-destructive">Network options could not load. <button type="button" onClick={() => networkCatalog.refetch()} className="underline">Retry</button></span>}</label>
       <label className={labelStyle}>Airdrop type<select name="airdropType" aria-label="Airdrop type" aria-describedby="campaign-airdrop-type-help" data-validation-message={typeRequiredMessage} required value={airdropType} onInvalid={() => setError(typeRequiredMessage)} onChange={(event) => { event.currentTarget.setCustomValidity(''); setAirdropType(event.target.value); }} className={control} data-testid="select-campaign-airdrop-type"><option value="" disabled>Choose Testnet or Mainnet</option><option value="testnet">Testnet</option><option value="mainnet">Mainnet</option></select><span id="campaign-airdrop-type-help" className="mt-1 block text-[10px] font-normal">Required: choose Testnet for a test-network campaign or Mainnet for a live-network campaign. No type is selected automatically.</span></label>
      <label className={labelStyle}>Campaign description<textarea name="description" required minLength={20} maxLength={10000} defaultValue={initial?.description ?? ''} className={`${control} min-h-24 sm:col-span-2`} placeholder="Tell participants what the campaign is about" data-testid="input-campaign-description" /></label>
      <label className={labelStyle}>Starts<input name="startsAt" type="datetime-local" required defaultValue={asLocalDate(initial?.startsAt)} className={control} data-testid="input-campaign-starts-at" /></label>
      <label className={labelStyle}>Ends<input name="endsAt" type="datetime-local" required defaultValue={asLocalDate(initial?.endsAt)} className={control} data-testid="input-campaign-ends-at" /></label>
      <label className={labelStyle}>Timezone<input name="timezone" maxLength={100} defaultValue={initial?.timezone ?? ''} placeholder="e.g. UTC" className={control} data-testid="input-campaign-timezone" /><span className="mt-1 text-[10px] font-normal text-muted-foreground">Use an IANA timezone identifier. The displayed schedule will not assume a timezone if none is saved.</span></label>
      <label className={labelStyle}>Participation limit<input name="participationLimit" type="number" min={1} max={2147483647} step={1} defaultValue={initial?.participationLimit ?? ''} placeholder="No limit" className={control} data-testid="input-campaign-participation-limit" /></label>
      <label className={`${labelStyle} sm:col-span-2`}>Campaign instructions<textarea name="campaignInstructions" maxLength={5000} defaultValue={initial?.campaignInstructions ?? ''} className={`${control} min-h-20`} placeholder="How participants should take part" data-testid="input-campaign-instructions" /></label>
      <label className={`${labelStyle} sm:col-span-2`}>Eligibility conditions<textarea name="eligibilityConditions" maxLength={5000} defaultValue={initial?.eligibilityConditions ?? ''} className={`${control} min-h-20`} placeholder="Who can participate and any eligibility rules" data-testid="input-campaign-eligibility" /></label>
    </div>
    {sectionedEdit && campaignContractSection}
    {sectionedEdit && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4"><p className="text-[11px] leading-5 text-muted-foreground">Only changed campaign information is sent. Unchanged fields, including older optional values, remain intact.</p>{saveSectionButton('information', 'Save campaign information')}</div>}
    <section className="rounded-xl border border-primary/20 bg-primary/[.025] p-4" data-testid="section-airdrop-promotion-target">
      <div className="mb-3"><h3 className="text-sm font-bold">Airdrop Promotion Target</h3><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Set the participant target used to calculate the campaign token requirement.</p></div>
      <label className={labelStyle}>How many community participants do you want to target for this Airdrop?
        <input name="promotionTarget" type="number" min={1} max={2147483647} step={1} required inputMode="numeric" value={promotionTarget} onChange={(event) => setPromotionTarget(event.target.value)} className={control} data-testid="input-promotion-target" />
      </label>
    </section>
    <section className="rounded-xl border border-border/80 p-4">
        <div className="mb-3 rounded-xl border border-primary/20 bg-primary/[.035] p-3" data-testid="default-community-voting-task">
          <p className="font-mono text-[9px] uppercase tracking-[.14em] text-primary">First task · separate reward system</p>
          <p className="mt-1 text-xs font-semibold">Community E-Voting Reward</p>
          <p className="mt-1 text-[10px] leading-5 text-muted-foreground">Configure its owner-funded allocation separately. It never enters ordinary campaign task claims or their token totals.</p>
          {projectId && <CommunityVotingOwner projectId={projectId} locked={projectLocked} />}
        </div>
        <div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-bold">Social Media Airdrop Tasks</h3><p className="text-[11px] text-muted-foreground">Add supported tasks with a link and per-participant token reward.</p></div><button type="button" data-testid="button-add-campaign-task" onClick={() => setTasks((items) => items.length < 50 ? [...items, { type: 'other', name: '', instructions: '', url: null, rewardAmount: '', required: true }] : items)} disabled={tasks.length >= 50} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-40"><Plus className="h-3.5 w-3.5" />Add More Tasks</button></div>
      {tasks.length === 0 && <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">No tasks yet. Add a task to define how participants qualify.</p>}
      <div className="space-y-3">{tasks.map((task, index) => <div key={task.id ?? index} className="rounded-lg bg-background/70 p-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_.7fr_auto]">
          <select aria-label={`Task ${index + 1} type`} data-testid={`select-task-type-${index}`} className={control} value={task.type} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, type: e.target.value as typeof task.type } : item))}>{['telegram_channel','telegram_group','x','instagram','facebook','medium','youtube','daily_tapping','discord','tiktok','website_visit','other'].map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}</select>
          <input aria-label={`Task ${index + 1} name`} data-testid={`input-task-name-${index}`} className={control} placeholder="Task name" value={task.name} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} required />
          <input aria-label={`Task ${index + 1} reward`} data-testid={`input-task-reward-${index}`} className={control} inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,18})?" placeholder="Token reward" value={task.rewardAmount} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, rewardAmount: e.target.value } : item))} required />
          <button type="button" aria-label={`Remove task ${index + 1}`} data-testid={`button-remove-campaign-task-${index}`} onClick={() => removeTask(index)} className="rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary">Remove</button>
        </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2"><textarea aria-label={`Task ${index + 1} instructions`} data-testid={`input-task-instructions-${index}`} className={`${control} min-h-16`} placeholder="Instructions" value={task.instructions} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, instructions: e.target.value } : item))} required /><div className="space-y-2"><input aria-label={`Task ${index + 1} link`} data-testid={`input-task-url-${index}`} className={control} type="url" placeholder="https://…" required={!task.id} value={task.url ?? ''} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, url: e.target.value || null } : item))} /><label className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><input type="checkbox" data-testid={`checkbox-task-required-${index}`} checked={task.required} onChange={(e) => setTasks((items) => items.map((item, i) => i === index ? { ...item, required: e.target.checked } : item))} />Required to qualify</label></div></div>
      </div>)}</div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/15 bg-primary/[.035] px-3 py-2.5" data-testid="total-task-reward">
        <span className="text-xs font-semibold">Task rewards per participant</span>
        <span className="font-mono text-sm font-bold text-primary" aria-live="polite">{totalTaskReward === null ? 'Enter valid rewards' : `${totalTaskReward} ${tokenSymbol}`}</span>
      </div>
      {sectionedEdit && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4"><p className="text-[11px] leading-5 text-muted-foreground">Existing task IDs are retained so participation stays linked to its original task.</p>{saveSectionButton('tasks', 'Save task changes')}</div>}
    </section>
    <section className="rounded-xl border border-primary/20 bg-primary/[.025] p-4" data-testid="campaign-token-funding-summary">
      <h3 className="text-sm font-bold">Token funding summary</h3>
      <p className="mt-1 text-[11px] leading-5 text-muted-foreground">The server recalculates and validates these amounts when the configuration is saved.</p>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg bg-card px-3 py-2"><dt className="text-[10px] text-muted-foreground">Promotion target</dt><dd className="mt-1 font-mono text-sm font-semibold">{targetCount?.toLocaleString() ?? 'Enter a valid target'}</dd></div>
        <div className="rounded-lg bg-card px-3 py-2"><dt className="text-[10px] text-muted-foreground">Total social task tokens</dt><dd className="mt-1 break-all font-mono text-sm font-semibold">{taskTokensRequired === null ? 'Enter valid task rewards and target' : `${taskTokensRequired} ${tokenSymbol}`}</dd></div>
        <div className="rounded-lg bg-card px-3 py-2"><dt className="text-[10px] text-muted-foreground">Total five-level referral tokens</dt><dd className="mt-1 break-all font-mono text-sm font-semibold">{referralTokensRequired === null ? 'Enter a valid referral budget and target' : `${referralTokensRequired} ${tokenSymbol}`}</dd></div>
        <div className="rounded-lg bg-primary/10 px-3 py-2"><dt className="text-[10px] text-muted-foreground">Total required tokens</dt><dd className="mt-1 break-all font-mono text-sm font-bold text-primary">{totalTokenRequirement === null ? 'Complete the inputs above' : `${totalTokenRequirement} ${tokenSymbol}`}</dd></div>
      </dl>
    </section>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-3">
       <label className={labelStyle}>Referral allocation per qualified participant<input name="referralRewardAmount" type="text" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,18})?" required value={referralRewardAmount} onChange={(event) => setReferralRewardAmount(event.target.value)} className={control} aria-describedby="referral-split-note" data-testid="input-referral-allocation" /></label>
        <div className="rounded-xl border border-[#d6e4db] bg-[#f2f7f1] p-3" data-testid="referral-split-preview" aria-live="polite">
          <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[9px] uppercase tracking-[.14em] text-[#607a6f]">Five-level equal split</p><p id="referral-split-note" className="mt-1 text-[10px] leading-4 text-[#607a6f]">One total allocation, split once when this participant first earns an eligible task reward.</p></div><span className="rounded-full bg-white px-2 py-1 font-mono text-[9px] text-[#176b64]">5 levels</span></div>
           {referralSplit ? <>
             <div className="mt-3 grid grid-cols-2 gap-2">
             <div className="rounded-lg bg-white px-3 py-2"><p className="text-[9px] text-[#71837d]">Per level</p><p className="mt-1 break-all font-mono text-xs font-semibold text-[#214944]">{referralSplit.perLevel} {tokenSymbol}</p></div>
             <div className="rounded-lg bg-white px-3 py-2"><p className="text-[9px] text-[#71837d]">Undistributed remainder</p><p className="mt-1 break-all font-mono text-xs font-semibold text-[#214944]">{referralSplit.undistributedRemainder} {tokenSymbol}</p></div>
             </div>
             <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5" aria-label="Referral token allocation by level">
               {Array.from({ length: 5 }, (_, index) => <div key={index} className="rounded-lg bg-white px-2.5 py-2">
                 <p className="text-[9px] text-[#71837d]">Level {index + 1}</p>
                 <p className="mt-1 break-all font-mono text-[10px] font-semibold text-[#214944]">{referralSplit.perLevel} {tokenSymbol}</p>
               </div>)}
             </div>
           </> : <p className="mt-2 text-[10px] text-destructive">Enter a valid non-negative amount with up to 18 decimal places.</p>}
          <p className="mt-2 text-[10px] leading-4 text-[#71837d]">Missing-level shares remain undistributed. These are accrued referral liabilities, not transfers. Task rewards are configured separately.</p>
        </div>
      </div>
      <label className={labelStyle}>Referral reward details <span className="font-normal">(optional notes)</span><textarea name="referralRewardDetails" maxLength={5000} defaultValue={initial?.referralRewardDetails ?? ''} className={`${control} min-h-20`} placeholder="Add optional information about referral terms." data-testid="input-referral-details" /></label>
      <label className={labelStyle}>Token distribution details<textarea name="tokenDistributionDetails" required minLength={10} maxLength={5000} defaultValue={initial?.tokenDistributionDetails ?? ''} className={`${control} min-h-20`} placeholder="Allocation, vesting, and delivery schedule" data-testid="input-token-distribution-details" /></label>
        <input type="hidden" name="gasPayer" value="user" data-testid="input-gas-payer" />
        <div className={labelStyle} data-testid="gas-payer-model"><span>Gas payer</span><p className="mt-1 text-xs font-normal leading-5 text-muted-foreground">Participants sign claims with their own wallet and pay network gas. Owner-sponsored gas is not enabled.</p></div>
    </div>
    {!sectionedEdit && campaignContractSection}
     {sectionedEdit && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4"><p className="text-[11px] leading-5 text-muted-foreground">Task rewards are managed with the task list. Promotion target, referral allocation, and token distribution save together under reward settings.</p>{saveSectionButton('rewards', 'Save reward settings')}</div>}
     {approvalRestricted && <div role="note" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-5 text-amber-950" data-testid="notice-campaign-approval-required"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>You can review all campaign, task, reward allocation, and E-Voting settings now. Saving or submitting a campaign requires Admin approval of your Project Owner access request.</span></div>}
     {error && <FormErrorNotice message={error} testId="alert-campaign-form" />}
    {!sectionedEdit && <button type="submit" disabled={approvalRestricted || busy || networkCatalog.isPending || networkCatalog.isError} title={approvalRestricted ? 'Admin approval is required before saving a campaign.' : undefined} data-testid="button-save-campaign" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{busy ? 'Saving campaign…' : 'Save campaign configuration'}</button>}
  </form>;
}

type DeskSection = 'dashboard' | 'projects' | 'add_project' | 'campaigns' | 'evoting' | 'rewards' | 'activity';

export default function ProjectDeskPanel({ accessRequestOnly = false, onAccessApproved }: { accessRequestOnly: boolean; onAccessApproved?: () => void }) {
  const client = useQueryClient();
  const access = useGetProjectOwnerAccess({
    query: {
      enabled: accessRequestOnly,
      queryKey: getGetProjectOwnerAccessQueryKey(),
      refetchInterval: (query) => (accessRequestOnly && query.state.data?.status === 'pending' ? 15_000 : false),
    },
  });
  const isApprovedOwner = !accessRequestOnly || access.data?.status === 'approved' || access.data?.status === 'already_owner';
  const approvedCallbackRef = useRef(onAccessApproved);
  approvedCallbackRef.current = onAccessApproved;
  const approvedNotified = useRef(false);
  useEffect(() => {
    if (accessRequestOnly && (access.data?.status === 'approved' || access.data?.status === 'already_owner') && !approvedNotified.current) {
      approvedNotified.current = true;
      approvedCallbackRef.current?.();
    }
  }, [accessRequestOnly, access.data?.status]);

  const projects = useListMyProjects({ query: { enabled: isApprovedOwner, queryKey: getListMyProjectsQueryKey() } });
  const [deskSection, setDeskSection] = useState<DeskSection>('projects');
  const [applicationMessage, setApplicationMessage] = useState('');
  const [feedback, setFeedback] = useState('');
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [editor, setEditor] = useState<'project' | 'campaign' | null>(null);
  const [projectWorkflowBusy, setProjectWorkflowBusy] = useState(false);
  const [projectWorkflowMessage, setProjectWorkflowMessage] = useState('');
  const projectWorkflowLock = useRef(false);
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  const [fundingCampaignId, setFundingCampaignId] = useState<string | null>(null);
  const requestAccess = useRequestProjectOwnerAccess();
  const createProject = useCreateProject();
  const updateProject = useUpdateMyProject();
  const uploadUrl = useRequestProjectAssetUploadUrl();
  const submitReview = useSubmitProjectForReview();
  const submitProjectPayment = useSubmitProjectPayment();
  const createCampaign = useCreateProjectCampaign();
  const updateCampaign = useUpdateProjectCampaign();
  const submitCampaignReview = useSubmitProjectCampaignForReview();
  const estimateCampaignGas = useEstimateCampaignGasFunding();
  const [campaignReviewToSubmit, setCampaignReviewToSubmit] = useState<ProjectCampaignRecord | null>(null);
  const [campaignReviewGas, setCampaignReviewGas] = useState<CampaignGasEstimate | null>(null);
  const [campaignReviewGasError, setCampaignReviewGasError] = useState('');
  const [isCalculatingCampaignGas, setIsCalculatingCampaignGas] = useState(false);
  const [campaignReviewSubmitError, setCampaignReviewSubmitError] = useState('');
  const campaignList = useListMyProjectCampaigns(activeProject?.id ?? '', { query: { enabled: !!activeProject && isApprovedOwner, queryKey: getListMyProjectCampaignsQueryKey(activeProject?.id ?? '') } });
  const analytics = useGetMyProjectAnalytics(activeProject?.id ?? '', { query: { enabled: Boolean(activeProject && isApprovedOwner), queryKey: getGetMyProjectAnalyticsQueryKey(activeProject?.id ?? '') } });
  const activeProjectDetails = useGetMyProject(activeProject?.id ?? '', { query: { enabled: Boolean(activeProject && isApprovedOwner), queryKey: getGetMyProjectQueryKey(activeProject?.id ?? '') } });
  useEffect(() => {
    if (activeProjectDetails.data && activeProjectDetails.data.id === activeProject?.id) setActiveProject(activeProjectDetails.data);
  }, [activeProjectDetails.data?.id, activeProjectDetails.data?.updatedAt]);

  const refreshAll = async (projectId?: string) => Promise.all([
    client.invalidateQueries({ queryKey: getListMyProjectsQueryKey() }),
    client.invalidateQueries({ queryKey: getGetProjectOwnerAccessQueryKey() }),
    ...(projectId ? [client.invalidateQueries({ queryKey: getGetMyProjectQueryKey(projectId) }), client.invalidateQueries({ queryKey: getListMyProjectCampaignsQueryKey(projectId) })] : []),
  ]);
  const submitOwnerProject = async (data: ProjectInput, files: { logo: File | null; banner: File | null; tokenLogo: File | null; gallery: File[]; documents: { file: File; role: ProjectDocumentRole }[] }, payment: { planNumber: number; paymentMethodId: string; transactionHash: string; proof: File | null } | null, intent: 'draft' | 'submit' = 'submit') => {
    if (projectWorkflowLock.current) return;
    projectWorkflowLock.current = true;
    setProjectWorkflowBusy(true);
    setProjectWorkflowMessage(intent === 'draft' ? 'Saving project draft…' : 'Saving project details…');
    let savedProject: ProjectRecord | null = null;
    try {
      let saved = activeProject
        ? await updateProject.mutateAsync({ projectId: activeProject.id, data })
        : await createProject.mutateAsync({ data });
      savedProject = saved;
      setActiveProject(saved);
      let finalPayload = data;
      for (const [kind, file, field, label] of [
        ['logo', files.logo, 'logoPath', 'project logo'],
        ['banner', files.banner, 'bannerPath', 'project banner'],
        ['token_logo', files.tokenLogo, 'tokenLogoPath', 'token logo'],
      ] as const) {
        if (!file) continue;
        setProjectWorkflowMessage(`Uploading ${label}…`);
        const signed = await uploadUrl.mutateAsync({ projectId: saved.id, data: { assetKind: kind, fileName: file.name, size: file.size, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' } });
        await uploadSignedImage(signed.uploadURL, file, kind);
        finalPayload = { ...finalPayload, [field]: signed.objectPath };
      }
      const galleryPaths = [...(finalPayload.projectImages ?? [])];
      for (const [index, file] of files.gallery.entries()) {
        setProjectWorkflowMessage(`Uploading gallery image ${index + 1} of ${files.gallery.length}…`);
        const signed = await uploadUrl.mutateAsync({ projectId: saved.id, data: { assetKind: 'gallery', fileName: file.name, size: file.size, contentType: file.type as 'image/png' | 'image/jpeg' | 'image/webp' } });
        await uploadSignedImage(signed.uploadURL, file, 'gallery');
        galleryPaths.push(signed.objectPath);
      }
      if (files.gallery.length) finalPayload = { ...finalPayload, projectImages: galleryPaths };
      const uploadedDocuments: NonNullable<ProjectInput['projectDocuments']> = [];
      for (const [index, { file, role }] of files.documents.entries()) {
        setProjectWorkflowMessage(`Uploading ${role.replaceAll('_', ' ')} PDF ${index + 1} of ${files.documents.length}…`);
        const signed = await uploadUrl.mutateAsync({ projectId: saved.id, data: { assetKind: 'document', fileName: file.name, size: file.size, contentType: 'application/pdf' } });
        await uploadSignedProjectDocument(signed.uploadURL, file);
        uploadedDocuments.push({ id: crypto.randomUUID(), fileName: file.name, objectPath: signed.objectPath, size: file.size, role });
      }
      if (uploadedDocuments.length) finalPayload = { ...finalPayload, projectDocuments: [...(finalPayload.projectDocuments ?? []), ...uploadedDocuments] };
      if (
        finalPayload.logoPath !== data.logoPath
        || finalPayload.bannerPath !== data.bannerPath
        || finalPayload.tokenLogoPath !== data.tokenLogoPath
        || finalPayload.projectImages !== data.projectImages
        || finalPayload.projectDocuments !== data.projectDocuments
      ) {
        setProjectWorkflowMessage('Saving uploaded files to this draft…');
        saved = await updateProject.mutateAsync({ projectId: saved.id, data: finalPayload });
      }
      savedProject = saved;
      if (intent === 'draft') {
        setActiveProject(saved);
        await refreshAll(saved.id);
        setEditor(null);
        setFeedback('Draft saved. It remains private until you explicitly submit it for review.');
        return;
      }
      if (payment) {
        let proofObjectPath: string | null = null;
        if (payment.proof) {
          setProjectWorkflowMessage('Uploading payment proof…');
          const signed = await uploadUrl.mutateAsync({ projectId: saved.id, data: { assetKind: 'document', fileName: payment.proof.name, size: payment.proof.size, contentType: 'application/pdf' } });
          await uploadSignedProjectDocument(signed.uploadURL, payment.proof);
          proofObjectPath = signed.objectPath;
        }
        setProjectWorkflowMessage('Submitting the listing payment reference…');
        const submittedPayment = await submitProjectPayment.mutateAsync({
          projectId: saved.id,
          data: {
            planNumber: payment.planNumber,
            paymentMethodId: payment.paymentMethodId,
            transactionHash: payment.transactionHash,
            proofObjectPath,
            proofSize: payment.proof?.size ?? null,
          },
        });
        await client.invalidateQueries({ queryKey: getListMyProjectPaymentsQueryKey(saved.id) });
        if (submittedPayment.status !== 'confirmed') {
          setActiveProject(saved);
          await refreshAll(saved.id);
          setFeedback(submittedPayment.status === 'rejected'
            ? `Payment was rejected: ${submittedPayment.verificationReason ?? 'No reason was returned.'} The listing remains a draft.`
            : `Payment is ${submittedPayment.status.replace('_', ' ')} and awaits verification. The listing remains a draft; it will not be sent for Admin review until payment is confirmed.`);
          return;
        }
      }
      if (saved.status !== 'review_pending') {
        setProjectWorkflowMessage('Sending the listing to Admin for review…');
        saved = await submitReview.mutateAsync({ projectId: saved.id });
      }
      savedProject = saved;
      setActiveProject(saved);
      await refreshAll(saved.id);
      setActiveCampaignId(null);
      setEditor(null);
      setFeedback('Your project details have been submitted successfully. Our team will review your submission and notify you once the review is completed.');
    } catch {
      if (savedProject) {
        setActiveProject(savedProject);
        await refreshAll(savedProject.id);
        setFeedback('The project draft was saved, but media, listing updates, or review submission did not finish. Your draft is open so you can retry.');
      } else {
        setFeedback('Could not save the listing. Your last confirmed version is unchanged; please try again.');
      }
    } finally {
      projectWorkflowLock.current = false;
      setProjectWorkflowBusy(false);
    }
  };
  const saveCampaign = async (data: ProjectCampaignWriteInput) => {
    if (!activeProject) return;
    try {
      const result = activeCampaignId
        ? await updateCampaign.mutateAsync({ campaignId: activeCampaignId, data })
        : await createCampaign.mutateAsync({ projectId: activeProject.id, data });
      await refreshAll(activeProject.id);
      setActiveCampaignId(result.id);
      setEditor(null);
      setFeedback('Campaign configuration saved. It remains private until submitted and approved.');
    } catch {
      setFeedback('Campaign configuration could not be saved. Please check the required details and retry.');
    }
  };
  const openCampaignReview = (campaign: ProjectCampaignRecord) => {
    setCampaignReviewToSubmit(campaign);
    setCampaignReviewGas(null);
    setCampaignReviewGasError('');
    setCampaignReviewSubmitError('');
    if (campaign.promotionTarget === null) {
      setCampaignReviewGasError('Set and save the Airdrop Promotion Target before submitting this campaign.');
    }
  };
  const calculateCampaignGasEstimate = async () => {
    const campaign = campaignReviewToSubmit;
    if (!campaign) return;
    if (campaign.promotionTarget === null) {
      setCampaignReviewGasError('Set and save the Airdrop Promotion Target before calculating gas.');
      return;
    }
    setCampaignReviewGas(null);
    setCampaignReviewGasError('');
    setCampaignReviewSubmitError('');
    setIsCalculatingCampaignGas(true);
    try {
      const result = await estimateCampaignGas.mutateAsync({
        data: { network: campaign.network, promotionTarget: campaign.promotionTarget },
      });
      setCampaignReviewGas(result);
    } catch {
      setCampaignReviewGasError(`No current 24-hour gas estimate is available for ${campaign.network}. The network may not have a supported free RPC source, or its RPC may be temporarily unavailable. No fee was invented.`);
    } finally {
      setIsCalculatingCampaignGas(false);
    }
  };
  const retryCampaignGasEstimate = () => {
    void calculateCampaignGasEstimate();
  };
  const confirmCampaignReview = async () => {
    if (!campaignReviewToSubmit || !campaignReviewGas) return;
    setCampaignReviewSubmitError('');
    try {
      await submitCampaignReview.mutateAsync({
        campaignId: campaignReviewToSubmit.id,
        data: { expectedUpdatedAt: campaignReviewToSubmit.updatedAt },
      });
      if (activeProject) await refreshAll(activeProject.id);
      setCampaignReviewToSubmit(null);
      setCampaignReviewGas(null);
      setFeedback('Campaign submitted for review.');
    } catch {
      setCampaignReviewSubmitError('The campaign was not submitted. It may have changed since this funding summary was prepared. Reopen the summary to calculate the latest totals before trying again.');
    }
  };
  const isSavingProject = projectWorkflowBusy || createProject.isPending || updateProject.isPending || uploadUrl.isPending || submitReview.isPending || submitProjectPayment.isPending;

  const projectItems = isApprovedOwner ? (projects.data?.items ?? []) : [];
  const campaignItems = isApprovedOwner ? (campaignList.data?.items ?? []) : [];
  const resetEditor = (next: 'project' | 'campaign' | null) => { setEditor(next); if (next === 'project') setActiveCampaignId(null); };
  const openAddProject = () => { setActiveProject(null); resetEditor('project'); setDeskSection('add_project'); };
  const accessStatus = access.data?.status ?? 'not_requested';
  const accessStatusBadge = accessStatus === 'approved' || accessStatus === 'already_owner'
    ? { label: 'APPROVED', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
    : accessStatus === 'pending'
      ? { label: 'UNDER REVIEW', tone: 'bg-amber-50 text-amber-900 border-amber-200' }
      : accessStatus === 'rejected'
        ? { label: 'NOT APPROVED', tone: 'bg-rose-50 text-rose-800 border-rose-200' }
        : accessStatus === 'admin_only'
          ? { label: 'ADMIN ACCOUNT', tone: 'bg-secondary text-secondary-foreground border-border' }
          : { label: 'NOT REQUESTED', tone: 'bg-muted text-muted-foreground border-border' };

  const deskNavItems: { key: DeskSection; label: string; icon: typeof LayoutDashboard }[] = [
    { key: 'dashboard', label: 'Project Dashboard', icon: LayoutDashboard },
    { key: 'projects', label: 'My Projects & Listing', icon: FolderKanban },
    { key: 'add_project', label: 'Add New Project', icon: Plus },
    { key: 'campaigns', label: 'Campaigns & Tasks', icon: ListChecks },
    { key: 'evoting', label: 'E-Voting', icon: Vote },
    { key: 'rewards', label: 'Rewards & Claims', icon: Coins },
    { key: 'activity', label: 'Activity & Notifications', icon: Bell },
  ];

  const accessStatusCard = !isApprovedOwner ? (
    <section className={`${panel} p-5 sm:p-6`} data-testid="section-project-owner-access">
      {access.isLoading ? (
        <div role="status" className="space-y-3"><div className="skeleton h-5 w-1/3 rounded" /><div className="skeleton h-14 rounded-xl" /></div>
      ) : access.isError ? (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm text-destructive">
          Owner-access status is unavailable. <button type="button" onClick={() => access.refetch()} className="font-semibold underline">Retry</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Project Owner Access Status</p>
              <h3 className="font-display mt-1 text-lg font-bold" data-testid="heading-owner-access-status">
                Project Owner Access: {accessStatusBadge.label}
              </h3>
            </div>
            <span className={`rounded-full border px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide ${accessStatusBadge.tone}`} data-testid="badge-owner-access-status">
              {accessStatusBadge.label}
            </span>
          </div>
          {accessStatus === 'pending' && (
            <div className="mt-4 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 text-sm leading-6 text-amber-950" data-testid="status-owner-access-pending">
              <p className="font-semibold">Your application has been submitted successfully. Our Admin team is reviewing your request.</p>
              <p className="mt-1 text-xs">Submitted {dateText(access.data?.createdAt)}. You can browse the complete Project Desk dashboard and menus below; creating, editing, and submitting projects will unlock automatically once Admin approves your request.</p>
              {access.data?.message && <p className="mt-2 text-xs">Your note: {access.data.message}</p>}
              {access.data?.reviewReason && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-white/70 p-3 text-xs" data-testid="text-owner-access-clarification">
                  <p className="font-semibold">Admin requested clarification</p>
                  <p className="mt-1">{access.data.reviewReason}</p>
                  <button type="button" onClick={() => setDeskSection('activity')} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-md border border-amber-400 px-2.5 text-[11px] font-semibold hover:bg-amber-100">
                    Open Project Activity &amp; Support<ArrowUpRight className="h-3 w-3" />
                  </button>
                  <p className="mt-1 text-[10px]">Reply through Project Desk support. Your existing request remains under review; do not submit another request.</p>
                </div>
              )}
            </div>
          )}
          {accessStatus === 'admin_only' && (
            <div className="mt-4 rounded-xl bg-secondary/70 p-4 text-sm leading-6 text-secondary-foreground">
              Administrator accounts manage owner requests and project listings from the Admin Panel unless granted separate Project Desk access.
            </div>
          )}
          {(accessStatus === 'not_requested' || accessStatus === 'rejected') && (
            <form
              data-testid="form-owner-access-request"
              onSubmit={(event) => {
                event.preventDefault();
                requestAccess.mutate({ data: { message: applicationMessage.trim() || null } }, {
                  onSuccess: async (result) => {
                    await client.invalidateQueries({ queryKey: getGetProjectOwnerAccessQueryKey() });
                    setApplicationMessage('');
                    setFeedback(`Access request ${result.status === 'pending' ? 'submitted for Admin review' : 'updated'}.`);
                  },
                  onError: () => setFeedback('The access request could not be submitted. Please retry.'),
                });
              }}
              className="mt-4 space-y-3"
            >
              {access.data?.reviewReason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-900" data-testid="text-owner-access-review-reason">
                  Admin review note: {access.data.reviewReason}
                </div>
              )}
              <label className={labelStyle}>
                Tell us about your team and project plans <span className="font-normal">(optional)</span>
                <textarea maxLength={2000} value={applicationMessage} onChange={(e) => setApplicationMessage(e.target.value)} className={`${control} min-h-20`} placeholder="Share your project website, launch timeline, and who will manage the listing." data-testid="input-owner-access-message" />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-muted-foreground">Submitting unlocks project creation and publishing after Admin approval. You can inspect all Project Desk menus below right now.</p>
                <button type="submit" disabled={requestAccess.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" data-testid="button-submit-owner-access">
                  {requestAccess.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
                  {requestAccess.isPending ? 'Submitting request…' : accessStatus === 'rejected' ? 'Resubmit request' : 'Request owner access'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  ) : null;

  return <div className="mt-8 space-y-6" data-testid="section-project-desk">
    {accessStatusCard}
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[.16em] text-primary">Owner workspace / project listings</p>
        <h2 className="font-display mt-1 text-2xl font-bold">Project Desk</h2>
        <p className="mt-1 text-sm text-muted-foreground">Create and manage project listings, token &amp; reward allocations, tasks, campaigns, E-Voting, and review status.</p>
      </div>
      <button type="button" onClick={openAddProject} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
        <Plus className="h-4 w-4" />New project listing
      </button>
    </header>

    <nav aria-label="Project Desk menu" className="flex gap-1.5 overflow-x-auto pb-1" data-testid="project-desk-navigation">
      {deskNavItems.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={deskSection === key}
          onClick={() => {
            setDeskSection(key);
            if (key === 'add_project') { setActiveProject(null); resetEditor('project'); }
            else if (key === 'projects' && editor === 'project' && !activeProject) setEditor(null);
          }}
          data-testid={`tab-project-desk-${key}`}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${deskSection === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground/80 hover:bg-secondary'}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </button>
      ))}
    </nav>

    {deskSection === 'dashboard' && (
      <section className="space-y-5" data-testid="section-project-desk-dashboard">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['My Projects', projectItems.length, isApprovedOwner ? 'Total project listings' : 'Available after Admin approval'],
            ['Approved Listings', projectItems.filter((p) => p.status === 'approved').length, 'Published to discovery'],
            ['Pending Review', projectItems.filter((p) => p.status === 'review_pending' || p.status === 'changes_requested').length, 'Awaiting Admin review'],
            ['Project Owner Access', isApprovedOwner ? 'Approved' : accessStatusBadge.label, isApprovedOwner ? 'Full creation & publishing enabled' : 'Protected actions unlock on approval'],
          ].map(([label, value, sub]) => (
            <div key={String(label)} className={`${panel} p-4`}>
              <p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="mt-1 font-display text-2xl font-bold">{value}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            { title: 'Project Listing & Submission', desc: 'Configure project details, branding, token & smart-contract details, listing plan, documents, and official links.', action: 'Open Project Listing', section: 'add_project' as DeskSection },
            { title: 'My Projects & Review Status', desc: 'Track Draft, Pending, Changes Requested, Approved, and Rejected project listings with Admin feedback.', action: 'Open My Projects', section: 'projects' as DeskSection },
            { title: 'Campaigns, Tasks & Rewards', desc: 'Configure airdrop campaigns, add and manage tasks, set promotion targets, and configure five-level referral rewards.', action: 'Open Campaigns & Tasks', section: 'campaigns' as DeskSection },
            { title: 'E-Voting Configuration', desc: 'Review Community E-Voting eligibility, 72-hour voting rounds, and Community E-Voting Reward settings.', action: 'Open E-Voting', section: 'evoting' as DeskSection },
            { title: 'Reward & Claim Management', desc: 'Inspect campaign funding, token allocation requirements, native network gas estimates, and claim readiness.', action: 'Open Rewards & Claims', section: 'rewards' as DeskSection },
            { title: 'Activity, History & Notifications', desc: 'View project submission history, review updates, and communicate with Admin support.', action: 'Open Activity & Support', section: 'activity' as DeskSection },
          ].map((card) => (
            <div key={card.title} className={`${panel} flex flex-col justify-between p-5`}>
              <div>
                <h3 className="font-display text-base font-bold">{card.title}</h3>
                <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{card.desc}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDeskSection(card.section);
                  if (card.section === 'add_project') openAddProject();
                }}
                className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary"
              >
                {card.action}<ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
    )}

    {deskSection === 'add_project' && (
      <section className={`${panel} p-4 sm:p-6`} data-testid="section-project-desk-add-project">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Add New Project · 6-step wizard</p>
            <h3 className="font-display mt-1 text-xl font-bold">Project Listing &amp; Token Configuration</h3>
          </div>
          <button type="button" onClick={() => { setEditor(null); setDeskSection('projects'); }} disabled={isSavingProject} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Back to My Projects</button>
        </div>
        <ProjectListingForm
          key="new-project-tab"
          initial={null}
          busy={isSavingProject}
          busyMessage={projectWorkflowMessage}
          allowDraftSave
          approvalRestricted={!isApprovedOwner}
          onSubmit={submitOwnerProject}
        />
      </section>
    )}

    {deskSection === 'campaigns' && (
      <section className={`${panel} space-y-5 p-4 sm:p-6`} data-testid="section-project-desk-campaigns">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Campaign Management · Add &amp; Manage Tasks · Reward Allocation</p>
            <h3 className="font-display mt-1 text-xl font-bold">Campaigns, Tasks &amp; Reward Allocation</h3>
          </div>
          {isApprovedOwner && projectItems.length > 0 && (
            <select
              aria-label="Select project for campaigns"
              value={activeProject?.id ?? ''}
              onChange={(e) => {
                const found = projectItems.find((p) => p.id === e.target.value) ?? null;
                setActiveProject(found);
                setActiveCampaignId(null);
              }}
              className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold"
            >
              <option value="">Choose a project…</option>
              {projectItems.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        {!isApprovedOwner ? (
          <CampaignConfigurationForm
            key="preview-campaign-form"
            tokenSymbol="TOKENS"
            approvalRestricted
            onSubmit={() => undefined}
          />
        ) : !activeProject ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center">
            <ListChecks className="mx-auto h-7 w-7 text-primary/60" />
            <p className="mt-3 text-sm font-semibold">{projectItems.length ? 'Select one of your projects above to manage its campaigns and tasks.' : 'Create your first project listing to add campaigns and tasks.'}</p>
            {!projectItems.length && <button type="button" onClick={openAddProject} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"><Plus className="h-3.5 w-3.5" />Add New Project</button>}
          </div>
        ) : (
          <CampaignConfigurationForm
            key={activeCampaignId ?? `campaign-tab-${activeProject.id}`}
            initial={campaignItems.find((item) => item.id === activeCampaignId)}
            tokenSymbol={activeProject.tokenSymbol}
            projectId={activeProject.id}
            projectLocked={activeProject.isLocked}
            busy={createCampaign.isPending || updateCampaign.isPending}
            onSubmit={saveCampaign}
          />
        )}
      </section>
    )}

    {deskSection === 'evoting' && (
      <section className={`${panel} space-y-4 p-4 sm:p-6`} data-testid="section-project-desk-evoting">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">E-Voting Configuration · Community E-Voting Reward</p>
            <h3 className="font-display mt-1 text-xl font-bold">Community E-Voting</h3>
            <p className="mt-1 text-xs text-muted-foreground">Configure 72-hour simple-majority governance proposals and owner-funded Community E-Voting Rewards for approved campaigns.</p>
          </div>
          {isApprovedOwner && projectItems.length > 0 && (
            <select
              aria-label="Select project for E-Voting"
              value={activeProject?.id ?? ''}
              onChange={(e) => setActiveProject(projectItems.find((p) => p.id === e.target.value) ?? null)}
              className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold"
            >
              <option value="">Choose a project…</option>
              {projectItems.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        {!isApprovedOwner ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-6 text-amber-950">
            <p className="flex items-center gap-1.5 font-semibold"><Lock className="h-3.5 w-3.5" />E-Voting configuration unlocks after Project Owner approval</p>
            <p className="mt-1">Once approved by Admin and your project has an eligible campaign, you can propose Community E-Voting rounds, fund voter rewards, and track live outcomes directly from this tab.</p>
          </div>
        ) : activeProject ? (
          <CommunityVotingOwner
            projectId={activeProject.id}
            locked={activeProject.isLocked}
          />
        ) : (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
            Select a project with an active campaign configuration to manage Community E-Voting rounds and voter rewards.
          </div>
        )}
      </section>
    )}

    {deskSection === 'rewards' && (
      <section className={`${panel} space-y-4 p-4 sm:p-6`} data-testid="section-project-desk-rewards">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Reward &amp; Claim Management · Token &amp; Gas Funding</p>
            <h3 className="font-display mt-1 text-xl font-bold">Rewards, Funding &amp; Claims</h3>
            <p className="mt-1 text-xs text-muted-foreground">Inspect token funding requirements, five-level referral reserves, native gas estimates, and claim readiness for each campaign.</p>
          </div>
          {isApprovedOwner && projectItems.length > 0 && (
            <select
              aria-label="Select project for rewards"
              value={activeProject?.id ?? ''}
              onChange={(e) => setActiveProject(projectItems.find((p) => p.id === e.target.value) ?? null)}
              className="rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold"
            >
              <option value="">Choose a project…</option>
              {projectItems.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        {!isApprovedOwner ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-6 text-amber-950">
            <p className="flex items-center gap-1.5 font-semibold"><Lock className="h-3.5 w-3.5" />Reward funding and claim controls unlock after Admin approval</p>
            <p className="mt-1">After your Project Owner access is approved and you configure a campaign, this section tracks social task tokens, five-level referral allocations, live network gas estimates, and verified claim balances.</p>
          </div>
        ) : activeProject && campaignItems.length > 0 ? (
          <div className="space-y-4">
            {campaignItems.map((campaign) => (
              <div key={campaign.id} className="rounded-xl border border-border p-4">
                <p className="text-sm font-bold">{campaign.name} <span className="font-mono text-[10px] font-normal text-muted-foreground">· {campaign.network}</span></p>
                <CampaignFundingPanel campaignId={campaign.id} />
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
            Select a project with a saved campaign to inspect reward allocations, funding status, and claim management.
          </div>
        )}
      </section>
    )}

    {deskSection === 'activity' && (
      <section className="space-y-5" data-testid="section-project-desk-activity">
        <div className={`${panel} p-5`}>
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground"><History className="h-3.5 w-3.5" />Project Activity, Notifications &amp; History</p>
          <h3 className="font-display mt-1 text-xl font-bold">Submission &amp; Review History</h3>
          {projectItems.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">{isApprovedOwner ? 'No project submissions yet. Once you create or submit a listing, its review timeline and notifications appear here.' : 'Your access request status is tracked at the top of Project Desk. Project submission history will appear here once approved and submitted.'}</p>
          ) : (
            <ul className="mt-4 divide-y divide-border/70 text-xs">
              {projectItems.map((project) => (
                <li key={project.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-semibold">{project.name}</p>
                    <p className="text-[11px] text-muted-foreground">Status: {ownerApprovalLabel(project.status)}{project.reviewReason ? ` · Note: ${project.reviewReason}` : ''}</p>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">Updated {dateText(project.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <SupportInbox projectContext={activeProject ? {
          projectId: activeProject.id,
          projectName: activeProject.name,
          campaigns: campaignItems.map(({ id, name }) => ({ id, name })),
        } : undefined} />
      </section>
    )}

    {deskSection === 'projects' && (isApprovedOwner && projects.isLoading ? <div role="status" className={`${panel} grid gap-3 p-5 sm:grid-cols-2`}><div className="skeleton h-28 rounded-xl" /><div className="skeleton h-28 rounded-xl" /></div> : isApprovedOwner && projects.isError ? <div role="alert" className={`${panel} p-6 text-sm text-destructive`}>Your project listings could not load. <button onClick={() => projects.refetch()} className="font-semibold underline">Retry</button></div> : projectItems.length === 0 && !activeProject && !editor ? <div className={`${panel} grid justify-items-center px-5 py-12 text-center`}><span className="grid h-12 w-12 place-items-center rounded-2xl bg-secondary text-primary"><FolderKanban className="h-5 w-5" /></span><h3 className="font-display mt-4 text-xl font-bold">Start with your project listing</h3><p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">{isApprovedOwner ? 'Add your project details and submit one listing to Admin for review.' : 'Explore the complete project listing wizard, campaign setup, and E-Voting menus. Submitting a listing unlocks once Admin approves your access request.'}</p><button type="button" onClick={openAddProject} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-semibold hover:bg-secondary"><Plus className="h-4 w-4" />Create first listing</button></div> :
      <div className="grid gap-5 lg:grid-cols-[minmax(240px,.72fr)_minmax(0,1.28fr)]">
          <section className={`${panel} overflow-hidden`}><div className="border-b border-border/70 px-4 py-4"><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Your projects</p><p className="mt-1 text-sm font-semibold">{projectItems.length} {projectItems.length === 1 ? 'project' : 'projects'}</p></div><div className="divide-y divide-border/70">{projectItems.map((project) => <button key={project.id} onClick={() => { setActiveProject(project); setEditor(null); setActiveCampaignId(null); }} aria-pressed={activeProject?.id === project.id} className={`w-full p-4 text-left transition-colors hover:bg-secondary/50 ${activeProject?.id === project.id ? 'bg-primary/5' : ''}`}><div className="flex items-start justify-between gap-2"><span className="truncate text-sm font-semibold">{project.name}</span><span className={`shrink-0 rounded-full px-2 py-1 font-mono text-[9px] uppercase ${project.status === 'approved' ? 'bg-emerald-50 text-emerald-800' : project.status === 'rejected' ? 'bg-rose-50 text-rose-800' : project.status === 'review_pending' || project.status === 'changes_requested' ? 'bg-amber-50 text-amber-900' : 'bg-muted text-muted-foreground'}`}>{ownerApprovalLabel(project.status)}</span></div><p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{project.network} · {project.tokenSymbol}</p>{project.status === 'approved' ? <p className="mt-1 text-[10px] capitalize text-primary">Lifecycle: {project.projectStatus} · Rank {project.displayOrder}</p> : <p className="mt-1 text-[10px] text-muted-foreground">Lifecycle status and rank are assigned after approval.</p>}{project.reviewReason && <p className="mt-2 line-clamp-2 text-[11px] text-amber-900">Admin feedback: {project.reviewReason}</p>}</button>)}</div></section>
        <div className={`${panel} min-w-0 p-4 sm:p-6`}>
          {!activeProject && !editor && <div className="grid min-h-64 place-items-center text-center"><div><FolderKanban className="mx-auto h-8 w-8 text-primary/60" /><p className="mt-3 text-sm font-semibold">Choose a listing to manage</p><p className="mt-1 text-xs text-muted-foreground">Your review status and campaign controls will appear here.</p></div></div>}
           {editor === 'project' && <><div className="mb-5 flex items-center justify-between"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">{activeProject ? 'Edit listing' : 'New draft'}</p><h3 className="font-display mt-1 text-xl font-bold">{activeProject?.name ?? 'Project details'}</h3></div><button onClick={() => setEditor(null)} disabled={isSavingProject} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:opacity-50">Cancel</button></div><ProjectListingForm key={activeProject?.id ?? 'new-project'} initial={activeProject} busy={isSavingProject} busyMessage={projectWorkflowMessage} allowDraftSave approvalRestricted={!isApprovedOwner} onSubmit={submitOwnerProject} /></>}
            {activeProject && !editor && <><div className="flex flex-wrap items-start justify-between gap-4"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center overflow-hidden rounded-xl bg-secondary font-display text-lg font-bold text-primary">{activeProject.logoPath ? <img className="h-full w-full object-cover" src={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/projects/${activeProject.id}/assets/logo`} alt="" /> : activeProject.name.slice(0, 1).toUpperCase()}</span><div><p className="font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">Project / {activeProject.network}</p><h3 className="font-display text-xl font-bold">{activeProject.name}</h3><p className="text-xs text-muted-foreground">{activeProject.tokenName} ({activeProject.tokenSymbol})</p></div></div><div className="flex flex-wrap gap-2"><span className="rounded-full bg-secondary px-3 py-1.5 text-[10px] font-semibold">{ownerApprovalLabel(activeProject.status)}</span>{activeProject.isLocked && <span data-testid={`status-project-locked-${activeProject.id}`} className="rounded-full bg-rose-50 px-3 py-1.5 text-[10px] font-semibold">Editing paused by Admin</span>}</div></div>
            {activeProject.reviewReason && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">Admin review note: {activeProject.reviewReason}</p>}
             {activeProject.status === 'changes_requested' && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">Update and save the requested changes before you submit this listing for review again.</p>}
              <p className="mt-4 text-sm leading-6 text-muted-foreground">{activeProject.description}</p>{activeProject.status === 'approved' ? <p className="mt-3 rounded-lg bg-primary/5 p-3 text-xs font-semibold text-primary">Project lifecycle status: <span className="capitalize">{activeProject.projectStatus}</span>{activeProject.displayOrder ? ` · Rank ${activeProject.displayOrder}` : ''}</p> : <p className="mt-3 rounded-lg bg-secondary/70 p-3 text-xs text-secondary-foreground">Lifecycle status and rank are assigned after Admin approval.</p>}<div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-background/70 p-3"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Submitted</p><p className="mt-1 text-sm font-semibold">{dateText(activeProject.submittedAt)}</p></div><div className="rounded-lg bg-background/70 p-3"><p className="font-mono text-[9px] uppercase tracking-wide text-muted-foreground">Official contact</p><p className="mt-1 break-all text-sm font-semibold">{activeProject.ownerContactEmail ?? 'Not provided'}</p></div></div>
            <section className="mt-4 rounded-xl border border-border/70 bg-background/50 p-4" data-testid={`owner-project-analytics-${activeProject.id}`}><div className="flex flex-wrap items-end justify-between gap-2"><div><p className="font-mono text-[9px] uppercase tracking-wider text-primary">Owner analytics</p><h4 className="mt-1 text-sm font-bold">Project performance</h4></div>{analytics.data && <span className="text-[9px] text-muted-foreground">Updated {dateText(analytics.data.generatedAt)}</span>}</div>
              {analytics.isLoading ? <div role="status" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div> : analytics.isError ? <p role="alert" className="mt-3 text-xs text-destructive" data-testid="alert-owner-analytics">Analytics could not load. <button type="button" onClick={() => void analytics.refetch()} className="underline" data-testid="button-retry-owner-analytics">Retry</button></p> : analytics.data && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Participants', analytics.data.participants], ['Unique visitors', analytics.data.uniqueVisitors], ['Likes', analytics.data.likes], ['Task completions', analytics.data.taskCompletions], ['Successful claims', analytics.data.successfulClaims], ['Rewards claimed', analytics.data.totalRewardsClaimed], ['Remaining balance', analytics.data.remainingRewardBalance], ['7-day activity', analytics.data.engagementLastSevenDays]].map(([title, value]) => <div key={String(title)} className="rounded-lg bg-card px-3 py-2"><p className="text-[9px] text-muted-foreground">{title}</p><p className="mt-1 font-mono text-xs font-semibold">{value === null ? 'Not reported' : value}</p></div>)}</div>}
            </section>
              <div className="mt-5 flex flex-wrap gap-2"><button onClick={() => setEditor('project')} disabled={activeProject.isLocked || !isApprovedOwner} title={activeProject.isLocked ? 'This listing is locked by Admin.' : undefined} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50">Edit listing</button>{activeProject.status !== 'review_pending' && activeProject.status !== 'changes_requested' && <button onClick={() => { if (window.confirm('Submit this project listing to Admin for review?')) submitReview.mutate({ projectId: activeProject.id }, { onSuccess: async () => { await refreshAll(activeProject.id); setFeedback('Listing submitted for Admin review.'); }, onError: () => setFeedback('Could not submit this listing. Save complete project details and try again.') }); }} disabled={submitReview.isPending || activeProject.isLocked || !isApprovedOwner} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{submitReview.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}{submitReview.isPending ? 'Submitting…' : 'Submit for review'}</button>}</div>
            <div className="mt-7 border-t border-border/70 pt-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">Campaigns</p><h4 className="mt-1 text-base font-bold">Campaign configurations</h4></div><button data-testid="button-add-campaign" onClick={() => { setActiveCampaignId(null); setEditor('campaign'); }} disabled={activeProject.isLocked || !isApprovedOwner} title={activeProject.isLocked ? 'This listing is locked by Admin.' : undefined} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-3.5 w-3.5" />Add campaign</button></div>
            {campaignList.isLoading ? <div role="status" className="mt-4 space-y-2"><div className="skeleton h-14 rounded-lg" /><div className="skeleton h-14 rounded-lg" /></div> : campaignList.isError ? <p className="mt-4 text-xs text-destructive">Campaigns could not load. <button onClick={() => campaignList.refetch()} className="underline">Retry</button></p> : campaignItems.length ? <div className="mt-3 divide-y divide-border/70 rounded-lg border border-border/70">{campaignItems.map((campaign) => <div key={campaign.id} className="p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-semibold">{campaign.name}</p><p className="mt-1 font-mono text-[10px] text-muted-foreground">{campaign.network} · {campaign.status.replace('_', ' ')}</p><p className="mt-1 break-all text-[10px] text-muted-foreground">Campaign contract: <span className="font-mono text-foreground">{campaign.campaignContractAddress ?? 'Not attached yet'}</span></p>{(activeProject.isLocked || campaign.isLocked) && <p className="mt-1 text-[10px] font-semibold text-rose-800">{campaign.isLocked ? 'Locked by Admin' : 'Unavailable while the project is locked'}</p>}{campaign.reviewReason && <p className="mt-1 text-[10px] text-rose-800">{campaign.reviewReason}</p>}</div>
                <div className="flex flex-wrap gap-2">
                  <button data-testid={`button-edit-campaign-${campaign.id}`} onClick={() => { setActiveCampaignId(campaign.id); setEditor('campaign'); }} disabled={activeProject.isLocked || campaign.isLocked || !isApprovedOwner} title={campaign.isLocked || activeProject.isLocked ? 'This campaign cannot be edited while it is locked.' : undefined} className="rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-50">Edit</button>
                  <button type="button" aria-expanded={fundingCampaignId === campaign.id} aria-controls={`section-campaign-funding-${campaign.id}`} data-testid={`button-campaign-funding-${campaign.id}`} onClick={() => setFundingCampaignId((current) => current === campaign.id ? null : campaign.id)} className="rounded-md border border-border px-2.5 py-1.5 text-[10px] font-semibold hover:bg-secondary">{fundingCampaignId === campaign.id ? 'Hide funding' : 'Funding details'}</button>
                    {campaign.status !== 'review_pending' && <button data-testid={`button-review-campaign-${campaign.id}`} onClick={() => openCampaignReview(campaign)} disabled={submitCampaignReview.isPending || isCalculatingCampaignGas || activeProject.isLocked || campaign.isLocked || !isApprovedOwner} className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50">Review funding & submit</button>}
                </div>
              </div>
              {fundingCampaignId === campaign.id && <CampaignFundingPanel campaignId={campaign.id} />}
            </div>)}</div> : <p className="mt-4 rounded-lg bg-muted/60 p-4 text-center text-xs text-muted-foreground">No campaign configuration yet.</p>}
            </div>
          </>}
          {editor === 'campaign' && activeProject && <><div className="mb-5 flex items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">{activeCampaignId ? 'Edit campaign' : 'New campaign'} · {activeProject.name}</p><h3 className="font-display mt-1 text-xl font-bold">Airdrop Configuration</h3><p className="mt-1 text-xs text-muted-foreground">Campaign edits also require Admin review before publication.</p></div><button onClick={() => setEditor(null)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">Cancel</button></div><CampaignConfigurationForm key={activeCampaignId ?? 'new-campaign'} initial={campaignItems.find((item) => item.id === activeCampaignId)} tokenSymbol={activeProject.tokenSymbol} projectId={activeProject.id} projectLocked={activeProject.isLocked} approvalRestricted={!isApprovedOwner} busy={createCampaign.isPending || updateCampaign.isPending} onSubmit={saveCampaign} /></>}
        </div>
      </div>)}
    {campaignReviewToSubmit && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4" data-testid="dialog-campaign-funding-confirmation">
      <section role="dialog" aria-modal="true" aria-labelledby="campaign-funding-confirmation-title" className="my-auto w-full max-w-2xl rounded-2xl border border-border bg-card p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4"><div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Final funding summary</p><h3 id="campaign-funding-confirmation-title" className="font-display mt-1 text-xl font-bold">{campaignReviewToSubmit.name}</h3><p className="mt-1 text-xs text-muted-foreground">Network: <span className="font-semibold text-foreground">{campaignReviewToSubmit.network}</span>. Review token and native gas requirements before sending this campaign to Admin.</p></div><button type="button" data-testid="button-close-funding-summary" onClick={() => { setCampaignReviewToSubmit(null); setCampaignReviewGas(null); }} aria-label="Close funding summary" className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-secondary">Close</button></div>
        <dl className="mt-5 grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Promotion target</dt><dd className="mt-1 font-mono text-sm font-semibold">{campaignReviewToSubmit.promotionTarget?.toLocaleString() ?? 'Not set'}</dd></div>
          <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Social task tokens required</dt><dd className="mt-1 break-all font-mono text-sm font-semibold">{campaignReviewToSubmit.taskTokensRequired === null ? 'Target required' : `${campaignReviewToSubmit.taskTokensRequired} ${activeProject?.tokenSymbol ?? 'tokens'}`}</dd></div>
          <div className="rounded-lg bg-background/70 p-3"><dt className="text-[10px] text-muted-foreground">Five-level referral tokens required</dt><dd className="mt-1 break-all font-mono text-sm font-semibold">{campaignReviewToSubmit.referralTokensRequired === null ? 'Target required' : `${campaignReviewToSubmit.referralTokensRequired} ${activeProject?.tokenSymbol ?? 'tokens'}`}</dd></div>
          <div className="rounded-lg bg-primary/10 p-3"><dt className="text-[10px] text-muted-foreground">Total token requirement</dt><dd className="mt-1 break-all font-mono text-sm font-bold text-primary">{campaignReviewToSubmit.totalTokenRequirement === null ? 'Target required' : `${campaignReviewToSubmit.totalTokenRequirement} ${activeProject?.tokenSymbol ?? 'tokens'}`}</dd></div>
        </dl>
        <div className="mt-4 rounded-xl border border-border bg-background/60 p-4">
           <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-bold">Network gas estimate</h4><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Maximum claim volume assumes every targeted participant uses both allowed claim attempts.</p></div>{isCalculatingCampaignGas && <span role="status" data-testid="status-campaign-gas-calculation" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Reading recent receipts…</span>}</div>
           {!campaignReviewGas && !campaignReviewGasError && campaignReviewToSubmit.promotionTarget !== null && <button type="button" data-testid="button-calculate-campaign-gas" onClick={() => void calculateCampaignGasEstimate()} disabled={isCalculatingCampaignGas} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-primary/30 px-3 text-xs font-semibold text-primary hover:bg-primary/5 disabled:opacity-50">{isCalculatingCampaignGas && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}{isCalculatingCampaignGas ? 'Calculating…' : 'Calculate gas fee'}</button>}
          {campaignReviewGas && <dl className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="campaign-gas-estimate">
            <div className="rounded-lg bg-card p-3"><dt className="text-[10px] text-muted-foreground">Average observed transaction fee</dt><dd className="mt-1 break-all font-mono text-sm font-semibold">{campaignReviewGas.averageFeePerTransaction} {campaignReviewGas.nativeCurrency}</dd></div>
            <div className="rounded-lg bg-card p-3"><dt className="text-[10px] text-muted-foreground">Maximum estimated claim transactions</dt><dd className="mt-1 font-mono text-sm font-semibold">{campaignReviewGas.estimatedTransactionCount.toLocaleString()}</dd></div>
            <div className="rounded-lg bg-primary/10 p-3 sm:col-span-2"><dt className="text-[10px] text-muted-foreground">Total native gas requirement</dt><dd className="mt-1 break-all font-mono text-sm font-bold text-primary">{campaignReviewGas.totalGasRequirement} {campaignReviewGas.nativeCurrency}</dd></div>
            <div className="text-[10px] leading-5 text-muted-foreground sm:col-span-2">Observed {campaignReviewGas.sampledTransactionCount.toLocaleString()} actual transactions across {campaignReviewGas.sampledBlockCount} hourly-spaced blocks from {dateText(campaignReviewGas.dataWindowStart)} to {dateText(campaignReviewGas.dataWindowEnd)} using {campaignReviewGas.dataSource}. This network-wide estimate is not a simulation of the campaign contract. Token requirements and native gas are separate currencies.</div>
          </dl>}
          {campaignReviewGasError && <div role="alert" data-testid="alert-campaign-gas-estimate" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs leading-5 text-destructive">{campaignReviewGasError}{campaignReviewToSubmit.promotionTarget !== null && <button type="button" onClick={retryCampaignGasEstimate} disabled={isCalculatingCampaignGas} className="ml-2 font-semibold underline disabled:opacity-50">Retry</button>}</div>}
        </div>
        {campaignReviewSubmitError && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">{campaignReviewSubmitError}</p>}
         <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" data-testid="button-cancel-campaign-review" onClick={() => { setCampaignReviewToSubmit(null); setCampaignReviewGas(null); }} className="min-h-10 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary">Cancel</button><button type="button" data-testid="button-confirm-campaign-review" onClick={() => void confirmCampaignReview()} disabled={!campaignReviewGas || isCalculatingCampaignGas || submitCampaignReview.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{submitCampaignReview.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}{submitCampaignReview.isPending ? 'Submitting…' : 'Submit for Admin review'}</button></div>
      </section>
    </div>}
    {feedback && <div role="status" className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm text-primary"><Check className="h-4 w-4 shrink-0" />{feedback}<button aria-label="Dismiss message" onClick={() => setFeedback('')} className="ml-auto text-xs underline">Dismiss</button></div>}
    {deskSection !== 'activity' && <SupportInbox projectContext={activeProject ? {
      projectId: activeProject.id,
      projectName: activeProject.name,
      campaigns: campaignItems.map(({ id, name }) => ({ id, name })),
    } : undefined} />}
    <p className="flex items-center gap-2 text-[11px] leading-5 text-muted-foreground"><UploadCloud className="h-4 w-4 shrink-0" />Project media uses private signed uploads. Admin approval controls when listing and campaign details become public.</p>
  </div>;
}
