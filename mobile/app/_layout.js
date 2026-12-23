import { Stack } from 'expo-router';
import { AuthProvider } from '../src/context/AuthContext';
import { LanguageProvider } from '../src/context/LanguageContext';
import { useEffect, useState } from 'react';
import { useAuth } from '../src/context/AuthContext';
import { useRouter, useSegments } from 'expo-router';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LogLevel, OneSignal } from 'react-native-onesignal';
import UpdateModal from '../src/components/UpdateModal';
import { checkAndRunUpdates } from '../src/utils/updateHandler';
import { getExclusiveStaffPortalRoute } from '../src/utils/roleHelper';

function RootLayoutNav() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [updateInfo, setUpdateInfo] = useState({
    show: false,
    forceUpdate: false,
    playStoreUrl: ''
  });

  useEffect(() => {
    checkAndRunUpdates(setUpdateInfo);
  }, []);

  useEffect(() => {
    const checkOnboarding = async () => {
      try {
        const val = await AsyncStorage.getItem('hasCompletedOnboarding');
        if (val !== 'true') {
          setShowOnboarding(true);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setOnboardingChecked(true);
      }
    };
    checkOnboarding();
  }, []);

  useEffect(() => {
    if (loading || !onboardingChecked) return;

    const performNavigationCheck = async () => {
      try {
        const val = await AsyncStorage.getItem('hasCompletedOnboarding');
        const hasCompleted = val === 'true';
        const inOnboarding = segments[0] === 'onboarding';

        if (!hasCompleted && !inOnboarding) {
          router.replace('/onboarding');
          return;
        }

        const inAuthGroup = segments[0] === '(auth)';
        const publicRoutes = ['index', 'donate', 'events', 'contact', 'body-tests', 'doctors', 'leaderboard', 'share-app', 'order-medicine', 'order-history'];
        const isPublicRoute = segments.length <= 1 || (segments[0] === '(tabs)' && publicRoutes.includes(segments[1])) || segments[0] === 'event' || segments[0] === 'contact' || segments[0] === 'body-tests' || segments[0] === 'doctors' || segments[0] === 'leaderboard' || segments[0] === 'share-app' || segments[0] === 'order-medicine' || segments[0] === 'order-history' || segments[0] === 'checkout' || segments[0] === 'track' || segments[0] === 'p' || segments[0] === 'v' || segments[0] === 'donate-one-time';

        const staffRoute = getExclusiveStaffPortalRoute(user);
        if (user && staffRoute) {
          if (segments[0] !== staffRoute) {
            router.replace(`/${staffRoute}`);
          }
          return;
        }

        if (!user && !inAuthGroup && !isPublicRoute && !inOnboarding) {
          router.replace('/login');
        } else if (user && inAuthGroup) {
          router.replace('/');
        }
      } catch (e) {
        console.error('Navigation check failed:', e);
      }
    };

    performNavigationCheck();
  }, [user, loading, segments, onboardingChecked]);

  useEffect(() => {
    const handleNotifClick = (event) => {
      try {
        const data = event?.notification?.additionalData || {};
        const refId = data.referenceId;
        const onModel = data.onModel;
        const type = data.type;
        if (refId && (onModel === 'Prescription' || type === 'PRESCRIPTION_VERIFIED')) {
          router.push(`/checkout/${refId}`);
        } else if (refId && (onModel === 'Order' || type === 'RESTOCK_ALERT' || type === 'ORDER_ARRIVED_AT_PARTNER_SHOP')) {
          router.push(`/track/${refId}`);
        } else if (type) {
          router.push('/notifications');
        }
      } catch (e) {
        console.error('Notification click routing failed:', e);
      }
    };

    OneSignal.Notifications.addEventListener('click', handleNotifClick);
    return () => {
      OneSignal.Notifications.removeEventListener('click', handleNotifClick);
    };
  }, [router]);

  if (loading || !onboardingChecked) {
    return (
      <View style={styles.loadingContainer}>
        <Image 
          source={require('../assets/LOGO.jpg')} 
          style={styles.loadingLogo} 
          resizeMode="contain" 
        />
        <ActivityIndicator size="large" color="#00bfa5" style={{ marginTop: 24 }} />
      </View>
    );
  }

  return (
    <>
      <Stack>
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ title: 'Login', headerShown: false }} />
        <Stack.Screen name="(auth)/signup" options={{ title: 'Sign Up', headerShown: false }} />
        <Stack.Screen 
          name="body-tests" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="leaderboard" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="doctors" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="p/[slug]" 
          options={{ 
            headerShown: true,
            headerStyle: { backgroundColor: 'white' },
            headerTitleStyle: { fontWeight: '800', color: '#1e293b' },
            headerTintColor: '#00bfa5'
          }} 
        />
        <Stack.Screen 
          name="my-subscriptions" 
          options={{ 
            title: 'My Subscriptions',
            headerStyle: { backgroundColor: 'white' },
            headerTitleStyle: { fontWeight: '800', color: '#1e293b' },
            headerTintColor: '#00bfa5'
          }} 
        />
        <Stack.Screen 
          name="my-referrals" 
          options={{ 
            title: 'My Referrals',
            headerStyle: { backgroundColor: 'white' },
            headerTitleStyle: { fontWeight: '800', color: '#1e293b' },
            headerTintColor: '#00bfa5'
          }} 
        />
        <Stack.Screen 
          name="profile" 
          options={{ 
            title: 'My Profile',
            headerStyle: { backgroundColor: 'white' },
            headerTitleStyle: { fontWeight: '800', color: '#1e293b' },
            headerTintColor: '#00bfa5'
          }} 
        />
        <Stack.Screen 
          name="contact" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="share-app" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="order-medicine" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="order-history" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="checkout/[id]" 
          options={{ 
            headerShown: false
          }} 
        />
        <Stack.Screen 
          name="track/[orderId]" 
          options={{ 
            headerShown: false
          }} 
        />
      </Stack>
      <UpdateModal
        isOpen={updateInfo.show}
        forceUpdate={updateInfo.forceUpdate}
        playStoreUrl={updateInfo.playStoreUrl}
        onClose={() => setUpdateInfo(prev => ({ ...prev, show: false }))}
      />
    </>
  );
}

// Initialize OneSignal outside the component tree to ensure it runs before any context/auth hooks
const oneSignalAppId = process.env.EXPO_PUBLIC_ONESIGNAL_APP_ID || '93331230-247c-47e7-9211-53b53d59332d';
OneSignal.Debug.setLogLevel(LogLevel.Verbose);
OneSignal.initialize(oneSignalAppId);

import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function RootLayout() {
  useEffect(() => {
    if (oneSignalAppId) {
      OneSignal.Notifications.requestPermission(true);
    }
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <LanguageProvider>
          <RootLayoutNav />
        </LanguageProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingLogo: {
    width: 240,
    height: 240,
  },
});
