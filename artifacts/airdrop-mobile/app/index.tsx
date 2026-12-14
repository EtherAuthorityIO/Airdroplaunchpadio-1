import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Easing,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ComponentProps } from 'react';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useListCommunityActivities, type CommunityActivityItem } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  getGetBlockchainNetworksQueryKey,
  getGetDiscoveryConfigQueryKey,
  getGetOfficialCampaignQueryKey,
  getListDiscoveryCampaignsQueryKey,
  getListPublicProjectsQueryKey,
  useGetBlockchainNetworks,
  useGetDiscoveryConfig,
  useGetOfficialCampaign,
  useListDiscoveryCampaigns,
  useListPublicCommunityVotingCampaigns,
  useListPublicProjects,
} from '@workspace/api-client-react';
import type { ListDiscoveryCampaignsParams } from '@workspace/api-client-react';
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
  project_viewed: 'Project page visit',
  blog_viewed: 'Blog page visit',
};

const eventIcons: Record<CommunityActivityItem['eventType'], ComponentProps<typeof Ionicons>['name']> = {
  user_joined: 'people-outline',
  task_completed: 'checkmark-done-outline',
  referral_reward_accrued: 'gift-outline',
  claim_verified: 'shield-checkmark-outline',
  deposit_verified: 'arrow-down-circle-outline',
  withdrawal_verified: 'arrow-up-circle-outline',
  project_viewed: 'eye-outline',
  blog_viewed: 'reader-outline',
};

function formatCampaignDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function campaignCountdown(value: string, now: number): string {
  const milliseconds = new Date(value).getTime() - now;
  if (!Number.isFinite(milliseconds)) return 'Date unavailable';
  if (milliseconds <= 0) return 'Time reached';
  const minutes = Math.floor(milliseconds / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${remainder}m` : `${Math.max(1, remainder)}m`;
}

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

export function CommunityActivityScreen() {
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

const fallbackProjectSections = [
  { key: 'e_voting', title: 'E-Voting Airdrops', displayOrder: 0 },
  { key: 'upcoming', title: 'Upcoming Airdrops', displayOrder: 1 },
  { key: 'running', title: 'Running Airdrops', displayOrder: 2 },
  { key: 'inactive', title: 'Inactive Airdrops', displayOrder: 3 },
  { key: 'completed', title: 'Completed Airdrops', displayOrder: 4 },
] as const;

function MobileHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [company, setCompany] = useState('');
  const [network, setNetwork] = useState('');
  const [networkType, setNetworkType] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<ListDiscoveryCampaignsParams['sort']>('automatic');
  const [verified, setVerified] = useState(false);
  const [featured, setFeatured] = useState(false);
  const [claimLive, setClaimLive] = useState(false);
  const [activeTasks, setActiveTasks] = useState(false);
  const [tokenRewards, setTokenRewards] = useState(false);
  const [availableRewards, setAvailableRewards] = useState(false);
  const [minimumReward, setMinimumReward] = useState('');
  const [maximumReward, setMaximumReward] = useState('');
  const [startPreset, setStartPreset] = useState('');
  const [endPreset, setEndPreset] = useState('');
  const [startFrom, setStartFrom] = useState('');
  const [startTo, setStartTo] = useState('');
  const [endFrom, setEndFrom] = useState('');
  const [endTo, setEndTo] = useState('');
  const [campaignPage, setCampaignPage] = useState(1);
  const config = useGetDiscoveryConfig({ query: { queryKey: getGetDiscoveryConfigQueryKey() } });
  const networkList = useGetBlockchainNetworks({ query: { queryKey: getGetBlockchainNetworksQueryKey() } });
  const projectsQuery = useListPublicProjects({ query: { queryKey: getListPublicProjectsQueryKey(), staleTime: 60_000, refetchInterval: 60_000 } });
  const votingQuery = useListPublicCommunityVotingCampaigns({ query: { staleTime: 30_000, refetchInterval: 30_000 } });
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setCampaignPage(1);
  }, [debouncedSearch, company, network, networkType, category, sort, verified, featured, claimLive, activeTasks, tokenRewards, availableRewards, minimumReward, maximumReward, startPreset, endPreset, startFrom, startTo, endFrom, endTo]);
  const amountPattern = /^[0-9]+(?:\.[0-9]{1,18})?$/;
  const minValid = !minimumReward || amountPattern.test(minimumReward);
  const maxValid = !maximumReward || amountPattern.test(maximumReward);
  const rangeValid = minValid && maxValid && (!minimumReward || !maximumReward || Number(minimumReward) <= Number(maximumReward));
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const dateValid = [startFrom, startTo, endFrom, endTo].every((value) => !value || (datePattern.test(value) && Number.isFinite(new Date(`${value}T00:00:00.000Z`).getTime())))
    && (!startFrom || !startTo || startFrom <= startTo)
    && (!endFrom || !endTo || endFrom <= endTo);
  const dateTime = (value: string, endOfDay = false) => value ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : undefined;
  const baseParams: Omit<ListDiscoveryCampaignsParams, 'page' | 'status'> = {
    q: debouncedSearch || undefined,
    company: company.trim() || undefined,
    networks: network ? [network] : undefined,
    airdropTypes: networkType ? [networkType as 'testnet' | 'mainnet'] : undefined,
    categories: category ? [category] : undefined,
    verified: verified || undefined,
    featured: featured || undefined,
    claimLive: claimLive || undefined,
    activeTasks: activeTasks || undefined,
    tokenRewards: tokenRewards || undefined,
    availableRewards: availableRewards || undefined,
    minimumReward: rangeValid ? minimumReward || undefined : undefined,
    maximumReward: rangeValid ? maximumReward || undefined : undefined,
    startPreset: startFrom || startTo ? undefined : startPreset ? startPreset as ListDiscoveryCampaignsParams['startPreset'] : undefined,
    endPreset: endFrom || endTo ? undefined : endPreset ? endPreset as ListDiscoveryCampaignsParams['endPreset'] : undefined,
    startFrom: dateValid ? dateTime(startFrom) : undefined,
    startTo: dateValid ? dateTime(startTo, true) : undefined,
    endFrom: dateValid ? dateTime(endFrom) : undefined,
    endTo: dateValid ? dateTime(endTo, true) : undefined,
    pageSize: 6,
    sort,
  };
  const campaignParams: ListDiscoveryCampaignsParams = { ...baseParams, page: campaignPage };
  const campaignResults = useListDiscoveryCampaigns(campaignParams, {
    query: { queryKey: getListDiscoveryCampaignsQueryKey(campaignParams), refetchInterval: 30_000 },
  });
  const official = useGetOfficialCampaign({ query: { queryKey: getGetOfficialCampaignQueryKey() } });
  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset = Platform.OS === 'web' ? 34 : insets.bottom;
  const networks = networkList.data?.items ?? [];
  const categories = config.data?.categories ?? [];
  const projectSections = [...(config.data?.projectSections ?? fallbackProjectSections)].sort((a, b) => a.displayOrder - b.displayOrder);
  const activeVotingCampaigns = (votingQuery.data?.items ?? []).filter((campaign) =>
    campaign.isVotingOpen && !campaign.finalizedAt && !campaign.finalResult,
  );
  const activeVotingByProject = new Map(activeVotingCampaigns.map((campaign) => [campaign.projectId, campaign]));
  const activeVotingProjectIds = new Set(activeVotingByProject.keys());
  const publicProjects = projectsQuery.data?.items ?? [];
  const projectDirectoryLoading = projectsQuery.isLoading || votingQuery.isLoading;
  const projectDirectoryError = projectsQuery.isError || votingQuery.isError;
  const retryProjectDirectory = () => {
    void projectsQuery.refetch();
    void votingQuery.refetch();
  };
  const domain = process.env.EXPO_PUBLIC_DOMAIN ? `https://${process.env.EXPO_PUBLIC_DOMAIN}` : '';
  const networkChip = (value: string, title: string) => (
    <Pressable key={value || 'all'} onPress={() => setNetwork(value)} style={[mobileStyles.filterChip, { backgroundColor: network === value ? colors.primary : colors.card, borderColor: network === value ? colors.primary : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: network === value }} testID={`button-mobile-network-${value || 'all'}`}>
      <Text style={[mobileStyles.filterText, { color: network === value ? colors.primaryForeground : colors.foreground }]}>{title}</Text>
    </Pressable>
  );
  const categoryChip = (value: string, title: string) => (
    <Pressable key={value || 'all'} onPress={() => setCategory(value)} style={[mobileStyles.filterChip, { backgroundColor: category === value ? colors.primary : colors.card, borderColor: category === value ? colors.primary : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: category === value }} testID={`button-mobile-category-${value || 'all'}`}>
      <Text style={[mobileStyles.filterText, { color: category === value ? colors.primaryForeground : colors.foreground }]}>{title}</Text>
    </Pressable>
  );
  const toggleChip = (value: boolean, setter: (value: boolean) => void, label: string, id: string) => (
    <Pressable key={id} onPress={() => setter(!value)} style={[mobileStyles.filterChip, { backgroundColor: value ? colors.primary : colors.card, borderColor: value ? colors.primary : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: value }} testID={`button-mobile-filter-${id}`}>
      <Text style={[mobileStyles.filterText, { color: value ? colors.primaryForeground : colors.foreground }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[mobileStyles.screen, { backgroundColor: colors.background, paddingTop: topInset, paddingBottom: bottomInset }]} testID="mobile-discovery-home">
      <ScrollView contentContainerStyle={mobileStyles.homeContent} keyboardShouldPersistTaps="handled">
        <View style={mobileStyles.homeHeader}>
          <View style={mobileStyles.brandCopy}><Text style={[mobileStyles.brandName, { color: colors.foreground }]}>AIRDROP LAUNCHPAD</Text><Text style={[mobileStyles.brandCaption, { color: colors.mutedForeground }]}>Approved campaign discovery</Text></View>
          <Pressable accessibilityRole="button" onPress={() => router.push('/community')} style={[mobileStyles.activityNav, { borderColor: colors.border, backgroundColor: colors.card }]} testID="link-mobile-community"><Ionicons name="pulse-outline" size={17} color={colors.primary} /><Text style={[mobileStyles.activityNavText, { color: colors.foreground }]}>Activity</Text></Pressable>
        </View>
        <View style={[mobileStyles.homeHero, { backgroundColor: colors.primary, borderRadius: colors.radius + 10 }]} testID="mobile-discovery-hero">
          <Text style={[mobileStyles.eyebrow, { color: colors.primaryForeground }]}>By the Crypto Community, For the Crypto Community.</Text>
          <Text style={[mobileStyles.homeTitle, { color: colors.primaryForeground }]}>Know what’s real.</Text>
          <Text style={[mobileStyles.homeSubtitle, { color: colors.primaryForeground }]}>Published campaigns, clear terms and network details as supplied by project owners and reviewed by Admin.</Text>
          <View style={[mobileStyles.officialBadge, { backgroundColor: colors.primaryForeground }]}><Ionicons name="shield-checkmark-outline" size={15} color={colors.primary} /><Text style={[mobileStyles.officialText, { color: colors.primary }]}>Official campaign stays before owner listings</Text></View>
        </View>
        <View style={[mobileStyles.officialCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID="mobile-official-campaign">
          <View style={mobileStyles.officialCardHeading}><View style={[mobileStyles.officialMark, { backgroundColor: colors.primary }]}><Ionicons name="ribbon-outline" size={16} color={colors.primaryForeground} /></View><View style={{ flex: 1 }}><Text style={[mobileStyles.officialLabel, { color: colors.primary }]}>OFFICIAL · AIRDROP LAUNCHPAD</Text><Text style={[mobileStyles.officialName, { color: colors.foreground }]}>{official.data?.name ?? 'Official campaign'}</Text></View><Text style={[mobileStyles.officialStatus, { color: colors.mutedForeground }]}>{official.data?.status ?? (official.isLoading ? 'Loading' : 'Unavailable')}</Text></View>
          {official.isLoading ? <View style={[mobileStyles.officialSkeleton, { backgroundColor: colors.muted }]} /> : official.isError ? <View><Text style={[mobileStyles.officialDescription, { color: colors.mutedForeground }]}>Official campaign status could not load.</Text><Pressable onPress={() => void official.refetch()} style={[mobileStyles.retryButton, { backgroundColor: colors.primary }]} testID="button-retry-mobile-official"><Text style={[mobileStyles.retryText, { color: colors.primaryForeground }]}>Try again</Text></Pressable></View> : official.data?.campaign ? <><Text style={[mobileStyles.officialDescription, { color: colors.mutedForeground }]}>{official.data.campaign.description}</Text><Text style={[mobileStyles.officialMeta, { color: colors.foreground }]}>{official.data.campaign.network} · {official.data.campaign.tokenSymbol}</Text><Text style={[mobileStyles.officialMeta, { color: colors.mutedForeground }]}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(official.data.campaign.startsAt))} – {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(official.data.campaign.endsAt))}</Text></> : <Text style={[mobileStyles.officialDescription, { color: colors.mutedForeground }]}>Official campaign configuration has not been provided.</Text>}
        </View>
        <View style={{ gap: 4 }}>
          <Text style={[mobileStyles.sectionTitle, { color: colors.foreground }]}>Explore More Airdrop Projects</Text>
          <Text style={[mobileStyles.officialDescription, { color: colors.mutedForeground }]}>Active E-Voting first, followed by the four project lifecycle categories.</Text>
        </View>
        <View style={mobileStyles.sectionStack} testID="mobile-project-categories">
          {projectSections.map((section) => {
            const isVoting = section.key === 'e_voting';
            const ballots = isVoting ? [...activeVotingByProject.values()] : [];
            const group = isVoting ? [] : publicProjects.filter((project) =>
              !activeVotingProjectIds.has(project.id) && project.projectStatus === section.key,
            );
            const count = isVoting ? ballots.length : group.length;
            return <View key={section.key} testID={`mobile-project-category-${section.key}`}>
              <View style={[mobileStyles.sectionHeading, { borderBottomColor: colors.border }]}>
                <Text style={[mobileStyles.sectionTitle, { color: colors.foreground }]}>{section.title}</Text>
                <Text style={[mobileStyles.sectionCount, { color: colors.mutedForeground }]}>{projectDirectoryLoading ? '—' : count}</Text>
              </View>
              {projectDirectoryLoading ? <View style={[mobileStyles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}><ActivityIndicator color={colors.primary} /><Text style={[mobileStyles.stateText, { color: colors.mutedForeground }]}>Loading project categories…</Text></View>
                : projectDirectoryError ? <View style={[mobileStyles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={[mobileStyles.stateText, { color: colors.mutedForeground }]}>Categories could not load safely.</Text><Pressable onPress={retryProjectDirectory} testID="button-retry-mobile-project-categories"><Text style={[mobileStyles.retryText, { color: colors.primary }]}>Try again</Text></Pressable></View>
                  : isVoting ? ballots.length ? <View style={mobileStyles.cardStack}>{ballots.map((campaign) => <View key={campaign.id} style={[mobileStyles.campaignCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 4 }]} testID={`card-mobile-e-voting-${campaign.projectId}`}>
                    <View style={mobileStyles.campaignTop}>
                      <View style={[mobileStyles.projectInitial, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}><Ionicons name="checkbox-outline" size={20} color={colors.primary} /></View>
                      <View style={mobileStyles.campaignNameBlock}><Text numberOfLines={1} style={[mobileStyles.companyName, { color: colors.mutedForeground }]}>E-Voting · accepting votes</Text><Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.foreground }]}>{campaign.projectName}</Text><Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.mutedForeground }]}>{campaign.projectTokenSymbol}</Text></View>
                    </View>
                    <Text numberOfLines={3} style={[mobileStyles.campaignDescription, { color: colors.mutedForeground }]}>{campaign.projectDescription}</Text>
                    <View style={mobileStyles.cardMetrics}>{[['Yes', campaign.yesVotes], ['No', campaign.noVotes]].map(([label, value]) => <View key={String(label)} style={[mobileStyles.metricCell, { backgroundColor: colors.background }]}><Text style={[mobileStyles.metricLabel, { color: colors.mutedForeground }]}>{label}</Text><Text style={[mobileStyles.metricValue, { color: colors.foreground }]}>{value}</Text></View>)}</View>
                    <Text style={[mobileStyles.availableRewards, { color: colors.primary, backgroundColor: colors.secondary }]}>Reward per valid vote: {campaign.rewardPerVote} {campaign.projectTokenSymbol}</Text>
                    <Pressable accessibilityRole="button" onPress={() => {
                      if (!domain) {
                        Alert.alert('Ballot unavailable', 'The website address is not configured in this mobile build.');
                        return;
                      }
                      void Linking.openURL(`${domain}/community-voting/${campaign.id}`).catch(() => {
                        Alert.alert('Could not open ballot', 'Try opening this project from the website.');
                      });
                    }} style={[mobileStyles.pageButton, { borderColor: colors.primary, marginTop: 10 }]} testID={`button-mobile-open-ballot-${campaign.id}`}>
                      <Text style={[mobileStyles.filterText, { color: colors.primary }]}>Open ballot</Text>
                    </Pressable>
                  </View>)}</View>
                    : <View style={[mobileStyles.emptyCard, { borderColor: colors.border, backgroundColor: colors.card }]}><Text style={[mobileStyles.emptyText, { color: colors.mutedForeground }]}>No approved projects are currently accepting votes.</Text></View>
                  : group.length ? <View style={mobileStyles.cardStack}>{group.map((project) => <Pressable key={project.id} onPress={() => router.push(`/project/${project.id}`)} style={({ pressed }) => [mobileStyles.campaignCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 4, opacity: pressed ? 0.82 : 1 }]} testID={`card-mobile-project-${project.id}`}>
                    <View style={mobileStyles.campaignTop}>
                      <View style={[mobileStyles.projectInitial, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>{project.logoPath ? <Image source={{ uri: `${domain}/api/projects/${project.id}/assets/logo` }} style={mobileStyles.projectLogo} resizeMode="cover" /> : <Text style={[mobileStyles.projectInitialText, { color: colors.secondaryForeground }]}>{project.name.slice(0, 1).toUpperCase()}</Text>}</View>
                      <View style={mobileStyles.campaignNameBlock}><Text numberOfLines={1} style={[mobileStyles.companyName, { color: colors.mutedForeground }]}>{project.companyName || project.name}</Text><Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.foreground }]}>{project.name}</Text><Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.mutedForeground }]}>{project.tokenName} · {project.tokenSymbol} · {project.network}</Text></View>
                    </View>
                    <Text numberOfLines={3} style={[mobileStyles.campaignDescription, { color: colors.mutedForeground }]}>{project.description}</Text>
                    <View style={mobileStyles.cardFooter}><Text style={[mobileStyles.statusTag, { color: colors.secondaryForeground, backgroundColor: colors.secondary }]}>{section.title}</Text><Text style={[mobileStyles.detailsText, { color: colors.primary }]}>Project details <Ionicons name="arrow-forward" size={12} color={colors.primary} /></Text></View>
                    {project.projectStatus === 'inactive' && project.inactiveReason ? <Text style={[mobileStyles.campaignWindow, { color: colors.mutedForeground }]}>{project.inactiveReason}</Text> : null}
                  </Pressable>)}</View>
                    : <View style={[mobileStyles.emptyCard, { borderColor: colors.border, backgroundColor: colors.card }]}><Text style={[mobileStyles.emptyText, { color: colors.mutedForeground }]}>No projects in this category.</Text></View>}
            </View>;
          })}
        </View>
        <View style={[mobileStyles.searchBox, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search campaigns, projects, tokens" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.searchInput, { color: colors.foreground }]} accessibilityLabel="Search campaigns" testID="input-mobile-discovery-search" />
        </View>
        <TextInput value={company} onChangeText={setCompany} placeholder="Filter by company or project team" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.companyInput, { backgroundColor: colors.card, borderColor: colors.cardBorder, color: colors.foreground }]} accessibilityLabel="Filter by company" testID="input-mobile-company-filter" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {networkChip('', 'All networks')}
          {networks.map((item) => networkChip(item.id, item.name))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {([['', 'All types'], ['testnet', 'Testnet'], ['mainnet', 'Mainnet']] as const).map(([key, title]) => (
            <Pressable key={key || 'all'} onPress={() => setNetworkType(key)} style={[mobileStyles.filterChip, { backgroundColor: networkType === key ? colors.primary : colors.card, borderColor: networkType === key ? colors.primary : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: networkType === key }} testID={`button-mobile-filter-${key || 'all'}`}>
              <Text style={[mobileStyles.filterText, { color: networkType === key ? colors.primaryForeground : colors.foreground }]}>{title}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {categories.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {categoryChip('', 'All categories')}
          {categories.map((item) => categoryChip(item, item))}
        </ScrollView> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {toggleChip(verified, setVerified, 'Verified', 'verified')}
          {toggleChip(featured, setFeatured, 'Featured', 'featured')}
          {toggleChip(claimLive, setClaimLive, 'Claim available', 'claim-available')}
          {toggleChip(activeTasks, setActiveTasks, 'Active tasks', 'active-tasks')}
          {toggleChip(tokenRewards, setTokenRewards, 'Token rewards', 'token-rewards')}
          {toggleChip(availableRewards, setAvailableRewards, 'Rewards available', 'available-rewards')}
        </ScrollView>
        <View style={mobileStyles.rewardFilters}>
          <TextInput value={minimumReward} onChangeText={setMinimumReward} keyboardType="decimal-pad" placeholder="Minimum reward" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]} accessibilityLabel="Minimum reward filter" testID="input-mobile-minimum-reward" />
          <TextInput value={maximumReward} onChangeText={setMaximumReward} keyboardType="decimal-pad" placeholder="Maximum reward" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }]} accessibilityLabel="Maximum reward filter" testID="input-mobile-maximum-reward" />
        </View>
        {!rangeValid ? <Text style={[mobileStyles.validationText, { color: colors.destructive }]} testID="error-mobile-reward-range">Enter valid non-negative amounts; the minimum must not exceed the maximum.</Text> : null}
        <View style={mobileStyles.rewardFilters}>
          <TextInput value={startFrom} onChangeText={setStartFrom} placeholder="Start from YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]} accessibilityLabel="Custom start date from" testID="input-mobile-start-from" />
          <TextInput value={startTo} onChangeText={setStartTo} placeholder="Start to YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]} accessibilityLabel="Custom start date to" testID="input-mobile-start-to" />
        </View>
        <View style={mobileStyles.rewardFilters}>
          <TextInput value={endFrom} onChangeText={setEndFrom} placeholder="End from YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]} accessibilityLabel="Custom end date from" testID="input-mobile-end-from" />
          <TextInput value={endTo} onChangeText={setEndTo} placeholder="End to YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[mobileStyles.rewardInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]} accessibilityLabel="Custom end date to" testID="input-mobile-end-to" />
        </View>
        {!dateValid ? <Text style={[mobileStyles.validationText, { color: colors.destructive }]} accessibilityRole="alert" testID="error-mobile-date-range">Use YYYY-MM-DD and ensure each start/end range is ordered correctly.</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {([
            ['automatic', 'Admin order'], ['latest', 'Latest'], ['recently_added', 'Recently added'],
            ['recently_updated', 'Recently updated'], ['participants', 'Participants'], ['completions', 'Completions'],
            ['most_liked', 'Most liked'], ['popular', 'Most popular'], ['highest_rewards', 'Highest rewards'], ['lowest_rewards', 'Lowest rewards'],
            ['hot', 'Recent activity'], ['trending', 'Trending'], ['featured', 'Featured first'],
          ] as const).map(([value, label]) => <Pressable key={value} onPress={() => setSort(value)} style={[mobileStyles.filterChip, { backgroundColor: sort === value ? colors.primary : colors.card, borderColor: sort === value ? colors.primary : colors.border }]} accessibilityRole="button" accessibilityState={{ selected: sort === value }} testID={`button-mobile-sort-${value}`}><Text style={[mobileStyles.filterText, { color: sort === value ? colors.primaryForeground : colors.foreground }]}>{label}</Text></Pressable>)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={mobileStyles.filterLine}>
          {([['', 'Any start'], ['starting_soon', 'Starting soon'], ['just_started', 'Just started'], ['recently_started', 'This week']] as const).map(([value, label]) => <Pressable key={value || 'any-start'} onPress={() => setStartPreset(value)} style={[mobileStyles.filterChip, { backgroundColor: startPreset === value ? colors.primary : colors.card, borderColor: startPreset === value ? colors.primary : colors.border }]} accessibilityState={{ selected: startPreset === value }} testID={`button-mobile-start-${value || 'any'}`}><Text style={[mobileStyles.filterText, { color: startPreset === value ? colors.primaryForeground : colors.foreground }]}>{label}</Text></Pressable>)}
          {([['', 'Any end'], ['ending_soon', 'Ending soon'], ['near_to_close', 'Ends in 3 days'], ['ending_today', 'Ends today']] as const).map(([value, label]) => <Pressable key={value || 'any-end'} onPress={() => setEndPreset(value)} style={[mobileStyles.filterChip, { backgroundColor: endPreset === value ? colors.primary : colors.card, borderColor: endPreset === value ? colors.primary : colors.border }]} accessibilityState={{ selected: endPreset === value }} testID={`button-mobile-end-${value || 'any'}`}><Text style={[mobileStyles.filterText, { color: endPreset === value ? colors.primaryForeground : colors.foreground }]}>{label}</Text></Pressable>)}
        </ScrollView>
        {networkList.isError || config.isError ? <View style={[mobileStyles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={[mobileStyles.stateText, { color: colors.mutedForeground }]}>Some filter options could not load.</Text><Pressable onPress={() => { void networkList.refetch(); void config.refetch(); }} testID="button-retry-mobile-filters"><Text style={[mobileStyles.retryText, { color: colors.primary }]}>Retry filters</Text></Pressable></View> : null}
        <View style={mobileStyles.sectionStack} testID="mobile-campaign-search-results">
          <View style={[mobileStyles.sectionHeading, { borderBottomColor: colors.border }]}>
            <Text style={[mobileStyles.sectionTitle, { color: colors.foreground }]}>Campaign search results</Text>
            <Text style={[mobileStyles.sectionCount, { color: colors.mutedForeground }]}>{campaignResults.data?.total ?? '—'}</Text>
          </View>
          {campaignResults.isLoading && !campaignResults.data ? <View style={[mobileStyles.stateCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}><ActivityIndicator color={colors.primary} /><Text style={[mobileStyles.stateText, { color: colors.mutedForeground }]}>Loading campaign search…</Text></View>
            : campaignResults.isError ? <View style={[mobileStyles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={[mobileStyles.stateText, { color: colors.mutedForeground }]}>Campaign search could not load.</Text><Pressable onPress={() => void campaignResults.refetch()}><Text style={[mobileStyles.retryText, { color: colors.primary }]}>Try again</Text></Pressable></View>
              : !campaignResults.data?.items.length ? <View style={[mobileStyles.emptyCard, { borderColor: colors.border, backgroundColor: colors.card }]}><Text style={[mobileStyles.emptyText, { color: colors.mutedForeground }]}>No campaigns match these filters.</Text></View>
                : <View style={mobileStyles.cardStack}>{campaignResults.data.items.map(({ project, campaign, metrics }) => (
                  <Pressable key={campaign.id} onPress={() => router.push(`/project/${project.id}`)} style={({ pressed }) => [mobileStyles.campaignCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderRadius: colors.radius + 4, opacity: pressed ? 0.82 : 1 }]} testID={`card-mobile-campaign-${campaign.id}`}>
                    <View style={mobileStyles.campaignTop}>
                      <View style={[mobileStyles.projectInitial, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>{project.logoPath ? <Image source={{ uri: `${domain}/api/projects/${project.id}/assets/logo` }} style={mobileStyles.projectLogo} resizeMode="cover" /> : <Text style={[mobileStyles.projectInitialText, { color: colors.secondaryForeground }]}>{project.name.slice(0, 1).toUpperCase()}</Text>}</View>
                      <View style={mobileStyles.campaignNameBlock}><Text numberOfLines={1} style={[mobileStyles.companyName, { color: colors.mutedForeground }]}>{project.companyName || project.name}</Text>{project.companyName ? <Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.foreground }]}>{project.name}</Text> : null}<Text numberOfLines={1} style={[mobileStyles.networkText, { color: colors.mutedForeground }]}>{project.tokenName} · {project.tokenSymbol} · {campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType}` : ''}</Text></View>
                    </View>
                    <Text style={[mobileStyles.campaignTitle, { color: colors.foreground }]}>{campaign.name}</Text>
                    <Text numberOfLines={2} style={[mobileStyles.campaignDescription, { color: colors.mutedForeground }]}>{campaign.description}</Text>
                    <View style={[mobileStyles.rewardLine, { backgroundColor: colors.muted }]}><Text style={[mobileStyles.rewardLabel, { color: colors.mutedForeground }]}>Potential reward per participant</Text><Text style={[mobileStyles.rewardValue, { color: colors.primary }]}>{campaign.totalRewardPerParticipant} {campaign.tokenSymbol}</Text></View>
                    <Text style={[mobileStyles.campaignWindow, { color: colors.mutedForeground }]}>{formatCampaignDate(campaign.startsAt)} – {formatCampaignDate(campaign.endsAt)}{campaign.discoveryStatus === 'upcoming' ? ` · starts in ${campaignCountdown(campaign.startsAt, now)}` : campaign.discoveryStatus === 'running' ? ` · ends in ${campaignCountdown(campaign.endsAt, now)}` : ''}</Text>
                    <View style={mobileStyles.cardMetrics}>{[['Participants', metrics.participants], ['Tasks done', metrics.taskCompletions], ['Claims', metrics.successfulClaims]].map(([metric, value]) => <View key={String(metric)} style={[mobileStyles.metricCell, { backgroundColor: colors.background }]}><Text style={[mobileStyles.metricLabel, { color: colors.mutedForeground }]}>{metric}</Text><Text style={[mobileStyles.metricValue, { color: colors.foreground }]}>{new Intl.NumberFormat().format(Number(value))}</Text></View>)}</View>
                    {campaign.availableRewards !== null ? <Text style={[mobileStyles.availableRewards, { color: colors.primary, backgroundColor: colors.secondary }]}>{campaign.availableRewards} {campaign.tokenSymbol} available</Text> : null}
                    <View style={mobileStyles.cardFooter}><Text style={[mobileStyles.statusTag, { color: colors.secondaryForeground, backgroundColor: colors.secondary }]}>{campaign.discoveryStatus}</Text><Text style={[mobileStyles.detailsText, { color: colors.primary }]}>Project details <Ionicons name="arrow-forward" size={12} color={colors.primary} /></Text></View>
                  </Pressable>
                ))}</View>}
          {(campaignResults.data?.total ?? 0) > 6 ? <View style={mobileStyles.pageControls}>
            <Pressable onPress={() => setCampaignPage((current) => Math.max(1, current - 1))} disabled={campaignPage <= 1 || campaignResults.isFetching} style={[mobileStyles.pageButton, { borderColor: colors.border, opacity: campaignPage <= 1 ? 0.4 : 1 }]} testID="button-mobile-campaign-previous"><Text style={[mobileStyles.filterText, { color: colors.foreground }]}>Previous</Text></Pressable>
            <Text style={[mobileStyles.pageLabel, { color: colors.mutedForeground }]}>{campaignPage} / {Math.ceil((campaignResults.data?.total ?? 0) / 6)}</Text>
            <Pressable onPress={() => setCampaignPage((current) => current + 1)} disabled={campaignPage >= Math.ceil((campaignResults.data?.total ?? 0) / 6) || campaignResults.isFetching} style={[mobileStyles.pageButton, { borderColor: colors.border }]} testID="button-mobile-campaign-next"><Text style={[mobileStyles.filterText, { color: colors.foreground }]}>Next</Text></Pressable>
          </View> : null}
        </View>
        <Pressable onPress={() => {
          setSearch(''); setCompany(''); setNetwork(''); setNetworkType(''); setCategory(''); setSort('automatic');
          setVerified(false); setFeatured(false); setClaimLive(false); setActiveTasks(false); setTokenRewards(false); setAvailableRewards(false);
          setMinimumReward(''); setMaximumReward(''); setStartPreset(''); setEndPreset('');
          setStartFrom(''); setStartTo(''); setEndFrom(''); setEndTo('');
        }} style={mobileStyles.clearFilters} testID="button-mobile-clear-filters"><Text style={[mobileStyles.retryText, { color: colors.primary }]}>Clear all filters</Text></Pressable>
        <View style={mobileStyles.trustNote}><Ionicons name="information-circle-outline" size={14} color={colors.mutedForeground} /><Text style={[mobileStyles.trustText, { color: colors.mutedForeground }]}>Network classifications and campaign details are never inferred.</Text></View>
      </ScrollView>
    </View>
  );
}

export default function MobileDiscoveryHome() {
  return <MobileHome />;
}

const mobileStyles = StyleSheet.create({
  screen: { flex: 1 },
  homeContent: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 18, paddingBottom: 22, gap: 15 },
  homeHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brandCopy: { flex: 1, gap: 2 },
  brandName: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10, letterSpacing: 0.85 },
  brandCaption: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 10 },
  activityNav: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 },
  activityNavText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11 },
  homeHero: { overflow: 'hidden', padding: 20 },
  eyebrow: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 8, letterSpacing: 1.05, opacity: 0.8 },
  homeTitle: { marginTop: 13, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 29, lineHeight: 35, letterSpacing: -0.8 },
  homeSubtitle: { maxWidth: 390, marginTop: 8, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12, lineHeight: 19, opacity: 0.86 },
  officialBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 17, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12 },
  officialText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9 },
  officialCard: { borderWidth: 1, borderRadius: 15, padding: 14 },
  officialCardHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  officialMark: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  officialLabel: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 8, letterSpacing: 0.75 },
  officialName: { marginTop: 2, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13 },
  officialStatus: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9, textTransform: 'uppercase' },
  officialDescription: { marginTop: 11, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, lineHeight: 16 },
  officialMeta: { marginTop: 6, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9 },
  officialSkeleton: { height: 42, marginTop: 12, borderRadius: 9 },
  searchBox: { height: 46, flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13 },
  searchInput: { flex: 1, height: 44, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 12 },
  companyInput: { minHeight: 44, borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 11 },
  filterLine: { flexDirection: 'row', gap: 8 },
  rewardFilters: { flexDirection: 'row', gap: 8 },
  rewardInput: { flex: 1, minHeight: 39, borderWidth: 1, borderRadius: 11, paddingHorizontal: 10, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10 },
  validationText: { marginTop: -8, fontFamily: 'PlusJakartaSans_500Medium', fontSize: 9, lineHeight: 14 },
  filterChip: { minHeight: 34, justifyContent: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 12 },
  filterText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 10 },
  sectionStack: { gap: 19 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  sectionTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 15 },
  sectionCount: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 10 },
  cardStack: { gap: 10 },
  campaignCard: { borderWidth: 1, padding: 14 },
  campaignTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  projectInitial: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center' },
  projectLogo: { width: '100%', height: '100%', borderRadius: 11 },
  projectInitialText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 15 },
  campaignNameBlock: { flex: 1, minWidth: 0, gap: 3 },
  companyName: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 },
  networkText: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 10 },
  campaignTitle: { marginTop: 13, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, lineHeight: 21 },
  campaignDescription: { marginTop: 5, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, lineHeight: 16 },
  rewardLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9, marginTop: 13, borderRadius: 10, padding: 10 },
  rewardLabel: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 9 },
  rewardValue: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 11 },
  campaignWindow: { marginTop: 8, fontFamily: 'PlusJakartaSans_500Medium', fontSize: 9, lineHeight: 14 },
  cardMetrics: { flexDirection: 'row', gap: 6, marginTop: 9 },
  metricCell: { flex: 1, alignItems: 'center', borderRadius: 9, paddingVertical: 7, paddingHorizontal: 3 },
  metricLabel: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 8 },
  metricValue: { marginTop: 2, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10 },
  availableRewards: { marginTop: 8, overflow: 'hidden', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 11 },
  statusTag: { overflow: 'hidden', borderRadius: 15, paddingHorizontal: 9, paddingVertical: 5, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 8, textTransform: 'uppercase' },
  detailsText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10 },
  emptyCard: { alignItems: 'center', borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: 17 },
  emptyText: { marginTop: 5, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, lineHeight: 16, textAlign: 'center' },
  trustNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  trustText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 9, lineHeight: 15, textAlign: 'center' },
  stateCard: { alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 15, padding: 18, marginTop: 10 },
  noticeCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderWidth: 1, borderRadius: 12, padding: 11 },
  stateTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 13, textAlign: 'center' },
  stateText: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10, lineHeight: 16, textAlign: 'center' },
  retryButton: { minHeight: 37, justifyContent: 'center', borderRadius: 10, paddingHorizontal: 14, marginTop: 4 },
  retryText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 10 },
  pageControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 10 },
  pageButton: { minHeight: 34, justifyContent: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 11 },
  pageLabel: { minWidth: 50, textAlign: 'center', fontFamily: 'PlusJakartaSans_500Medium', fontSize: 9 },
  clearFilters: { alignSelf: 'center', padding: 8 },
});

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
