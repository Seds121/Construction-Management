import { Feather } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';

const STEPS = ['Projects and sites', 'Quotations and agreements', 'Accounts and payments', 'Reports and site progress'];
const NAVY = '#0b1220';
const BLUE = '#2563eb';

/** Branded loading screen with the SEDS logo while the app starts (always SEDS colours). */
export function Splash() {
  const pulse = useRef(new Animated.Value(1)).current;
  const [step, setStep] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.06, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 350);
    return () => {
      loop.stop();
      clearInterval(t);
    };
  }, [pulse]);

  return (
    <View style={{ flex: 1, backgroundColor: NAVY, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="progressbar" accessibilityLabel="Loading">
      <Animated.View style={{ width: 92, height: 92, borderRadius: 26, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pulse }] }}>
        <Feather name="home" size={44} color="#ffffff" />
      </Animated.View>
      <Text style={{ marginTop: 22, color: '#ffffff', fontSize: 34, fontWeight: '800', letterSpacing: -0.5 }}>SEDS</Text>
      <Text style={{ marginTop: 4, color: 'rgba(255,255,255,0.7)', fontSize: 15 }}>Construction Management Software</Text>
      <View style={{ marginTop: 40, width: 220, height: 5, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
        <View style={{ width: `${((step + 1) / STEPS.length) * 100}%`, height: '100%', borderRadius: 99, backgroundColor: BLUE }} />
      </View>
      <Text style={{ marginTop: 14, color: 'rgba(255,255,255,0.6)', fontSize: 13 }}>Loading {STEPS[step]!.toLowerCase()}…</Text>
      <Text style={{ position: 'absolute', bottom: 40, color: 'rgba(255,255,255,0.5)', fontSize: 12 }}>Powered by seds.pk · 051-8449970</Text>
    </View>
  );
}

/** Keeps the splash up for at least `ms` after the app opens, then while loading. */
export function useMinimumSplash(loading: boolean, ms = 1400) {
  const [hold, setHold] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setHold(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return loading || hold;
}
