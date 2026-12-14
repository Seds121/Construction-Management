import { Feather } from '@expo/vector-icons';
import { formatPKR } from '@seds/domain';
import { allowedEntryForms, can } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, type IconName } from '@/components/ui';
import { absoluteUrl, api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { type Palette, radius, shadow, useColorMode, useColors, useThemedStyles } from '@/theme';

/** Where each entry form opens in the app, with its tile icon and colour. */
const FORMS: Record<string, { route: string; icon: IconName; color: string; short: string }> = {
  client_receipt: { route: '/receipt', icon: 'credit-card', color: '', short: 'Client payment' },
  work_measurement: { route: '/work', icon: 'edit-3', color: '#7c3aed', short: 'Work done' },
  team_payment: { route: '/team-payment', icon: 'users', color: '#0d9488', short: 'Team payment' },
  purchase: { route: '/purchase', icon: 'package', color: '#0891b2', short: 'Purchase' },
  supplier_payment: { route: '/supplier-payment', icon: 'truck', color: '#4f46e5', short: 'Supplier payment' },
  transfer: { route: '/transfer', icon: 'repeat', color: '#475569', short: 'Transfer' },
  expense: { route: '/expense', icon: 'file-text', color: '#d97706', short: 'Expense' },
  salary_payment: { route: '/salary-payment', icon: 'user-check', color: '#db2777', short: 'Salary' },
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/**
 * Home: company branding and balance, the entry forms this user may use
 * (by licence and role), recent projects, company switching and sign-out.
 */
export default function Home() {
  const { me, signOut, switchCompany, refresh } = useSession();
  const c = useColors();
  const s = useThemedStyles(styles);
  const colorMode = useColorMode();
  const [refreshing, setRefreshing] = useState(false);
  const showProjects = !!me?.company && (can(me, 'dashboard.project') || can(me, 'project.update_stage'));
  const showMoney = !!me?.company && can(me, 'dashboard.company');
  const recent = useQuery({ queryKey: ['projects', 'recent'], queryFn: () => api.projects.list({ recent: 5 }), enabled: showProjects });
  const totals = useQuery({ queryKey: ['dashboard', 'company', 'home'], queryFn: () => api.reports.companyDashboard(), enabled: showMoney });
  if (!me) return null;

  if (me.user.isPlatformAdmin) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={[s.pad, { gap: 12 }]}>
          <Text style={s.h1}>SEDS platform console</Text>
          <Text style={s.muted}>Company setup and licensing are on the web console.</Text>
          <Button variant="secondary" icon="log-out" title="Sign out" onPress={signOut} />
        </View>
      </SafeAreaView>
    );
  }

  const company = me.company;
  const forms = allowedEntryForms(me);
  const logo = absoluteUrl(company?.logoUrl);

  return (
    <View style={s.safe}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            tintColor={c.white}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([refresh(), showProjects ? recent.refetch() : null, showMoney ? totals.refetch() : null]);
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={s.band}>
          <SafeAreaView edges={['top']}>
            <View style={s.header}>
              {logo ? (
                <Image source={{ uri: logo }} style={[s.logo, { backgroundColor: c.white }]} contentFit="contain" />
              ) : (
                <View style={[s.logo, { backgroundColor: c.brand }]}>
                  <Text style={s.logoText}>{initials(company?.name ?? '')}</Text>
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={s.company} numberOfLines={1}>
                  {company?.name ?? 'No company'}
                </Text>
                <Text style={s.bandMuted} numberOfLines={1}>
                  {me.user.name} · {me.role?.name}
                </Text>
              </View>
              <Pressable onPress={signOut} style={s.iconBtn} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={6}>
                <Feather name="log-out" size={18} color={c.white} />
              </Pressable>
            </View>
            {colorMode.canSwitch && (
              <View style={s.switch} accessibilityRole="radiogroup" accessibilityLabel="Colour theme">
                {(['basic', 'company'] as const).map((m) => {
                  const on = colorMode.mode === m;
                  return (
                    <Pressable key={m} onPress={() => colorMode.setMode(m)} style={[s.switchOpt, on && s.switchOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                      <Text style={[s.switchText, on && s.switchTextOn]}>{m === 'basic' ? 'Basic' : 'Company'}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {showMoney && (
              <View style={{ marginTop: 22 }}>
                <Text style={s.bandMuted}>Company account</Text>
                <Text style={s.balance}>{totals.data ? formatPKR(totals.data.cashBalance) : '…'}</Text>
              </View>
            )}
          </SafeAreaView>
        </View>

        <View style={[s.pad, showMoney ? { marginTop: -44 } : { marginTop: 16 }]}>
          {showMoney && (
            <View style={s.stats}>
              <View style={s.stat}>
                <Text style={s.statLabel}>Received this month</Text>
                <Text style={[s.statValue, { color: c.green }]} numberOfLines={1} adjustsFontSizeToFit>
                  {totals.data ? formatPKR(totals.data.clientReceipts) : '…'}
                </Text>
              </View>
              <View style={s.stat}>
                <Text style={s.statLabel}>Dues to pay</Text>
                <Text style={[s.statValue, { color: c.amber }]} numberOfLines={1} adjustsFontSizeToFit>
                  {totals.data ? formatPKR(String(Number(totals.data.teamLiabilities) + Number(totals.data.supplierLiabilities))) : '…'}
                </Text>
              </View>
            </View>
          )}

          <Text style={s.h2}>Quick entry</Text>
          {forms.length === 0 && <Text style={s.muted}>No entry forms are available for your role.</Text>}
          <View style={s.grid}>
            {forms.map((f) => {
              const look = FORMS[f.key];
              const enabled = !!look;
              return (
                <Pressable
                  key={f.key}
                  style={({ pressed }) => [s.tile, pressed && { opacity: 0.7 }, !enabled && { opacity: 0.45 }]}
                  disabled={!enabled}
                  onPress={() => look && router.push(look.route as never)}
                  accessibilityRole="button"
                  accessibilityLabel={f.label}
                >
                  <View style={[s.tileIcon, { backgroundColor: look?.color || c.brand }]}>
                    <Feather name={look?.icon ?? 'clock'} size={22} color={c.white} />
                  </View>
                  <Text style={s.tileText} numberOfLines={2}>
                    {look?.short ?? f.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {showProjects && (
            <>
              <Text style={s.h2}>Recent projects</Text>
              {recent.data?.items.length === 0 && <Text style={s.muted}>No projects yet.</Text>}
              {recent.data?.items.map((p) => (
                <Pressable key={p.id} onPress={() => router.push(`/projects/${p.id}`)} style={({ pressed }) => [pressed && { opacity: 0.8 }]}>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={s.avatar}>
                      <Text style={s.avatarText}>{initials(p.name)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowText} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={s.small} numberOfLines={1}>
                        {p.customerName} · {p.currentStage ?? 'No stage yet'}
                      </Text>
                      {p.contractValue && <Text style={[s.small, { color: c.text, fontWeight: '600', marginTop: 2 }]}>{formatPKR(p.contractValue)}</Text>}
                    </View>
                    <Feather name="chevron-right" size={20} color={c.muted} />
                  </Card>
                </Pressable>
              ))}
            </>
          )}

          {me.memberships.length > 1 && (
            <>
              <Text style={s.h2}>Companies</Text>
              {me.memberships.map((m) => {
                const on = m.companyId === company?.companyId;
                return (
                  <Pressable key={m.companyId} onPress={() => switchCompany(m.companyId).catch((e) => Alert.alert('Could not switch', errorMessage(e)))}>
                    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, ...(on ? { borderColor: c.brand, backgroundColor: c.brandSoft } : {}) }}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.rowText}>{m.companyName}</Text>
                        <Text style={s.small}>{m.roleName}</Text>
                      </View>
                      {on && <Feather name="check-circle" size={20} color={c.brand} />}
                    </Card>
                  </Pressable>
                );
              })}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = (c: Palette) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  pad: { paddingHorizontal: 16, gap: 10 },
  band: { backgroundColor: c.rail, paddingHorizontal: 20, paddingBottom: 64, paddingTop: 8 },
  header: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, marginTop: 8 },
  logo: { width: 48, height: 48, borderRadius: 14, alignItems: 'center' as const, justifyContent: 'center' as const },
  logoText: { color: c.white, fontWeight: '800' as const, fontSize: 16 },
  company: { color: c.white, fontSize: 17, fontWeight: '700' as const },
  bandMuted: { color: '#94a3b8', fontSize: 13 },
  balance: { color: c.white, fontSize: 32, fontWeight: '800' as const, letterSpacing: -0.5, marginTop: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center' as const, justifyContent: 'center' as const },
  switch: { flexDirection: 'row' as const, marginTop: 16, padding: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)' },
  switchOpt: { flex: 1, alignItems: 'center' as const, paddingVertical: 8, borderRadius: 9 },
  switchOn: { backgroundColor: '#ffffff' },
  switchText: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '500' as const },
  switchTextOn: { color: '#0f172a', fontWeight: '700' as const },
  stats: { flexDirection: 'row' as const, gap: 10 },
  stat: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: 14, ...shadow, shadowOpacity: c.dark ? 0.3 : 0.08 },
  statLabel: { fontSize: 12, color: c.muted },
  statValue: { fontSize: 17, fontWeight: '800' as const, marginTop: 4 },
  h1: { fontSize: 22, fontWeight: '800' as const, color: c.text },
  h2: { fontSize: 16, fontWeight: '700' as const, color: c.text, marginTop: 18, marginBottom: 2 },
  muted: { color: c.muted },
  small: { color: c.muted, fontSize: 13 },
  grid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, rowGap: 14 },
  tile: { width: '25%' as const, alignItems: 'center' as const, gap: 6, paddingHorizontal: 2 },
  tileIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center' as const, justifyContent: 'center' as const },
  tileText: { fontSize: 12, fontWeight: '600' as const, color: c.text, textAlign: 'center' as const },
  avatar: { width: 42, height: 42, borderRadius: 12, backgroundColor: c.brandSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  avatarText: { color: c.brand, fontWeight: '800' as const, fontSize: 13 },
  rowText: { fontSize: 15, fontWeight: '600' as const, color: c.text },
});
