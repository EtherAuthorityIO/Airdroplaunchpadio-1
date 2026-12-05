import { useLocalSearchParams, router } from 'expo-router';
import { useState } from 'react';
import { useGetPublicProjectDetail, getGetPublicProjectDetailQueryKey } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const stageNames: Record<string, string> = {
  upcoming: 'Upcoming Airdrop',
  running: 'Running Airdrop',
  inactive: 'Inactive Airdrop',
  complete: 'Complete Airdrop',
};

function date(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

export default function MobileProjectDetail() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const id = typeof projectId === 'string' ? projectId : '';
  const query = useGetPublicProjectDetail(id, { query: { enabled: Boolean(id), queryKey: getGetPublicProjectDetailQueryKey(id) } });
  const [linkError, setLinkError] = useState('');
  const detail = query.data;
  const project = detail?.project;
  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset = Platform.OS === 'web' ? 34 : insets.bottom;
  const domain = process.env.EXPO_PUBLIC_DOMAIN ? `https://${process.env.EXPO_PUBLIC_DOMAIN}` : '';
  const assetUrl = (index: number) => `${domain}/api/projects/${id}/gallery/${index}`;
  const openExternal = async (url: string) => {
    try {
      await Linking.openURL(url);
      setLinkError('');
    } catch {
      setLinkError('Could not open that link. Please try again or copy the address.');
    }
  };
  return (
    <View style={[styles.page, { backgroundColor: colors.background, paddingTop: topInset, paddingBottom: bottomInset }]} testID="mobile-project-detail">
      <View style={styles.topBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to campaign discovery" onPress={() => router.back()} style={[styles.backButton, { borderColor: colors.border, backgroundColor: colors.card }]} testID="button-mobile-project-back"><Ionicons name="arrow-back" size={18} color={colors.foreground} /></Pressable>
        <View style={styles.brand}><Text style={[styles.brandTitle, { color: colors.foreground }]}>AIRdrop LAUNCHPAD</Text><Text style={[styles.brandSub, { color: colors.mutedForeground }]}>Published project detail</Text></View>
      </View>
      {query.isLoading ? <View style={[styles.stateCard, { borderColor: colors.cardBorder, backgroundColor: colors.card }]} testID="status-mobile-project-loading"><ActivityIndicator color={colors.primary} /><Text style={[styles.body, { color: colors.mutedForeground }]}>Loading published project…</Text></View>
        : query.isError || !project ? <View style={[styles.stateCard, { borderColor: colors.cardBorder, backgroundColor: colors.card }]} testID="alert-mobile-project-detail"><Ionicons name="cloud-offline-outline" size={24} color={colors.destructive} /><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Project detail unavailable</Text><Text style={[styles.body, { color: colors.mutedForeground }]}>This listing may be unpublished, or the detail service could not load it.</Text><Pressable onPress={() => void query.refetch()} style={[styles.actionButton, { backgroundColor: colors.primary }]} testID="button-retry-mobile-project"><Text style={[styles.actionText, { color: colors.primaryForeground }]}>Try again</Text></Pressable></View>
          : <ScrollView contentContainerStyle={styles.content}>
            <View style={[styles.hero, { backgroundColor: colors.primary, borderRadius: colors.radius + 8 }]}>
              {project.bannerPath ? <Image source={{ uri: `${domain}/api/projects/${project.id}/assets/banner` }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              <View style={[styles.heroTint, { backgroundColor: colors.primary }]} />
              <View style={styles.heroBrand}>
                <View style={[styles.logo, { backgroundColor: colors.primaryForeground }]}>{project.logoPath ? <Image source={{ uri: `${domain}/api/projects/${project.id}/assets/logo` }} style={styles.logoImage} /> : <Text style={[styles.logoFallback, { color: colors.primary }]}>{project.name.slice(0, 1).toUpperCase()}</Text>}</View>
                <View style={styles.heroCopy}>
                  <View style={styles.badges}>{project.isVerified ? <Text style={[styles.badge, { backgroundColor: colors.primaryForeground, color: colors.primary }]}>Verified</Text> : null}{project.isFeatured ? <Text style={[styles.badge, { backgroundColor: colors.primaryForeground, color: colors.primary }]}>Featured</Text> : null}</View>
                  <Text style={[styles.projectTitle, { color: colors.primaryForeground }]}>{project.name}</Text>
                  <Text style={[styles.company, { color: colors.primaryForeground }]}>{project.companyName || 'Project information'}{project.category ? ` · ${project.category}` : ''}</Text>
                </View>
              </View>
              {project.adminLabels.length ? <View style={styles.badges}>{project.adminLabels.map((item) => <Text key={item} style={[styles.badge, { backgroundColor: colors.primaryForeground, color: colors.primary }]} testID={`mobile-project-label-${item}`}>{item}</Text>)}</View> : null}
            </View>
            <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>About the project</Text>
              <Text style={[styles.body, { color: colors.mutedForeground }]} testID="text-mobile-project-description">{project.description}</Text>
              <View style={styles.metaGrid}>
                <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Token</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{project.tokenName} ({project.tokenSymbol})</Text></View>
                <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Network</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{project.network}</Text></View>
              </View>
                <Text style={[styles.body, { color: colors.mutedForeground }]}>{project.tokenDetails}</Text>
                <Text style={[styles.metaLabel, { color: colors.mutedForeground, marginTop: 12 }]}>Smart contract details</Text><Text style={[styles.body, { color: colors.foreground }]}>{project.smartContractDetails}</Text>
              <Text style={[styles.metaLabel, { color: colors.mutedForeground, marginTop: 12 }]}>Contract address</Text><Text selectable style={[styles.contract, { color: colors.foreground }]}>{project.tokenContractAddress}</Text>
            </View>
              <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Project links</Text>
                <Pressable accessibilityRole="link" onPress={() => void openExternal(project.website)} testID="mobile-project-website"><Text style={[styles.linkText, { color: colors.primary }]}>Open official website</Text></Pressable>
                {project.documentationUrl ? <Pressable accessibilityRole="link" onPress={() => void openExternal(project.documentationUrl!)} testID="mobile-project-documentation"><Text style={[styles.linkText, { color: colors.primary }]}>Open documentation</Text></Pressable> : null}
                {project.socialLinks.map((link, index) => <Pressable key={`${link.url}-${index}`} accessibilityRole="link" onPress={() => void openExternal(link.url)} testID={`mobile-project-social-${index}`}><Text style={[styles.linkText, { color: colors.primary }]}>{link.label}</Text></Pressable>)}
                {linkError ? <Text accessibilityRole="alert" style={[styles.body, { color: colors.destructive }]}>{linkError}</Text> : null}
              </View>
            {project.projectImages.length > 0 ? <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Project gallery</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gallery}>{project.projectImages.map((path, index) => <Image key={`${path}-${index}`} source={{ uri: assetUrl(index) }} style={styles.galleryImage} resizeMode="cover" testID={`mobile-project-gallery-${index}`} />)}</ScrollView></View> : null}
            <View style={styles.sectionHead}><Text style={[styles.sectionTitle, { color: colors.foreground }]}>Published campaigns</Text><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>{detail?.campaigns.length ?? 0}</Text></View>
            {!detail?.campaigns.length ? <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}><Text style={[styles.body, { color: colors.mutedForeground }]}>No campaign details are currently public.</Text></View> : detail.campaigns.map(({ campaign, metrics }) => (
              <View key={campaign.id} style={[styles.campaignPanel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} testID={`mobile-detail-campaign-${campaign.id}`}>
                <View style={styles.campaignHeader}><View style={{ flex: 1 }}><Text style={[styles.metaLabel, { color: colors.primary }]}>{stageNames[campaign.discoveryStatus]}</Text><Text style={[styles.campaignTitle, { color: colors.foreground }]}>{campaign.name}</Text></View><Text style={[styles.status, { backgroundColor: colors.secondary, color: colors.secondaryForeground }]}>{campaign.tokenSymbol}</Text></View>
                <Text style={[styles.body, { color: colors.mutedForeground }]}>{campaign.description}</Text>
                <View style={styles.metaGrid}>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Network</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{campaign.network}{campaign.airdropType ? ` · ${campaign.airdropType}` : ''}</Text></View>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Campaign window</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{date(campaign.startsAt)} – {date(campaign.endsAt)}</Text></View>
                </View>
                <Text style={[styles.body, { color: colors.primary }]}>Potential rewards per participant: {campaign.totalRewardPerParticipant} {campaign.tokenSymbol}</Text>
                <View style={styles.metaGrid}>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Task allocation</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{campaign.taskRewardAllocation} {campaign.tokenSymbol}</Text></View>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Referral allocation</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{campaign.referralRewardAllocation} {campaign.tokenSymbol}</Text></View>
                </View>
                <View style={styles.metaGrid}>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Participants</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{metrics.participants}</Text></View>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Tasks completed</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{metrics.taskCompletions}</Text></View>
                  <View style={[styles.metaCell, { backgroundColor: colors.background }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Verified claims</Text><Text style={[styles.metaValue, { color: colors.foreground }]}>{metrics.successfulClaims}</Text></View>
                </View>
                <View style={styles.badges}>
                  {campaign.claimAvailability === 'available' ? <Text style={[styles.status, { backgroundColor: colors.primary, color: colors.primaryForeground }]} testID={`mobile-claim-availability-${campaign.id}`}>Claim available</Text> : <Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>{campaign.claimAvailability === 'not_available' ? 'Claim unavailable' : campaign.claimAvailability === 'contract_not_configured' ? 'Claim setup incomplete' : campaign.claimAvailability === 'network_integration_required' ? 'Network integration required' : 'Claim status not provided'}</Text>}
                  {campaign.availableRewards !== null ? <Text style={[styles.status, { backgroundColor: colors.secondary, color: colors.secondaryForeground }]} testID={`mobile-available-rewards-${campaign.id}`}>{campaign.availableRewards} {campaign.tokenSymbol} available</Text> : null}
                  {campaign.fundingExhausted ? <Text style={[styles.status, { backgroundColor: colors.muted, color: colors.mutedForeground }]} testID={`mobile-funding-exhausted-${campaign.id}`}>Funding exhausted</Text> : null}
                </View>
                <Text style={[styles.subheading, { color: colors.foreground }]}>Tasks and rewards</Text>
                {campaign.tasks.length ? campaign.tasks.map((task) => <View key={task.id} style={[styles.task, { borderColor: colors.border }]} testID={`mobile-detail-task-${task.id}`}><View style={styles.taskHead}><Text style={[styles.taskName, { color: colors.foreground }]}>{task.name}</Text><Text style={[styles.reward, { color: colors.primary }]}>{task.rewardAmount} {campaign.tokenSymbol}</Text></View><Text style={[styles.taskInstructions, { color: colors.mutedForeground }]}>{task.instructions}</Text>{task.url ? <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(task.url!)} testID={`mobile-task-link-${task.id}`}><Text style={[styles.linkText, { color: colors.primary }]}>Open task link</Text></Pressable> : null}</View>) : <Text style={[styles.body, { color: colors.mutedForeground }]}>No tasks configured.</Text>}
                <View style={[styles.metaCell, { backgroundColor: colors.background, marginTop: 10 }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Referral rewards</Text><Text style={[styles.body, { color: colors.foreground }]}>{campaign.referralRewardDetails || 'Not specified'}</Text></View>
                <View style={[styles.metaCell, { backgroundColor: colors.background, marginTop: 8 }]}><Text style={[styles.metaLabel, { color: colors.mutedForeground }]}>Token distribution</Text><Text style={[styles.body, { color: colors.foreground }]}>{campaign.tokenDistributionDetails}</Text></View>
              </View>
            ))}
            <View style={[styles.panel, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}><Text style={[styles.body, { color: colors.secondaryForeground }]}>Only the public configuration returned by Airdrop Launchpad is shown. Confirm requirements with the project before participating.</Text></View>
          </ScrollView>}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 18, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 13 },
  brand: { gap: 2 },
  brandTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 9, letterSpacing: 0.85 },
  brandSub: { fontFamily: 'PlusJakartaSans_400Regular', fontSize: 10 },
  content: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: 13, paddingHorizontal: 16, paddingBottom: 20 },
  hero: { minHeight: 165, justifyContent: 'flex-end', overflow: 'hidden', padding: 17 },
  heroTint: { ...StyleSheet.absoluteFill, opacity: 0.86 },
  heroBrand: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 52, height: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoImage: { width: '100%', height: '100%' },
  logoFallback: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 21 },
  heroCopy: { flex: 1, gap: 3 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  badge: { overflow: 'hidden', borderRadius: 15, paddingHorizontal: 8, paddingVertical: 5, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 8 },
  projectTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 21, lineHeight: 27 },
  company: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 10, opacity: 0.8 },
  panel: { borderWidth: 1, borderRadius: 15, padding: 15 },
  sectionTitle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 15 },
  body: { marginTop: 7, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 11, lineHeight: 18 },
  metaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  metaCell: { flex: 1, minWidth: 125, borderRadius: 10, padding: 10 },
  metaLabel: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 8, textTransform: 'uppercase', letterSpacing: 0.45 },
  metaValue: { marginTop: 5, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 10, lineHeight: 15 },
  contract: { marginTop: 5, fontFamily: 'PlusJakartaSans_500Medium', fontSize: 9 },
  gallery: { gap: 9, paddingTop: 12 },
  galleryImage: { width: 180, height: 130, borderRadius: 11 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2, paddingTop: 5 },
  campaignPanel: { borderWidth: 1, borderRadius: 15, padding: 15 },
  campaignHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  campaignTitle: { marginTop: 4, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 16, lineHeight: 22 },
  status: { overflow: 'hidden', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 8, textTransform: 'uppercase' },
  subheading: { marginTop: 14, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 12 },
  task: { marginTop: 8, borderWidth: 1, borderRadius: 10, padding: 10 },
  taskHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  taskName: { flex: 1, fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 10 },
  reward: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 9 },
  taskInstructions: { marginTop: 6, fontFamily: 'PlusJakartaSans_400Regular', fontSize: 9, lineHeight: 15 },
  linkText: { marginTop: 7, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 9 },
  stateCard: { alignSelf: 'center', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 17, padding: 23, marginHorizontal: 18, marginTop: 18 },
  actionButton: { minHeight: 39, justifyContent: 'center', borderRadius: 11, paddingHorizontal: 16, marginTop: 8 },
  actionText: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 11 },
});
