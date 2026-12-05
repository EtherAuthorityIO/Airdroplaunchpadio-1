import type { CommunityActivityItem, CommunityActivityList } from '@workspace/api-client-react';

type TimeoutHandle = ReturnType<typeof setTimeout>;

export type CommunityActivityPopupSettings = Pick<
  CommunityActivityList,
  'publicEnabled' | 'notificationsPerMinute' | 'enabledEventTypes' | 'popupDurationSeconds'
>;

export type PopupPresentation = {
  event: CommunityActivityItem;
  phase: 'entering' | 'leaving';
};

export interface PopupScheduler {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): TimeoutHandle;
  clearTimeout(handle: TimeoutHandle): void;
}

export const POPUP_EXIT_ANIMATION_MS = 180;
export const POPUP_ENTER_ANIMATION_MS = 240;

const minuteMs = 60_000;

const systemScheduler: PopupScheduler = {
  now: () => Date.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
};

export class CommunityActivityPopupController {
  private settings: CommunityActivityPopupSettings | null = null;
  private presentation: PopupPresentation | null = null;
  private pending: CommunityActivityItem[] = [];
  private seenIds = new Set<string>();
  private shownAt: number[] = [];
  private displayTimer: TimeoutHandle | null = null;
  private exitTimer: TimeoutHandle | null = null;
  private disposed = false;

  constructor(
    private readonly onChange: (presentation: PopupPresentation | null) => void,
    private readonly scheduler: PopupScheduler = systemScheduler,
  ) {}

  get currentPresentation(): PopupPresentation | null {
    return this.presentation;
  }

  activate(): void {
    if (this.disposed) {
      this.settings = null;
      this.presentation = null;
      this.pending = [];
      this.seenIds.clear();
      this.shownAt = [];
      this.onChange(null);
    }
    this.disposed = false;
  }

  update(settings: CommunityActivityPopupSettings, popupEvents: CommunityActivityItem[]): void {
    if (this.disposed) return;

    this.settings = settings;
    const enabledTypes = new Set(settings.enabledEventTypes);
    const unseenEvents = [...popupEvents]
      .filter((event) => !this.seenIds.has(event.id))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));

    if (!settings.publicEnabled) {
      unseenEvents.forEach((event) => this.remember(event.id));
      this.pending = [];
      this.clearPresentation();
      return;
    }

    this.pending = this.pending.filter((event) => enabledTypes.has(event.eventType));
    if (this.presentation && !enabledTypes.has(this.presentation.event.eventType)) {
      this.clearPresentation();
    }

    this.refreshRateWindow();
    this.trimPendingToRate();
    for (const event of unseenEvents) {
      this.remember(event.id);
      if (!enabledTypes.has(event.eventType)) continue;
      if (this.shownAt.length + this.pending.length >= settings.notificationsPerMinute) continue;
      this.pending.push(event);
    }

    this.pump();
  }

  dismiss(): void {
    if (this.disposed || !this.presentation || this.presentation.phase === 'leaving') return;
    this.beginExit(this.presentation.event.id);
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.pending = [];
    this.presentation = null;
  }

  private remember(id: string): void {
    this.seenIds.add(id);
    while (this.seenIds.size > 200) {
      const oldest = this.seenIds.values().next().value;
      if (!oldest) break;
      this.seenIds.delete(oldest);
    }
  }

  private refreshRateWindow(): void {
    const cutoff = this.scheduler.now() - minuteMs;
    this.shownAt = this.shownAt.filter((timestamp) => timestamp > cutoff);
  }

  private trimPendingToRate(): void {
    if (!this.settings) return;
    const room = Math.max(0, this.settings.notificationsPerMinute - this.shownAt.length);
    this.pending = this.pending.slice(0, room);
  }

  private pump(): void {
    const settings = this.settings;
    if (this.disposed || !settings?.publicEnabled || this.presentation || !this.pending.length) return;

    this.refreshRateWindow();
    this.trimPendingToRate();
    if (!this.pending.length) return;

    const event = this.pending.shift();
    if (!event) return;

    this.shownAt.push(this.scheduler.now());
    this.presentation = { event, phase: 'entering' };
    this.onChange(this.presentation);
    this.displayTimer = this.scheduler.setTimeout(
      () => this.beginExit(event.id),
      settings.popupDurationSeconds * 1_000,
    );
  }

  private beginExit(eventId: string): void {
    if (this.disposed || !this.presentation || this.presentation.event.id !== eventId) return;
    if (this.displayTimer) this.scheduler.clearTimeout(this.displayTimer);
    this.displayTimer = null;

    this.presentation = { ...this.presentation, phase: 'leaving' };
    this.onChange(this.presentation);
    this.exitTimer = this.scheduler.setTimeout(
      () => this.finishExit(eventId),
      POPUP_EXIT_ANIMATION_MS,
    );
  }

  private finishExit(eventId: string): void {
    if (this.disposed || this.presentation?.event.id !== eventId) return;
    this.exitTimer = null;
    this.presentation = null;
    this.onChange(null);
    this.pump();
  }

  private clearPresentation(): void {
    this.clearTimers();
    if (!this.presentation) return;
    this.presentation = null;
    this.onChange(null);
  }

  private clearTimers(): void {
    if (this.displayTimer) this.scheduler.clearTimeout(this.displayTimer);
    if (this.exitTimer) this.scheduler.clearTimeout(this.exitTimer);
    this.displayTimer = null;
    this.exitTimer = null;
  }
}

export type ActivityScreenState = 'loading' | 'error' | 'paused' | 'waiting';

export function getActivityScreenState(input: {
  isLoading: boolean;
  isError: boolean;
  publicEnabled?: boolean;
}): ActivityScreenState {
  if (input.isLoading) return 'loading';
  if (input.isError) return 'error';
  if (input.publicEnabled === false) return 'paused';
  return input.publicEnabled ? 'waiting' : 'loading';
}

export function getActivityErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return 'The activity service could not return current notifications.';
}

export type CountryFlagKind = 'india' | 'south-korea' | 'singapore' | 'algeria' | 'code';

export function getCountryFlagKind(countryCode: string | null | undefined): CountryFlagKind | null {
  const code = countryCode?.trim().toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;

  switch (code) {
    case 'IN': return 'india';
    case 'KR': return 'south-korea';
    case 'SG': return 'singapore';
    case 'DZ': return 'algeria';
    default: return 'code';
  }
}
