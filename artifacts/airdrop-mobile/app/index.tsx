import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ComponentProps } from 'react';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useListCommunityActivities, type CommunityActivityItem } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CommunityActivityPopupController,
  getActivityErrorMessage,
  getActivityScreenState,
  getCountryFlagKind,
  POPUP_ENTER_ANIMATION_MS,
  POPUP_EXIT_ANIMATION_MS,
} from '@/lib/communityActivityPopupController';
import type { PopupPresentation } from '@/lib/communityActivityPopupController';

const eventLabels: Record<CommunityActivityItem['eventType'], string> = {
  user_joined: 'Community update',
  task_completed: 'Task completed',
  referral_reward_accrued: 'Referral reward',
  claim_verified: 'Verified claim',
  deposit_verified: 'Verified deposit',
  withdrawal_verified: 'Verified withdrawal',
};

const eventIcons: Record<CommunityActivityItem['eventType'], ComponentProps<typeof Ionicons>['name']> = {
  user_joined: 'people-outline',
  task_completed: 'checkmark-done-outline',
  referral_reward_accrued: 'gift-outline',
  claim_verified: 'shield-checkmark-outline',
  deposit_verified: 'arrow-down-circle-outline',
  withdrawal_verified: 'arrow-up-circle-outline',
};

function starPoints(cx: number, cy: number, outer: number, inner: number): string {
  return Array.from({ length: 10 }, (_, index) => {
    const angle = (Math.PI * index) / 5 - Math.PI / 2;
    const radius = index % 2 === 0 ? outer : inner;
    return `${cx + Math.cos(angle) * radius},${cy + Math.sin(angle) * radius}`;
  }).join(' ');
}

function CountryMarker({ event }: { event: CommunityActivityItem }) {
  const colors = useColors();
  const code = event.countryCode?.trim().toUpperCase();
  const kind = getCountryFlagKind(code);
  if (!code || !kind) return null;

  const label = event.countryName ? `Country flag: ${event.countryName}` : `Country code: ${code}`;
  const marker = (() => {
    switch (kind) {
      case 'india':
        return (
          <>
            <Rect width="32" height="6.67" fill="#FF9933" />
            <Rect y="6.67" width="32" height="6.66" fill="#FFFFFF" />
            <Rect y="13.33" width="32" height="6.67" fill="#138808" />
            <Circle cx="16" cy="10" r="2.7" fill="none" stroke="#000080" strokeWidth="0.7" />
            {Array.from({ length: 12 }, (_, index) => {
              const angle = (Math.PI * index) / 6;
              return (
                <Line
                  key={index}
                  x1="16"
                  y1="10"
                  x2={16 + Math.cos(angle) * 2.6}
                  y2={10 + Math.sin(angle) * 2.6}
                  stroke="#000080"
                  strokeWidth="0.35"
                />
              );
            })}
          </>
        );
      case 'south-korea':
        return (
          <>
            <Rect width="32" height="20" fill="#FFFFFF" />
            <Path d="M16 4a6 6 0 0 1 0 12 3 3 0 0 0 0-6 3 3 0 0 1 0-6Z" fill="#CD2E3A" />
            <Path d="M16 16a6 6 0 0 1 0-12 3 3 0 0 0 0 6 3 3 0 0 1 0 6Z" fill="#0047A0" />
            <G fill="#111111">
              <Rect x="4.6" y="4" width="5.3" height="0.8" transform="rotate(-35 4.6 4)" />
              <Rect x="4.9" y="5.8" width="5.3" height="0.8" transform="rotate(-35 4.9 5.8)" />
              <Rect x="5.2" y="7.6" width="5.3" height="0.8" transform="rotate(-35 5.2 7.6)" />
              <Rect x="22.2" y="12.8" width="5.3" height="0.8" transform="rotate(-35 22.2 12.8)" />
              <Rect x="22.5" y="14.6" width="5.3" height="0.8" transform="rotate(-35 22.5 14.6)" />
              <Rect x="22.8" y="16.4" width="5.3" height="0.8" transform="rotate(-35 22.8 16.4)" />
            </G>
          </>
        );
      case 'singapore':
        return (
          <>
            <Rect width="32" height="10" fill="#EF3340" />
            <Rect y="10" width="32" height="10" fill="#FFFFFF" />
            <Circle cx="9" cy="7" r="3.7" fill="#FFFFFF" />
            <Circle cx="10.6" cy="5.7" r="3.4" fill="#EF3340" />
            {[0, 1, 2, 3, 4].map((index) => {
              const angle = (Math.PI * 2 * index) / 5 - Math.PI / 2;
              return (
                <Polygon
                  key={index}
                  points={starPoints(15.5 + Math.cos(angle) * 1.6, 6.4 + Math.sin(angle) * 1.6, 1, 0.45)}
                  fill="#FFFFFF"
                />
              );
            })}
          </>
        );
      case 'algeria':
        return (
          <>
            <Rect width="16" height="20" fill="#006233" />
            <Rect x="16" width="16" height="20" fill="#FFFFFF" />
            <Circle cx="16" cy="10" r="4.5" fill="#D21034" />
            <Circle cx="18" cy="8.6" r="3.8" fill="#FFFFFF" />
            <Polygon points={starPoints(20, 10, 2.1, 0.9)} fill="#D21034" />
          </>
        );
      case 'code':
        return (
          <View style={[styles.countryCodeBadge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.countryCodeText, { color: colors.secondaryForeground }]}>{code}</Text>
          </View>
        );
    }
  })();

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.countryMarker, { borderColor: colors.cardBorder }]}
      testID={`activity-country-${code}`}
    >
      {kind === 'code' ? marker : (
        <Svg width={32} height={20} viewBox="0 0 32 20" accessibilityLabel={label}>
          {marker}
        </Svg>
      )}
    </View>
  );
}

function ActivityPopup({
  presentation,
  onDismiss,
}: {
  presentation: PopupPresentation;
  onDismiss: () => void;
}) {
  const colors = useColors();
  const progress = useRef(new Animated.Value(0)).current;
  const icon = eventIcons[presentation.event.eventType];

  useEffect(() => {
    const leaving = presentation.phase === 'leaving';
    const animation = Animated.timing(progress, {
      toValue: leaving ? 0 : 1,
      duration: leaving ? POPUP_EXIT_ANIMATION_MS : POPUP_ENTER_ANIMATION_MS,
      easing: leaving ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [presentation.event.id, presentation.phase, progress]);

  const animatedStyle = {
    opacity: progress,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
    ],
  };

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      accessibilityRole="summary"
      style={[
        styles.popup,
        {
          backgroundColor: colors.card,
          borderColor: colors.cardBorder,
          borderRadius: colors.radius + 4,
          shadowColor: colors.foreground,
        },
        animatedStyle,
      ]}
      testID={`community-activity-popup-${presentation.event.id}`}
    >
      <View style={[styles.popupIcon, { backgroundColor: colors.secondary }]}>
        <Ionicons name={icon} size={17} color={colors.secondaryForeground} />
      </View>
      <View style={styles.popupCopy}>
        <Text style={[styles.popupLabel, { color: colors.primary }]}>{eventLabels[presentation.event.eventType]}</Text>
        <Text style={[styles.popupMessage, { color: colors.cardForeground }]} numberOfLines={2}>
          {presentation.event.message}
        </Text>
      </View>
      <CountryMarker event={presentation.event} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss notification"
        accessibilityState={{ disabled: presentation.phase === 'leaving' }}
        disabled={presentation.phase === 'leaving'}
        testID={`button-dismiss-community-popup-${presentation.event.id}`}
        onPress={onDismiss}
        style={({ pressed }) => [styles.dismissButton, { opacity: pressed ? 0.55 : 1 }]}
      >
        <Ionicons name="close" size={18} color={colors.mutedForeground} />
      </Pressable>
    </Animated.View>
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
  const [presentation, setPresentation] = useState<PopupPresentation | null>(null);
  const controllerRef = useRef<CommunityActivityPopupController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new CommunityActivityPopupController(setPresentation);
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    const data = query.data;
    if (!data) return;
    controller.update({
      publicEnabled: data.publicEnabled,
      notificationsPerMinute: data.notificationsPerMinute,
      enabledEventTypes: data.enabledEventTypes,
      popupDurationSeconds: data.popupDurationSeconds,
    }, data.popupEvents);
  }, [controller, query.data]);

  const screenState = getActivityScreenState({
    isLoading: query.isLoading,
    isError: query.isError,
    publicEnabled: query.data?.publicEnabled,
  });
  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset = Platform.OS === 'web' ? 34 : insets.bottom;

  return (
    <View
      style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset, paddingBottom: bottomInset }]}
      testID="community-activity-screen"
    >
      <View style={styles.content}>
        <View style={styles.topBar}>
          <View style={[styles.brandMark, { backgroundColor: colors.primary, borderRadius: colors.radius + 1 }]}>
            <Ionicons name="pulse" size={19} color={colors.primaryForeground} />
          </View>
          <View style={styles.brandCopy}>
            <Text style={[styles.brandName, { color: colors.foreground }]}>AIRDROP LAUNCHPAD</Text>
            <Text style={[styles.brandCaption, { color: colors.mutedForeground }]}>Community updates</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh community updates"
            accessibilityState={{ disabled: query.isFetching }}
            disabled={query.isFetching}
            testID="button-refresh-community-activity"
            onPress={() => void query.refetch()}
            style={({ pressed }) => [
              styles.refreshButton,
              {
                borderColor: colors.border,
                borderRadius: colors.radius + 2,
                opacity: pressed || query.isFetching ? 0.55 : 1,
              },
            ]}
          >
            {query.isFetching
              ? <ActivityIndicator size="small" color={colors.foreground} />
              : <Ionicons name="refresh-outline" size={19} color={colors.foreground} />}
          </Pressable>
        </View>

        <View style={[styles.heroCard, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]}>
          <View style={styles.heroTopline}>
            <View style={styles.liveLabel}>
              <View style={[styles.liveDot, { backgroundColor: colors.primaryForeground }]} />
              <Text style={[styles.liveText, { color: colors.primaryForeground }]}>LIVE COMMUNITY</Text>
            </View>
            <View style={[styles.statusPill, { backgroundColor: colors.primaryForeground }]}>
              <Text style={[styles.statusPillText, { color: colors.primary }]}>
                {query.data?.publicEnabled ? 'ON' : query.data ? 'PAUSED' : 'LIVE'}
              </Text>
            </View>
          </View>
          <Text style={[styles.heroTitle, { color: colors.primaryForeground }]}>Real activity, briefly.</Text>
          <Text style={[styles.heroSubtitle, { color: colors.primaryForeground }]}>
            Verified platform events appear one at a time and disappear automatically.
          </Text>
        </View>

        <View
          style={[
            styles.statusCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.cardBorder,
              borderRadius: colors.radius + 6,
            },
          ]}
          testID={`activity-state-${screenState}`}
        >
          {screenState === 'loading' ? (
            <>
              <View style={[styles.stateIcon, { backgroundColor: colors.secondary }]}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Connecting to live activity</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                Checking for verified updates from the platform.
              </Text>
            </>
          ) : screenState === 'error' ? (
            <>
              <View style={[styles.stateIcon, { backgroundColor: colors.accent }]}>
                <Ionicons name="cloud-offline-outline" size={21} color={colors.accentForeground} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Updates could not load</Text>
              <Text selectable style={[styles.stateText, { color: colors.mutedForeground }]}>
                {getActivityErrorMessage(query.error)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={query.isFetching ? 'Retrying activity updates' : 'Retry activity updates'}
                accessibilityState={{ disabled: query.isFetching }}
                disabled={query.isFetching}
                testID="button-retry-community-activity"
                onPress={() => void query.refetch()}
                style={({ pressed }) => [
                  styles.retryButton,
                  { backgroundColor: colors.primary, borderRadius: colors.radius + 1, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                {query.isFetching
                  ? <ActivityIndicator size="small" color={colors.primaryForeground} />
                  : <Text style={[styles.retryText, { color: colors.primaryForeground }]}>Try again</Text>}
              </Pressable>
            </>
          ) : screenState === 'paused' ? (
            <>
              <View style={[styles.stateIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name="notifications-off-outline" size={21} color={colors.secondaryForeground} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Updates are paused</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                The Admin has temporarily turned off public activity notifications.
              </Text>
            </>
          ) : (
            <>
              <View style={[styles.stateIcon, { backgroundColor: colors.secondary }]}>
                <Ionicons name="pulse-outline" size={21} color={colors.secondaryForeground} />
              </View>
              <Text style={[styles.stateTitle, { color: colors.foreground }]}>Nothing new right now</Text>
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                When a new verified activity is recorded, one brief notification will appear here. This screen does not keep an activity history.
              </Text>
            </>
          )}
        </View>

        <View style={styles.privacyNote}>
          <Ionicons name="shield-checkmark-outline" size={15} color={colors.mutedForeground} />
          <Text style={[styles.privacyText, { color: colors.mutedForeground }]}>
            Only recorded platform activity is shown.
          </Text>
        </View>
      </View>

      {presentation && query.data?.publicEnabled ? (
        <View
          pointerEvents="box-none"
          accessibilityLiveRegion="polite"
          style={[styles.popupLayer, { bottom: Math.max(bottomInset, 16) + 14 }]}
          testID="community-activity-popups"
        >
          <ActivityPopup presentation={presentation} onDismiss={() => controller.dismiss()} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
  },
  content: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 18,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 22,
  },
  brandMark: {
    width: 40,
    height: 40,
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
    letterSpacing: 1.05,
  },
  brandCaption: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 12,
  },
  refreshButton: {
    width: 42,
    height: 42,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    padding: 20,
    marginBottom: 15,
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
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  statusPillText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 9,
    letterSpacing: 0.5,
  },
  heroTitle: {
    marginTop: 19,
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 25,
    lineHeight: 32,
    letterSpacing: -0.7,
  },
  heroSubtitle: {
    marginTop: 7,
    maxWidth: 330,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 13,
    lineHeight: 20,
    opacity: 0.86,
  },
  statusCard: {
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingVertical: 24,
  },
  stateIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  stateTitle: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 15,
    textAlign: 'center',
  },
  stateText: {
    maxWidth: 310,
    marginTop: 7,
    fontFamily: 'PlusJakartaSans_400Regular',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 40,
    minWidth: 112,
    paddingHorizontal: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 17,
  },
  retryText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 12,
  },
  privacyNote: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 17,
  },
  privacyText: {
    fontFamily: 'PlusJakartaSans_500Medium',
    fontSize: 10,
  },
  popupLayer: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
  },
  popup: {
    width: '100%',
    maxWidth: 500,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    padding: 12,
    shadowOpacity: 0.13,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  popupIcon: {
    width: 35,
    height: 35,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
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
  countryMarker: {
    width: 36,
    height: 25,
    borderWidth: 1,
    borderRadius: 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countryCodeBadge: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countryCodeText: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 10,
    letterSpacing: 0.6,
  },
  dismissButton: {
    width: 30,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
