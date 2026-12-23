import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Dimensions,
  TouchableOpacity,
  Animated,
  StatusBar,
  Image
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from '../src/context/LanguageContext';
import api from '../src/services/api';

const SLIDER_CACHE_KEY = 'home_sliders_cache_v1';
const CROWD_CACHE_KEY = 'home_crowdfunding_cache_v1';

const optimizeSliderUrl = (url) => {
  if (!url || typeof url !== 'string') return url;
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/') && !url.includes('/image/upload/w_')) {
    return url.replace('/image/upload/', '/image/upload/w_900,q_auto,f_auto/');
  }
  return url;
};

const { width, height } = Dimensions.get('window');

const SLIDES = [
  {
    id: '1',
    title: 'Get Better Medicines & Tests in Less Cost',
    subtitle: 'Trusted Healthcare at Affordable Prices',
    description: 'Our mission is to make quality healthcare services affordable and accessible, ensuring that everyone can benefit from better medicines and essential diagnostic tests.',
    image: require('../assets/medical_jar.jpg'),
    bgColor: '#00bfa5',
    accentColor: '#e6fffa',
  },
  {
    id: '2',
    title: 'Support Our Mission with Your Donation',
    subtitle: 'Your Small Donation Can Bring Big Hope.',
    description: 'Be a Part of Our Mission. Your contribution helps us provide affordable, high quality healthcare services to families in need.',
    image: require('../assets/WhatsApp Image 2026-07-11 at 6.02.34 PM.jpeg'),
    bgColor: '#00897b',
    accentColor: '#e0f2f1',
  },
  {
    id: '3',
    title: 'How to Donate',
    subtitle: '80G Tax Benefit Certificate',
    description: 'Go to "Donate Now" from the app main menu, enter the donation amount, and complete the payment securely. Once your donation is successful, you will instantly receive your Section 80G Tax Exemption Certificate.',
    icon: 'cash-sharp',
    bgColor: '#00695c',
    accentColor: '#e0f2f1',
  },
  {
    id: '4',
    title: 'How to Find Doctor Availability',
    subtitle: 'Sujangarh Government Hospital',
    description: 'On the app home screen, tap "Find Doctors in Sujangarh." Then select "Government Hospital" and choose the specialist category and preferred date to view doctors availability and schedules.',
    image: require('../assets/WhatsApp Image 2026-07-11 at 6.25.55 PM.jpeg'),
    bgColor: '#004d40',
    accentColor: '#e0f2f1',
  }
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [currentIndex, setCurrentIndex] = useState(0);
  const scrollX = useRef(new Animated.Value(0)).current;
  const slidesRef = useRef(null);

  // Silently preload Home hero slider & crowdfunding data + images during onboarding
  useEffect(() => {
    let mounted = true;
    const preloadHomeScrollers = async () => {
      try {
        const [sliderRes, crowdRes] = await Promise.all([
          api.get('/content/sliders').catch(() => null),
          api.get('/content/crowdfunding').catch(() => null),
        ]);
        if (!mounted) return;

        if (sliderRes?.data && Array.isArray(sliderRes.data)) {
          AsyncStorage.setItem(SLIDER_CACHE_KEY, JSON.stringify(sliderRes.data)).catch(() => {});
          sliderRes.data
            .filter(s => s.isVisible !== false && (s.type === 'image' || !s.type) && s.imageUrl)
            .forEach(s => {
              Image.prefetch(optimizeSliderUrl(s.imageUrl)).catch(() => {});
            });
        }

        if (crowdRes?.data && Array.isArray(crowdRes.data)) {
          AsyncStorage.setItem(CROWD_CACHE_KEY, JSON.stringify(crowdRes.data)).catch(() => {});
          crowdRes.data
            .filter(s => s.imageUrl)
            .forEach(s => {
              Image.prefetch(optimizeSliderUrl(s.imageUrl)).catch(() => {});
            });
        }
      } catch {
        // Silent background preload; ignore errors
      }
    };
    preloadHomeScrollers();
    return () => {
      mounted = false;
    };
  }, []);

  const viewableItemsChanged = useRef(({ viewableItems }) => {
    if (viewableItems && viewableItems.length > 0) {
      setCurrentIndex(viewableItems[0].index);
    }
  }).current;

  const viewConfig = useRef({ viewAreaCoveragePercentThreshold: 50 }).current;

  const handleNext = async () => {
    if (currentIndex < SLIDES.length - 1) {
      slidesRef.current.scrollToIndex({ index: currentIndex + 1 });
    } else {
      await completeOnboarding();
    }
  };

  const handleSkip = async () => {
    await completeOnboarding();
  };

  const completeOnboarding = async () => {
    try {
      await AsyncStorage.setItem('hasCompletedOnboarding', 'true');
      router.replace('/');
    } catch (err) {
      console.error('Error saving onboarding status:', err);
      router.replace('/');
    }
  };

  // Dynamically interpolate background color across slide index
  const backgroundColor = scrollX.interpolate({
    inputRange: SLIDES.map((_, i) => i * width),
    outputRange: SLIDES.map((slide) => slide.bgColor),
  });

  const renderItem = ({ item, index }) => {
    const inputRange = [
      (index - 1) * width,
      index * width,
      (index + 1) * width
    ];

    // Gorgeous entry scale-up animation for icons
    const scale = scrollX.interpolate({
      inputRange,
      outputRange: [0.6, 1.1, 0.6],
      extrapolate: 'clamp'
    });

    const translateY = scrollX.interpolate({
      inputRange,
      outputRange: [40, 0, -40],
      extrapolate: 'clamp'
    });

    const title = t(`onboarding.s${item.id}.title`);
    const subtitle = t(`onboarding.s${item.id}.subtitle`);
    const description = t(`onboarding.s${item.id}.description`);

    return (
      <View style={styles.slideContainer}>
        {/* Animated Feature Icon Box */}
        <Animated.View style={[
          styles.iconContainer,
          {
            backgroundColor: item.accentColor,
            transform: [{ scale }, { translateY }]
          }
        ]}>
          {item.image ? (
            <Image 
              source={item.image} 
              style={{ width: 200, height: 200, borderRadius: 100, backgroundColor: 'white' }} 
              resizeMode="contain"
            />
          ) : (
            <Ionicons name={item.icon} size={110} color={item.bgColor} />
          )}
        </Animated.View>

        {/* Slide Copy */}
        <View style={styles.textContainer}>
          <Text style={styles.subtitle}>{subtitle.toUpperCase()}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
        </View>
      </View>
    );
  };

  return (
    <Animated.View style={[styles.container, { backgroundColor }]}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {/* Skip Button */}
      <View style={styles.header}>
        {currentIndex < SLIDES.length - 1 && (
          <TouchableOpacity onPress={handleSkip} activeOpacity={0.7}>
            <Text style={styles.skipText}>{t('onboarding.skip')}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Main FlatList Slides */}
      <FlatList
        data={SLIDES}
        renderItem={renderItem}
        horizontal
        showsHorizontalScrollIndicator={false}
        pagingEnabled
        bounces={false}
        keyExtractor={(item) => item.id}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: false }
        )}
        scrollEventThrottle={32}
        onViewableItemsChanged={viewableItemsChanged}
        viewabilityConfig={viewConfig}
        ref={slidesRef}
      />

      {/* Pagination & CTA Footer */}
      <View style={styles.footer}>
        {/* Animated Progress Indicators */}
        <View style={styles.indicatorContainer}>
          {SLIDES.map((_, i) => {
            const inputRange = [(i - 1) * width, i * width, (i + 1) * width];

            // Expand width dynamically for the selected slide indicator dot
            const dotWidth = scrollX.interpolate({
              inputRange,
              outputRange: [8, 24, 8],
              extrapolate: 'clamp'
            });

            // Fade opacity for unselected indicator dots
            const opacity = scrollX.interpolate({
              inputRange,
              outputRange: [0.4, 1, 0.4],
              extrapolate: 'clamp'
            });

            return (
              <Animated.View
                key={i}
                style={[styles.indicatorDot, { width: dotWidth, opacity }]}
              />
            );
          })}
        </View>

        {/* Primary Action Button */}
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleNext}
          activeOpacity={0.8}
        >
          <Text style={styles.primaryBtnText}>
            {currentIndex === SLIDES.length - 1 ? t('onboarding.getStarted') : t('onboarding.next')}
          </Text>
          <Ionicons
            name={currentIndex === SLIDES.length - 1 ? "checkmark-circle" : "arrow-forward"}
            size={20}
            color="#00695c"
          />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    height: 100,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingHorizontal: 24,
    zIndex: 10,
  },
  skipText: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 16,
    fontWeight: '700',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  slideContainer: {
    width,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  iconContainer: {
    width: 200,
    height: 200,
    borderRadius: 100,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 15,
    elevation: 8,
    marginBottom: 48,
  },
  textContainer: {
    alignItems: 'center',
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    marginBottom: 8,
    textAlign: 'center',
  },
  title: {
    color: 'white',
    fontSize: 32,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 16,
    textShadowColor: 'rgba(0,0,0,0.1)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  description: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'center',
    fontWeight: '500',
    paddingHorizontal: 16,
  },
  footer: {
    paddingHorizontal: 32,
    paddingBottom: 60,
    gap: 32,
  },
  indicatorContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  indicatorDot: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'white',
  },
  primaryBtn: {
    backgroundColor: 'white',
    height: 56,
    borderRadius: 28,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 5,
  },
  primaryBtnText: {
    color: '#00695c',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.5,
  }
});
