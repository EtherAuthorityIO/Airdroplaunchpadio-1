import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CommunityActivityPopupController,
  getActivityErrorMessage,
  getActivityScreenState,
  getCountryFlagKind,
  POPUP_EXIT_ANIMATION_MS,
} from '../lib/communityActivityPopupController.ts';

const enabledTypes = [
  'user_joined',
  'task_completed',
  'referral_reward_accrued',
  'claim_verified',
  'deposit_verified',
  'withdrawal_verified',
];

function settings(overrides = {}) {
  return {
    publicEnabled: true,
    notificationsPerMinute: 3,
    enabledEventTypes: enabledTypes,
    popupDurationSeconds: 5,
    ...overrides,
  };
}

function activity(id, eventType = 'user_joined', createdAt = '2026-12-05T00:00:00.000Z') {
  return {
    id,
    eventType,
    message: 'A participant joined the campaign.',
    countryName: 'India',
    countryCode: 'IN',
    createdAt,
  };
}

class FakeScheduler {
  time = 0;
  nextId = 0;
  jobs = new Map();

  now = () => this.time;

  setTimeout = (callback, delayMs) => {
    const id = ++this.nextId;
    this.jobs.set(id, { at: this.time + delayMs, callback });
    return id;
  };

  clearTimeout = (id) => {
    this.jobs.delete(id);
  };

  advance(ms) {
    const end = this.time + ms;
    while (true) {
      const next = [...this.jobs.entries()]
        .sort((left, right) => left[1].at - right[1].at)[0];
      if (!next || next[1].at > end) break;
      const [id, job] = next;
      this.jobs.delete(id);
      this.time = job.at;
      job.callback();
    }
    this.time = end;
  }
}

function createController() {
  const scheduler = new FakeScheduler();
  const history = [];
  const controller = new CommunityActivityPopupController(
    (presentation) => history.push(presentation),
    scheduler,
  );
  return { controller, scheduler, history };
}

test('shows one popup at a time and advances after the configured duration and exit', () => {
  const { controller, scheduler, history } = createController();
  controller.update(settings(), [activity('first'), activity('second', 'task_completed')]);

  assert.equal(controller.currentPresentation.event.id, 'first');
  scheduler.advance(4_999);
  assert.equal(controller.currentPresentation.event.id, 'first');

  scheduler.advance(1);
  assert.equal(controller.currentPresentation.phase, 'leaving');
  scheduler.advance(POPUP_EXIT_ANIMATION_MS);
  assert.equal(controller.currentPresentation.event.id, 'second');
  assert.equal(history.filter((item) => item?.phase === 'entering').length, 2);
});

test('supports Admin-selected five- and seven-second display durations', () => {
  for (const duration of [5, 7]) {
    const { controller, scheduler } = createController();
    controller.update(settings({ popupDurationSeconds: duration }), [activity(`duration-${duration}`)]);
    scheduler.advance(duration * 1_000 - 1);
    assert.equal(controller.currentPresentation.phase, 'entering');
    scheduler.advance(1);
    assert.equal(controller.currentPresentation.phase, 'leaving');
    controller.dispose();
  }
});

test('close action dismisses the current popup before the next one appears', () => {
  const { controller, scheduler } = createController();
  controller.update(settings(), [activity('first'), activity('second')]);
  controller.dismiss();

  assert.equal(controller.currentPresentation.phase, 'leaving');
  scheduler.advance(POPUP_EXIT_ANIMATION_MS - 1);
  assert.equal(controller.currentPresentation.event.id, 'first');
  scheduler.advance(1);
  assert.equal(controller.currentPresentation.event.id, 'second');
});

test('skips excess notifications beyond the Admin per-minute rate instead of delaying them', () => {
  const { controller, scheduler } = createController();
  controller.update(settings({ notificationsPerMinute: 1 }), [activity('first')]);
  controller.update(settings({ notificationsPerMinute: 1 }), [activity('first'), activity('excess')]);

  scheduler.advance(5_000 + POPUP_EXIT_ANIMATION_MS);
  assert.equal(controller.currentPresentation, null);
  scheduler.advance(60_000);
  controller.update(settings({ notificationsPerMinute: 1 }), [activity('excess')]);
  assert.equal(controller.currentPresentation, null, 'the skipped event is not replayed later');
});

test('filters disabled event types and immediately clears an event when Admin disables it', () => {
  const { controller } = createController();
  const onlyUsers = settings({ enabledEventTypes: ['user_joined'] });
  controller.update(onlyUsers, [activity('allowed'), activity('blocked', 'task_completed')]);
  assert.equal(controller.currentPresentation.event.id, 'allowed');

  controller.update(settings({ enabledEventTypes: ['task_completed'] }), [
    activity('allowed'),
    activity('blocked', 'task_completed'),
  ]);
  assert.equal(controller.currentPresentation, null);
});

test('global disable clears active and queued popups and does not replay them', () => {
  const { controller, scheduler } = createController();
  controller.update(settings(), [activity('first'), activity('second')]);
  controller.update(settings({ publicEnabled: false }), [activity('first'), activity('second')]);
  assert.equal(controller.currentPresentation, null);

  scheduler.advance(10_000);
  controller.update(settings(), [activity('first'), activity('second')]);
  assert.equal(controller.currentPresentation, null);
});

test('controller can resume after a development remount cleanup', () => {
  const { controller, scheduler } = createController();
  const event = activity('remount');
  controller.update(settings(), [event]);
  controller.dispose();
  controller.activate();
  controller.update(settings(), [event]);

  assert.equal(controller.currentPresentation.event.id, 'remount');
  scheduler.advance(5_000);
  assert.equal(controller.currentPresentation.phase, 'leaving');
});

test('waiting screen, loading, error, and paused states are distinct', () => {
  assert.equal(getActivityScreenState({ isLoading: true, isError: false }), 'loading');
  assert.equal(getActivityScreenState({ isLoading: false, isError: true }), 'error');
  assert.equal(getActivityScreenState({ isLoading: false, isError: false, publicEnabled: false }), 'paused');
  assert.equal(getActivityScreenState({ isLoading: false, isError: false, publicEnabled: true }), 'waiting');
  assert.equal(getActivityErrorMessage(new Error('Request timed out')), 'Request timed out');
  assert.match(getActivityErrorMessage({}), /could not return current notifications/i);
});

test('country markers use real stored country codes and avoid fabricated flags', () => {
  assert.equal(getCountryFlagKind('IN'), 'india');
  assert.equal(getCountryFlagKind('kr'), 'south-korea');
  assert.equal(getCountryFlagKind('SG'), 'singapore');
  assert.equal(getCountryFlagKind('DZ'), 'algeria');
  assert.equal(getCountryFlagKind('US'), 'code');
  assert.equal(getCountryFlagKind(''), null);
  assert.equal(getCountryFlagKind('IND'), null);
});

test('mobile screen has no permanent activity feed and consumes only published popup events', () => {
  const source = readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /FlatList|ActivityRow|Latest activity|query\.data\.items/);
  assert.match(source, /data\.popupEvents/);
  assert.doesNotMatch(source, /walletAddress|userEmail|username/);
});
