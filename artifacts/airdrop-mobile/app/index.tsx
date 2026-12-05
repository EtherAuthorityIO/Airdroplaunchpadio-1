import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ComponentProps } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useListCommunityActivities, type CommunityActivityItem } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type PopupTimer = ReturnType<typeof setTimeout>;

const eventLabels: Record<CommunityActivityItem['eventType'], string> = {
  user_joined: 'New community member',
  task_completed: 'Campaign task',
  referral_reward_accrued: 'Referral reward',
  claim_verified: 'Verified claim',
  deposit_verified: 'Verified deposit',
  withdrawal_verified: 'Verified withdrawal',
};

const eventIcons: Record<CommunityActivityItem['eventType'], ComponentProps<typeof Ionicons>['name']> = {
  user_joined: 'person-add-outline',
  task_completed: 'checkmark-done-outline',
  referral_reward_accrued: 'gift-outline',
  claim_verified: 'shield-checkmark-outline',
  deposit_verified: 'arrow-down-circle-outline',
  withdrawal_verified: 'arrow-up-circle-outline',
};

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function ActivityRow({ item }: { item: CommunityActivityItem }) {
  const colors = useColors();
  const icon = eventIcons[item.eventType];

  return (
    <View
      style={[styles.activityCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 5 }]}
      testID={`community-activity-${item.id}`}
    >
      <View style={[styles.eventIcon, { backgroundColor: colors.secondary }]}>
        <Ionicons name={icon} size={19} color={colors.secondaryForeground} />
      </View>
      <View style={styles.activityCopy}>
        <View style={styles.activityMeta}>
          <Text style={[styles.eventLabel, { color: colors.primary }]}>{eventLabels[item.eventType]}</Text>
          <Text style={[styles.activityTime, { color: colors.mutedForeground }]}>{formatTime(item.createdAt)}</Text>
        </View>
        <Text style={[styles.activityMessage, { color: colors.cardForeground }]}>{item.message}</Text>
        {item.countryName ? (
          <View style={styles.countryLine}>
            <Ionicons name="location-outline" size={13} color={colors.mutedForeground} />
            <Text style={[styles.countryName, { color: colors.mutedForeground }]}>{item.countryName}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

export default function CommunityActivityScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const query = useListCommunityActivities({
    query: {
      refetchInterval: 3_000,
      refetchOnReconnect: true,
    },
  });
  const [popups, setPopups] = useState<CommunityActivityItem[]>([]);
  const [pumpTick, setPumpTick] = useState(0);
  const seenIds = useRef(new Set<string>());
  const queue = useRef<CommunityActivityItem[]>([]);
  const popupTimers = useRef(new Map<string, PopupTimer>());
  const pumpTimer = useRef<PopupTimer | null>(null);
  const popupTimes = useRef<number[]>([]);
  const lastPopupAt = useRef(0);

  useEffect(() => {
    const data = query.data;
    if (!data) return;

    if (!data.publicEnabled) {
      data.popupEvents.forEach((event) => seenIds.current.add(event.id));
      queue.current = [];
      popupTimers.current.forEach((timer) => clearTimeout(timer));
      popupTimers.current.clear();
      if (pumpTimer.current) clearTimeout(pumpTimer.current);
      pumpTimer.current = null;
      setPopups([]);
      return;
    }

    const newEvents = data.popupEvents.filter((event) => !seenIds.current.has(event.id));
    newEvents
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .forEach((event) => {
        seenIds.current.add(event.id);
        queue.current.push(event);
      });

    while (seenIds.current.size > 200) {
      const oldest = seenIds.current.values().next().value;
      if (!oldest) break;
      seenIds.current.delete(oldest);
    }
  }, [query.data]);

  useEffect(() => {
    const data = query.data;
    if (!data?.publicEnabled) return;

    if (popups.length > data.maxSimultaneousPopups) {
      const removed = popups.slice(data.maxSimultaneousPopups);
      removed.forEach((popup) => {
        const timer = popupTimers.current.get(popup.id);
        if (timer) clearTimeout(timer);
        popupTimers.current.delete(popup.id);
      });
      setPopups(popups.slice(0, data.maxSimultaneousPopups));
      return;
    }

    if (!queue.current.length || pumpTimer.current) return;

    const now = Date.now();
    popupTimes.current = popupTimes.current.filter((timestamp) => now - timestamp < 60_000);
    const rateWait = popupTimes.current.length >= data.notificationsPerMinute
      ? Math.max(1, popupTimes.current[0] + 60_000 - now)
      : 0;
    const intervalWait = lastPopupAt.current
      ? Math.max(0, lastPopupAt.current + data.minimumIntervalSeconds * 1_000 - now)
      : 0;
    const capacity = Math.max(0, data.maxSimultaneousPopups - popups.length);
    const wait = Math.max(rateWait, intervalWait);

    if (capacity > 0 && wait === 0) {
      const batch = queue.current.splice(0, Math.min(capacity, queue.current.length, 1));
      const shownAt = Date.now();

      batch.forEach((event) => {
        popupTimers.current.set(event.id, setTimeout(() => {
          setPopups((current) => current.filter((item) => item.id !== event.id));
          popupTimers.current.delete(event.id);
          if (pumpTimer.current) clearTimeout(pumpTimer.current);
          pumpTimer.current = null;
          setPumpTick((tick) => tick + 1);
        }, data.popupDurationSeconds * 1_000));
        popupTimes.current.push(shownAt);
      });

      if (batch.length) {
        lastPopupAt.current = shownAt;
        setPopups((current) => [...current, ...batch].slice(-data.maxSimultaneousPopups));
        if (queue.current.length) {
          pumpTimer.current = setTimeout(() => {
            pumpTimer.current = null;
            setPumpTick((tick) => tick + 1);
          }, Math.max(1, data.minimumIntervalSeconds * 1_000));
        }
        return;
      }
    }

    if (queue.current.length && (wait > 0 || capacity === 0)) {
      const slotWait = capacity === 0 ? Math.max(1, data.popupDurationSeconds * 1_000) : wait;
      pumpTimer.current = setTimeout(() => {
        pumpTimer.current = null;
        setPumpTick((tick) => tick + 1);
      }, Math.max(1, slotWait));
    }
  }, [query.data, popups, pumpTick]);

  useEffect(() => () => {
    popupTimers.current.forEach((timer) => clearTimeout(timer));
    popupTimers.current.clear();
    if (pumpTimer.current) clearTimeout(pumpTimer.current);
  }, []);

  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset = Platform.OS === 'web' ? 34 : insets.bottom;
  const items = query.data?.items.slice(0, 20) ?? [];

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ActivityRow item={item} />}
        contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(bottomInset, 28) }]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={items.length > 0 || query.isLoading}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => void query.refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.topBar}>
              <View style={[styles.brandMark, { backgroundColor: colors.primary, borderRadius: colors.radius + 1 }]}>
                <Ionicons name="pulse" size={18} color={colors.primaryForeground} />
              </View>
              <View style={styles.brandCopy}>
                <Text style={[styles.brandName, { color: colors.foreground }]}>AIRDROP LAUNCHPAD</Text>
                <Text style={[styles.brandCaption, { color: colors.mutedForeground }]}>Community activity</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh community activity"
                testID="button-refresh-community-activity"
                onPress={() => void query.refetch()}
                disabled={query.isFetching}
                style={({ pressed }) => [styles.refreshButton, { borderColor: colors.border, borderRadius: colors.radius + 2, opacity: pressed || query.isFetching ? 0.55 : 1 }]}
              >
                <Ionicons name="refresh-outline" size={19} color={colors.foreground} />
              </Pressable>
            </View>

            <View style={[styles.heroCard, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
              <View style={styles.heroTopline}>
                <View style={styles.liveLabel}>
                  <View style={[styles.liveDot, { backgroundColor: colors.primaryForeground }]} />
                  <Text style={[styles.liveText, { color: colors.primaryForeground }]}>LIVE COMMUNITY</Text>
                </View>
                {query.data ? (
                  <View style={[styles.countPill, { backgroundColor: colors.primaryForeground }]}>
                    <Text style={[styles.countText, { color: colors.primary }]}>{items.length} / 20</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.heroTitle, { color: colors.primaryForeground }]}>Real activity, as it happens.</Text>
              <Text style={[styles.heroSubtitle, { color: colors.primaryForeground }]}>
                Recent platform events, recorded and verified by Airdrop Launchpad.
              </Text>
              {query.data && !query.data.publicEnabled ? (
                <View style={[styles.pausedPill, { backgroundColor: colors.primaryForeground }]}>
                  <Ionicons name="notifications-off-outline" size={14} color={colors.primary} />
                  <Text style={[styles.pausedText, { color: colors.primary }]}>Pop-up notifications paused by Admin</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionEyebrow, { color: colors.primary }]}>RECENT RECORDS</Text>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Latest activity</Text>
              </View>
              <View style={[styles.refreshStatus, { backgroundColor: colors.secondary }]}>
                <Ionicons name="sync-outline" size={14} color={colors.secondaryForeground} />
                <Text style={[styles.refreshStatusText, { color: colors.secondaryForeground }]}>Updates every 3 sec</Text>
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={
          query.isLoading ? (
            <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 6 }]} testID="loading-community-activity">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Loading recorded activity</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Checking the latest updates from the platform.</Text>
            </View>
          ) : query.isError ? (
            <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 6 }]} testID="error-community-activity">
              <View style={[styles.stateIcon, { backgroundColor: colors.accent }]}>
                <Ionicons name="cloud-offline-outline" size={20} color={colors.accentForeground} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Activity could not load</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Check your connection and try again.</Text>
              <Pressable
                accessibilityRole="button"
                testID="button-retry-community-activity"
                onPress={() => void query.refetch()}
                style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.primary, borderRadius: colors.radius + 1, opacity: pressed ? 0.75 : 1 }]}
              >
                <Text style={[styles.retryText, { color: colors.primaryForeground }]}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 6 }]} testID="empty-community-activity">
              <View style={[styles.stateIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name="pulse-outline" size={20} color={colors.secondaryForeground} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>No recorded activity yet</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Verified community events will appear here when they are recorded.</Text>
            </View>
          )
        }
        ListFooterComponent={
          query.data ? (
            <View style={styles.footer}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.mutedForeground} />
              <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
                Showing {items.length} of the latest recorded events
              </Text>
            </View>
          ) : undefined
        }
      />

      {query.data?.publicEnabled && popups.length ? (
        <View
          pointerEvents="box-none"
          accessibilityLiveRegion="polite"
          style={[styles.popupStack, { bottom: Math.max(bottomInset, 16) + 12 }]}
          testID="community-activity-popups"
        >
          {popups.map((item) => (
            <View
              key={item.id}
              style={[styles.popup, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 4, shadowColor: colors.foreground }]}
              accessibilityLiveRegion="polite"
              testID={`community-activity-popup-${item.id}`}
            >
              <View style={[styles.popupIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name={eventIcons[item.eventType]} size={16} color={colors.secondaryForeground} />
              </View>
              <View style={styles.popupCopy}>
                <Text style={[styles.popupLabel, { color: colors.primary }]}>{eventLabels[item.eventType]}</Text>
                <Text style={[styles.popupMessage, { color: colors.cardForeground }]} numberOfLines={2}>{item.message}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification"
                testID={`button-dismiss-community-popup-${item.id}`}
                onPress={() => {
                  const timer = popupTimers.current.get(item.id);
                  if (timer) clearTimeout(timer);
                  popupTimers.current.delete(item.id);
                  setPopups((current) => current.filter((popup) => popup.id !== item.id));
                  if (pumpTimer.current) clearTimeout(pumpTimer.current);
                  pumpTimer.current = null;
                  setPumpTick((tick) => tick + 1);
                }}
                style={({ pressed }) => [styles.dismissButton, { opacity: pressed ? 0.55 : 1 }]}
              >
                <Ionicons name="close" size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingTop: 8,
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 22,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandCopy: {
    flex: 1,
    gap: 2,
  },
  brandName: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 1.1,
  },
  brandCaption: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    borderRadius: 22,
    padding: 20,
    marginBottom: 27,
  },
  heroTopline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liveLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 9,
    letterSpacing: 1.2,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  countText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
  },
  heroTitle: {
    marginTop: 20,
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 24,
    lineHeight: 31,
    letterSpacing: -0.7,
  },
  heroSubtitle: {
    marginTop: 7,
    maxWidth: 300,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    opacity: 0.85,
  },
  pausedPill: {
    alignSelf: 'flex-start',
    marginTop: 15,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pausedText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 5,
  },
  sectionEyebrow: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 9,
    letterSpacing: 1.15,
  },
  sectionTitle: {
    marginTop: 3,
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 20,
    letterSpacing: -0.5,
  },
  refreshStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 7,
    marginBottom: 2,
  },
  refreshStatusText: {
    fontFamily: 'PlusJakartaSans_600SemiBold',
    fontSize: 9,
  },
  activityCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: 1,
    borderRadius: 17,
    padding: 14,
  },
  eventIcon: {
    width: 37,
    height: 37,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityCopy: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  activityMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  eventLabel: {
    flex: 1,
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
  },
  activityTime: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
  },
  activityMessage: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 13,
    lineHeight: 19,
  },
  countryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  countryName: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
  },
  stateCard: {
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 22,
    paddingVertical: 28,
    marginTop: 7,
  },
  stateIcon: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  stateTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 14,
    textAlign: 'center',
  },
  stateText: {
    maxWidth: 270,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 6,
  },
  retryButton: {
    minHeight: 40,
    borderRadius: 13,
    paddingHorizontal: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 17,
  },
  retryText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingTop: 18,
    paddingBottom: 8,
  },
  footerText: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
  },
  popupStack: {
    position: 'absolute',
    left: 14,
    right: 14,
    gap: 8,
  },
  popup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  popupIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  popupLabel: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
  },
  popupMessage: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 11,
    lineHeight: 15,
  },
  dismissButton: {
    width: 30,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
