import { formatPKR } from '@seds/domain';
import { allowedEntryForms, can } from '@seds/permissions';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import { absoluteUrl, api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { colors } from '@/theme';

/** Where each entry form opens in the app; the rest arrive in later phases. */
const FORM_ROUTES: Record<string, string> = {
  client_receipt: '/receipt',
  work_measurement: '/work',
  team_payment: '/team-payment',
  purchase: '/purchase',
  supplier_payment: '/supplier-payment',
  transfer: '/transfer',
  expense: '/expense',
  salary_payment: '/salary-payment',
};

/**
 * Home: company branding, recent projects, the entry forms this user may use
 * (by licence and role), company switching and sign-out.
 */
export default function Home() {
  const { me, signOut, switchCompany, refresh } = useSession();
  const [refreshing, setRefreshing] = useState(false);
  const showProjects = !!me?.company && (can(me, 'dashboard.project') || can(me, 'project.update_stage'));
  const recent = useQuery({ queryKey: ['projects', 'recent'], queryFn: () => api.projects.list({ recent: 5 }), enabled: showProjects });
  if (!me) return null;

  if (me.user.isPlatformAdmin) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.pad}>
          <Text style={styles.h1}>SEDS platform console</Text>
          <Text style={styles.muted}>Company setup and licensing are on the web console.</Text>
          <Pressable style={styles.secondary} onPress={signOut}>
            <Text style={styles.secondaryText}>Sign out</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const company = me.company;
  const forms = allowedEntryForms(me);
  const logo = absoluteUrl(company?.logoUrl);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([refresh(), showProjects ? recent.refetch() : null]);
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={styles.header}>
          {logo ? (
            <Image source={{ uri: logo }} style={styles.logo} contentFit="contain" />
          ) : (
            <View style={[styles.logo, styles.logoFallback]}>
              <Text style={styles.logoText}>{company?.name.slice(0, 2).toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.h1}>{company?.name ?? 'No company'}</Text>
            <Text style={styles.muted}>
              {me.user.name} · {me.role?.name}
            </Text>
          </View>
        </View>

        {showProjects && (
          <>
            <Text style={styles.h2}>Recent projects</Text>
            {recent.data?.items.length === 0 && <Text style={styles.muted}>No projects yet.</Text>}
            {recent.data?.items.map((p) => (
              <Pressable key={p.id} style={styles.row} onPress={() => router.push(`/projects/${p.id}`)}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowText}>{p.name}</Text>
                  <Text style={styles.muted}>
                    {p.customerName} · {p.currentStage ?? 'No stage yet'}
                  </Text>
                </View>
                {p.contractValue && <Text style={styles.badge}>{formatPKR(p.contractValue)}</Text>}
              </Pressable>
            ))}
          </>
        )}

        <Text style={styles.h2}>Quick entry</Text>
        {forms.length === 0 && <Text style={styles.muted}>No entry forms are available for your role.</Text>}
        {forms.map((f) =>
          FORM_ROUTES[f.key] ? (
            <Pressable key={f.key} style={[styles.row, styles.rowActive]} onPress={() => router.push(FORM_ROUTES[f.key] as never)}>
              <Text style={styles.rowText}>{f.label}</Text>
              <Text style={styles.badge}>Open</Text>
            </Pressable>
          ) : (
            <View key={f.key} style={styles.row}>
              <Text style={styles.rowText}>{f.label}</Text>
              <Text style={styles.badge}>Phase {f.phase}</Text>
            </View>
          ),
        )}

        {me.memberships.length > 1 && (
          <>
            <Text style={styles.h2}>Companies</Text>
            {me.memberships.map((m) => (
              <Pressable
                key={m.companyId}
                style={[styles.row, m.companyId === company?.companyId && styles.rowActive]}
                onPress={() => switchCompany(m.companyId).catch((e) => Alert.alert('Could not switch', errorMessage(e)))}
              >
                <Text style={styles.rowText}>{m.companyName}</Text>
                <Text style={styles.muted}>{m.roleName}</Text>
              </Pressable>
            ))}
          </>
        )}

        <Pressable style={styles.secondary} onPress={signOut}>
          <Text style={styles.secondaryText}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 20, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  logo: { width: 52, height: 52, borderRadius: 8 },
  logoFallback: { backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  logoText: { color: colors.white, fontWeight: '700' },
  h1: { fontSize: 20, fontWeight: '700', color: colors.text },
  h2: { fontSize: 15, fontWeight: '700', color: colors.text, marginTop: 16 },
  muted: { color: colors.muted },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 14,
  },
  rowActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  rowText: { fontSize: 15, color: colors.text },
  badge: { fontSize: 12, color: colors.muted },
  secondary: { marginTop: 24, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 14, alignItems: 'center', backgroundColor: colors.white },
  secondaryText: { color: colors.text, fontWeight: '600' },
});
