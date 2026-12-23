import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  Dimensions,
  Linking,
  ActivityIndicator,
  Modal,
  Share,
  Clipboard,
  Alert
} from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTranslation } from '../../src/context/LanguageContext';
import api from '../../src/services/api';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import DoctorSvg from '../../src/components/DoctorSvg';
import CapsuleSvg from '../../src/components/CapsuleSvg';
import XRaySvg from '../../src/components/XRaySvg';
import { isPartnerRole, isDeliveryRole, isDoctorRole, isPackerRole } from '../../src/utils/roleHelper';

const { width } = Dimensions.get('window');

const optimizeSliderUrl = (url) => {
  if (!url || typeof url !== 'string') return url;
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/') && !url.includes('/image/upload/w_')) {
    return url.replace('/image/upload/', '/image/upload/w_900,q_auto,f_auto/');
  }
  return url;
};

const SLIDER_CACHE_KEY = 'home_sliders_cache_v1';
const CROWD_CACHE_KEY = 'home_crowdfunding_cache_v1';

const FAQItem = ({ question, answer, ctaLabel, ctaIcon = 'heart', onCtaPress, children }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View style={styles.faqItem}>
      <TouchableOpacity
        style={styles.faqHeader}
        onPress={() => setIsOpen(!isOpen)}
        activeOpacity={0.7}
      >
        <Text style={styles.faqQuestion}>{question}</Text>
        <Ionicons
          name={isOpen ? "chevron-up" : "chevron-down"}
          size={20}
          color="#1e293b"
        />
      </TouchableOpacity>
      {isOpen && (
        <View style={styles.faqAnswerContainer}>
          <Text style={styles.faqAnswer}>{answer}</Text>
          {children}
          {ctaLabel && onCtaPress ? (
            <TouchableOpacity
              onPress={onCtaPress}
              activeOpacity={0.85}
              style={{
                marginTop: 10,
                backgroundColor: '#0f766e',
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                alignSelf: 'flex-start'
              }}
            >
              <Ionicons name={ctaIcon} size={16} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>{ctaLabel}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </View>
  );
};

const LandingScreen = () => {
  const { t, locale } = useTranslation();
  const { user } = useAuth();
  const router = useRouter();
  const [visuals, setVisuals] = useState([]);
  const [textSlides, setTextSlides] = useState([]);
  const [crowdfunding, setCrowdfunding] = useState([]);
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentVisualIndex, setCurrentVisualIndex] = useState(0);
  const [currentTextIndex, setCurrentTextIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);

  const applySliders = (allSlidersRaw = []) => {
    const allSliders = (allSlidersRaw || []).filter(s => s.isVisible !== false);
    const images = allSliders
      .filter(s => s.type === 'image' || !s.type)
      .sort((a, b) => a.order - b.order)
      .map(s => ({ ...s, imageUrl: optimizeSliderUrl(s.imageUrl) }));
    const texts = allSliders.filter(s => s.type === 'text').sort((a, b) => a.order - b.order);

    setVisuals(images);
    setTextSlides(texts.length > 0 ? texts : images);
    images.forEach((s) => {
      if (s.imageUrl) Image.prefetch(s.imageUrl).catch(() => {});
    });
  };

  const applyCrowdfunding = (listRaw = []) => {
    const list = (Array.isArray(listRaw) ? listRaw : []).map((s) => ({
      ...s,
      imageUrl: optimizeSliderUrl(s.imageUrl)
    }));
    setCrowdfunding(list);
    list.forEach((s) => {
      if (s.imageUrl) Image.prefetch(s.imageUrl).catch(() => {});
    });
  };

  useEffect(() => {
    AsyncStorage.getItem(SLIDER_CACHE_KEY)
      .then((cached) => {
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            applySliders(parsed);
            setLoading(false);
          }
        }
      })
      .catch(() => {});
    AsyncStorage.getItem(CROWD_CACHE_KEY)
      .then((cached) => {
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            applyCrowdfunding(parsed);
          }
        }
      })
      .catch(() => {});
  }, []);

  const fetchData = async () => {
    try {
      const slidersPromise = api.get('/content/sliders').then((sliderRes) => {
        const raw = Array.isArray(sliderRes.data) ? sliderRes.data : [];
        applySliders(raw);
        setLoading(false);
        AsyncStorage.setItem(SLIDER_CACHE_KEY, JSON.stringify(raw)).catch(() => {});
      });

      const othersPromise = Promise.all([
        api.get('/content/crowdfunding').then(r => {
          const raw = Array.isArray(r.data) ? r.data : [];
          applyCrowdfunding(raw);
          AsyncStorage.setItem(CROWD_CACHE_KEY, JSON.stringify(raw)).catch(() => {});
        }).catch(() => {}),
        api.get('/content/faqs').then(r => setFaqs((r.data || []).filter(f => f.isVisible !== false))).catch(() => {})
      ]);

      await Promise.all([slidersPromise, othersPromise]);
    } catch (error) {
      console.error("Failed to fetch home content", error);
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      fetchData();
    }, [])
  );

  // Auto-rotation logic
  useEffect(() => {
    if (visuals.length > 1 && !isPaused) {
      const interval = setInterval(() => {
        setCurrentVisualIndex((prev) => (prev + 1) % visuals.length);
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [visuals.length, isPaused]);

  useEffect(() => {
    if (textSlides.length > 1 && !isPaused) {
      const interval = setInterval(() => {
        setCurrentTextIndex((prev) => (prev + 1) % textSlides.length);
      }, 6000);
      return () => clearInterval(interval);
    }
  }, [textSlides.length, isPaused]);

  const handleDonate = () => {
    router.push({ pathname: '/(tabs)/donate', params: { mode: 'monthly' } });
  };

  const handleJoin = () => {
    if (user) {
      router.push('/profile');
    } else {
      router.push('/signup');
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#00bfa5" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Premium Hero Slider Section */}
        <View style={styles.heroSection}>
          {/* App-like Hero Slider */}
          <View
            style={styles.heroSliderWrapper}
            onTouchStart={() => setIsPaused(true)}
            onTouchEnd={() => setIsPaused(false)}
            onTouchCancel={() => setIsPaused(false)}
          >
            <View style={styles.heroDialContainer}>
              {visuals.map((slide, index) => {
                const len = visuals.length;
                const isCenter = index === currentVisualIndex;
                const isLeft = index === (currentVisualIndex - 1 + len) % len;
                const isRight = index === (currentVisualIndex + 1) % len;

                let position = 'hidden';
                if (isCenter) position = 'center';
                else if (isLeft) position = 'left';
                else if (isRight) position = 'right';

                if (position === 'hidden') return null;

                return (
                  <View
                    key={`hero-img-${slide._id || ''}-${index}`}
                    style={[
                      styles.heroCard,
                      position === 'center' && styles.heroCardCenter,
                      position === 'left' && styles.heroCardLeft,
                      position === 'right' && styles.heroCardRight,
                    ]}
                  >
                    <Image source={{ uri: slide.imageUrl }} style={styles.heroCardImage} resizeMode="contain" />
                  </View>
                );
              })}
            </View>

            {/* Pagination Indicators */}
            <View style={styles.paginationContainer}>
              {visuals.map((_, index) => (
                <View
                  key={`dot-${index}`}
                  style={[
                    styles.paginationDot,
                    index === currentVisualIndex && styles.paginationDotActive
                  ]}
                />
              ))}
            </View>
          </View>

          {/* Hero Content */}
          <View style={styles.heroContent}>
            {textSlides[currentTextIndex] && (
              <View key={`hero-txt-${textSlides[currentTextIndex]._id || ''}-${currentTextIndex}`}>
                <TouchableOpacity
                  style={styles.heroCta}
                  onPress={() => {
                    const link = textSlides[currentTextIndex].ctaLink || '';
                    if (!link || link === '/donate' || link.endsWith('/donate')) {
                      router.push({ pathname: '/(tabs)/donate', params: { mode: 'monthly' } });
                    } else if (link === '/events' || link.endsWith('/events')) {
                      router.push('/events');
                    } else if (link.startsWith('/p/')) {
                      router.push(link);
                    } else {
                      let webLink = link;
                      if (link.startsWith('/')) {
                        webLink = `https://thedharmarth.com${link}`;
                      } else if (!link.startsWith('http')) {
                        webLink = `https://thedharmarth.com/${link}`;
                      }
                      Linking.openURL(webLink).catch(err => console.log('Failed to open link:', err));
                    }
                  }}
                >
                  <Text style={styles.heroCtaText}>
                    {locale === 'hi' ? (textSlides[currentTextIndex].ctaText_hi || 'अभी दान करें') : (textSlides[currentTextIndex].ctaText || 'Donate Now')}
                  </Text>
                  <Ionicons name="arrow-forward" size={20} color="white" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        {/* Welcome Section
        <View style={styles.welcomeSection}>
          <Text style={styles.welcomeTitle}>
            {t('home.feedChild')}
          </Text>
          <View style={styles.welcomeUnderline} />
        </View>
        */}

        {/* Quick Links Grid */}
        <View style={styles.quickLinksContainer}>
          <View style={styles.quickLinksRow}>
            <TouchableOpacity
              style={[styles.quickLinkBtn, { backgroundColor: '#f09953' }]}
              onPress={() => router.push('/doctors')}
            >
              <Text style={styles.quickLinkText}>{locale === 'hi' ? 'सुजानगढ़ के\nडॉक्टर खोजें' : 'Find Doctors\nof Sujangarh'}</Text>
              <DoctorSvg size={38} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickLinkBtn, { backgroundColor: '#af8fbe' }]}
              onPress={() => router.push('/p/join-and-earn')}
            >
              <Text style={styles.quickLinkText}>{locale === 'hi' ? 'अभी जुड़ें' : 'Join Now'}</Text>
              <Ionicons name="people" size={38} color="white" />
            </TouchableOpacity>


          </View>

          <View style={styles.quickLinksRow}>
            <TouchableOpacity
              style={[styles.quickLinkBtn, { backgroundColor: '#7bc4a3' }]}
              onPress={() => setCategoryModalVisible(true)}
            >
              <Text style={styles.quickLinkText}>{locale === 'hi' ? 'खून की\nजांच' : 'Blood\nTests'}</Text>
              <Ionicons name="flask" size={38} color="white" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.quickLinkBtn, { backgroundColor: '#47b7d3ff' }]}
              onPress={() => router.push('/order-medicine')}
            >
              <Text style={styles.quickLinkText}>
                {locale === 'hi' ? 'ऑनलाइन\nदवा ऑर्डर करें' : 'Order Online\nMedicine'}
              </Text>
              <CapsuleSvg size={42} />
            </TouchableOpacity>
          </View>

          <View style={styles.quickLinksRow}>
            <TouchableOpacity
              style={[
                styles.quickLinkBtn,
                {
                  backgroundColor: '#d1b485',
                  height: 65,
                  paddingHorizontal: 20,
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: 14,
                }
              ]}
              onPress={() => {
                if (!user) {
                  router.push('/login');
                } else {
                  router.push('/share-earn');
                }
              }}
            >
              <Text
                style={[
                  styles.quickLinkText,
                  {
                    fontSize: 18,
                    lineHeight: 26,
                    flex: 0,
                    paddingTop: 2,
                    paddingBottom: 2,
                  }
                ]}
              >
                {locale === 'hi' ? 'शेयर करें ' : 'Share '}
              </Text>
              <Ionicons name="share-social" size={30} color="white" />
            </TouchableOpacity>
          </View>

          {(isPartnerRole(user) || isDeliveryRole(user) || isDoctorRole(user) || isPackerRole(user)) && (
            <View style={styles.quickLinksRow}>
              {isPartnerRole(user) && (
                <TouchableOpacity
                  style={[styles.quickLinkBtn, { backgroundColor: '#059669' }]}
                  onPress={() => router.push('/partner-shop')}
                >
                  <Text style={styles.quickLinkText}>
                    {locale === 'hi' ? 'पार्टनर दुकान\nकंसोल' : 'Village Partner\nConsole'}
                  </Text>
                  <Ionicons name="storefront" size={34} color="white" />
                </TouchableOpacity>
              )}
              {isDeliveryRole(user) && (
                <TouchableOpacity
                  style={[styles.quickLinkBtn, { backgroundColor: '#2563eb' }]}
                  onPress={() => router.push('/delivery-boy')}
                >
                  <Text style={styles.quickLinkText}>
                    {locale === 'hi' ? 'डिलीवरी बॉय\nपोर्टल' : 'Delivery Boy\nPortal'}
                  </Text>
                  <Ionicons name="bicycle" size={34} color="white" />
                </TouchableOpacity>
              )}
              {isDoctorRole(user) && (
                <TouchableOpacity
                  style={[styles.quickLinkBtn, { backgroundColor: '#0284c7' }]}
                  onPress={() => router.push('/doctor-consultations')}
                >
                  <Text style={styles.quickLinkText}>
                    {locale === 'hi' ? 'डॉक्टर H1\nस्वीकृति' : 'Doctor H1\nApprovals'}
                  </Text>
                  <Ionicons name="medkit" size={34} color="white" />
                </TouchableOpacity>
              )}
              {isPackerRole(user) && (
                <TouchableOpacity
                  style={[styles.quickLinkBtn, { backgroundColor: '#7c3aed' }]}
                  onPress={() => router.push('/packer-dashboard')}
                >
                  <Text style={styles.quickLinkText}>
                    {locale === 'hi' ? 'मेडिसिन पैकिंग\nस्टेशन' : 'Medicine Packer\nStation'}
                  </Text>
                  <Ionicons name="cube" size={34} color="white" />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        {textSlides[currentTextIndex] && (
          <View style={styles.heroContent}>
            {/* 
            <Text style={styles.heroTitle}>
              {locale === 'hi' && textSlides[currentTextIndex].title_hi ? textSlides[currentTextIndex].title_hi : textSlides[currentTextIndex].title}
            </Text>
            */}

            {/* 
            <View style={styles.impactStats}>
              <View style={styles.impactItem}>
                <Text style={styles.impactNumber}>
                  {locale === 'hi'
                    ? (textSlides[currentTextIndex].stat1Number_hi || textSlides[currentTextIndex].stat1Number || "0%")
                    : (textSlides[currentTextIndex].stat1Number || "0%")}
                </Text>
                <Text style={styles.impactLabel}>
                  {locale === 'hi'
                    ? (textSlides[currentTextIndex].stat1Label_hi || textSlides[currentTextIndex].stat1Label || t('home.platformFee'))
                    : (textSlides[currentTextIndex].stat1Label || t('home.platformFee'))}
                </Text>
              </View>
              <View style={styles.impactDivider} />
              <View style={styles.impactItem}>
                <Text style={styles.impactNumber}>
                  {locale === 'hi'
                    ? (textSlides[currentTextIndex].stat2Number_hi || textSlides[currentTextIndex].stat2Number || "72 लाख+")
                    : (textSlides[currentTextIndex].stat2Number || "72 Lakh+")}
                </Text>
                <Text style={styles.impactLabel}>
                  {locale === 'hi'
                    ? (textSlides[currentTextIndex].stat2Label_hi || textSlides[currentTextIndex].stat2Label || t('home.contributors'))
                    : (textSlides[currentTextIndex].stat2Label || t('home.contributors'))}
                </Text>
              </View>
            </View>
            */}
          </View>
        )}

        {/* Crowdfunding Sections */}
        {crowdfunding.map((section, index) => (
          <View key={`crowd-${section._id || ''}-${index}`} style={[styles.crowdSection, index % 2 !== 0 && styles.crowdSectionAlt]}>
            <Image source={{ uri: section.imageUrl }} style={styles.crowdImage} />
            <View style={styles.crowdContent}>
              <Text style={styles.crowdTitle}>
                {locale === 'hi' && section.title_hi ? section.title_hi : section.title}
              </Text>
              <Text style={styles.crowdText}>
                {locale === 'hi' && section.text_hi ? section.text_hi.replace(/<[^>]*>?/gm, '') : section.text.replace(/<[^>]*>?/gm, '')}
              </Text>
            </View>
          </View>
        ))}

        {/* Why Us Section */}
        <View style={styles.whyUsSection}>
          <Text style={styles.sectionHeading}>{t('home.whyChooseUs')}</Text>
          <View style={styles.whyUsGrid}>
            {[
              { icon: 'trophy-outline', text: locale === 'hi' ? 'कम खर्च में बेहतर दवा और जांच' : 'Better Medicines and Tests at Lower Costs' },
              { icon: 'people-outline', text: locale === 'hi' ? 'उद्देश्य केवल सेवा' : 'Objective Only Service' },
              { icon: 'medical-outline', text: locale === 'hi' ? 'सर्वसमाज द्वारा संचालित' : 'Run by the Community Service Men' },
              { icon: 'card-outline', text: locale === 'hi' ? 'दान 80G आयकर मुक्त' : 'Tax Exemption  80G' }
            ].map((item, i) => (
              <View key={`why-${i}`} style={styles.whyUsItem}>
                <View style={styles.whyUsIcon}>
                  <Ionicons name={item.icon} size={32} color="#00bfa5" />
                </View>
                <Text style={styles.whyUsText}>{item.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Monthly Giving Section
        <View style={styles.monthlyGivingSection}>
          <Image
            source={{ uri: 'https://thedharmarth.com/assets/happy_kids_illustration-sgLu09hg.png' }}
            style={styles.monthlyGivingImg}
            resizeMode="cover"
          />
          <View style={styles.monthlyGivingContent}>
            <Text style={styles.monthlyGivingTitle}>{t('home.giftSmiles')}</Text>
            <Text style={styles.monthlyGivingText}>
              <Text style={styles.monthlyHighlight}>{locale === 'hi' ? '6,619 जीवन' : '6,619 Lives'}</Text> {t('home.savedText')} <Text style={styles.monthlyHighlight}>{locale === 'hi' ? '4,21,908 योगदानकर्ताओं' : '4,21,908 Contributors'}</Text>. {t('home.saveCountless')}
            </Text>
            <TouchableOpacity
              style={styles.monthlyGivingBtn}
              onPress={() => router.push('/p/join-and-earn')}
            >
              <Text style={styles.monthlyGivingBtnText}>{t('home.joinEarnMonthly')}</Text>
              <Ionicons name="arrow-forward" size={18} color="white" />
            </TouchableOpacity>
          </View>
        </View>
        */}

        {/* FAQ Section */}
        <View style={styles.faqSection}>
          <Text style={styles.sectionHeading}>{t('home.faqTitle')}</Text>
          {faqs.map((faq, index) => (
            <FAQItem
              key={faq._id || index}
              question={locale === 'hi' && faq.question_hi ? faq.question_hi : faq.question}
              answer={locale === 'hi' && faq.answer_hi ? faq.answer_hi : faq.answer}
            />
          ))}
          <FAQItem
            key="fixed-one-time-donation-faq"
            question={locale === 'hi' ? 'क्या आप एक बार (One-Time) दान करना चाहते हैं?' : 'Do you want to donate one time?'}
            answer={
              locale === 'hi'
                ? 'यदि आप मासिक सदस्यता के बजाय केवल एक बार दान करना चाहते हैं, तो नीचे दिए गए बटन पर क्लिक करें।'
                : 'If you prefer to make a single one-time contribution instead of a monthly plan, tap the button below.'
            }
            ctaLabel={locale === 'hi' ? 'एक बार दान करें (One-Time)' : 'Donate One-Time'}
            onCtaPress={() => router.push({ pathname: '/(tabs)/donate', params: { mode: 'one-time' } })}
          />
          {(() => {
            const referralCode = user?.referralCode || user?.mobile || '';
            const oneTimeShareUrl = referralCode
              ? `https://thedharmarth.com/donate-one-time?ref=${referralCode}`
              : 'https://thedharmarth.com/donate-one-time';
            const oneTimeQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(oneTimeShareUrl)}`;
            const handleCopyOneTimeLink = () => {
              Clipboard.setString(oneTimeShareUrl);
              Alert.alert(
                locale === 'hi' ? 'कॉपी हो गया' : 'Copied',
                locale === 'hi' ? 'एक बार दान का लिंक क्लिपबोर्ड पर कॉपी हो गया है!' : 'One-time donation link copied to clipboard!'
              );
            };
            const handleShareOneTimeLink = async () => {
              try {
                const msg = locale === 'hi'
                  ? `द धर्मार्थ मेडिकल फाउंडेशन में एक बार (One-Time) दान करके इस नेक काम से जुड़ें: ${oneTimeShareUrl}`
                  : `Support The Dharmarth Medical Foundation with a one-time donation using this link: ${oneTimeShareUrl}`;
                await Share.share({
                  title: locale === 'hi' ? 'एक बार दान लिंक साझा करें' : 'Share One-Time Donation Link',
                  message: msg,
                  url: oneTimeShareUrl,
                });
              } catch (err) {
                console.error(err);
              }
            };
            const handleDownloadOneTimeQr = async () => {
              if (!user) {
                Alert.alert(
                  locale === 'hi' ? 'त्रुटि' : 'Error',
                  locale === 'hi' ? 'कृपया अपना क्यूआर कोड डाउनलोड करने के लिए लॉगिन करें' : 'Please login to download your QR code'
                );
                return;
              }
              try {
                Alert.alert(
                  locale === 'hi' ? 'डाउनलोड हो रहा है' : 'Downloading',
                  locale === 'hi' ? 'कृपया प्रतीक्षा करें, क्यूआर कोड डाउनलोड हो रहा है...' : 'Please wait while the QR Code is downloading...'
                );
                const localUri = FileSystem.cacheDirectory + `onetime_referral_qr_${referralCode}.png`;
                const downloadRes = await FileSystem.downloadAsync(oneTimeQrUrl, localUri);
                if (downloadRes.status === 200) {
                  if (await Sharing.isAvailableAsync()) {
                    await Sharing.shareAsync(downloadRes.uri, {
                      mimeType: 'image/png',
                      dialogTitle: locale === 'hi' ? 'क्यूआर कोड सहेजें या साझा करें' : 'Save or Share QR Code',
                      UTI: 'public.png'
                    });
                  } else {
                    Alert.alert(
                      locale === 'hi' ? 'सफलता' : 'Success',
                      locale === 'hi' ? 'क्यूआर कोड सफलतापूर्वक डाउनलोड हो गया!' : 'QR Code downloaded successfully!'
                    );
                  }
                } else {
                  Alert.alert(locale === 'hi' ? 'त्रुटि' : 'Error', `Failed to download QR Code. Status: ${downloadRes.status}`);
                }
              } catch (error) {
                console.error('Download Error:', error);
                Alert.alert(locale === 'hi' ? 'त्रुटि' : 'Error', `Failed to download: ${error.message || 'Unknown error'}`);
              }
            };
            return (
              <FAQItem
                key="fixed-share-one-time-link-faq"
                question={
                  locale === 'hi'
                    ? 'क्या आप अपने दोस्तों के साथ एक बार (One-Time) दान का लिंक साझा करना चाहते हैं?'
                    : 'Do you want to share one time donation link to your friends?'
                }
                answer={
                  locale === 'hi'
                    ? 'नीचे दिए गए लिंक को कॉपी करें, अपने दोस्तों के साथ सीधे साझा करें, या इसका QR कोड डाउनलोड करें।'
                    : 'Copy the one-time donation link below, share it directly with your friends, or download its QR code.'
                }
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: '#f8fafc',
                    borderWidth: 1,
                    borderColor: '#e2e8f0',
                    borderRadius: 12,
                    paddingLeft: 12,
                    paddingRight: 6,
                    paddingVertical: 6,
                    marginTop: 10,
                  }}
                >
                  <Text
                    style={{ flex: 1, fontSize: 12, color: '#334155', fontWeight: '600' }}
                    numberOfLines={1}
                  >
                    {oneTimeShareUrl}
                  </Text>
                  <TouchableOpacity
                    onPress={handleCopyOneTimeLink}
                    style={{ padding: 8 }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="copy-outline" size={20} color="#00bfa5" />
                  </TouchableOpacity>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={handleShareOneTimeLink}
                    activeOpacity={0.85}
                    style={{
                      backgroundColor: '#0f766e',
                      paddingVertical: 10,
                      paddingHorizontal: 14,
                      borderRadius: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <Ionicons name="share-social-outline" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                      {locale === 'hi' ? 'लिंक साझा करें' : 'Share Link'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleDownloadOneTimeQr}
                    activeOpacity={0.85}
                    style={{
                      backgroundColor: '#6366f1',
                      paddingVertical: 10,
                      paddingHorizontal: 14,
                      borderRadius: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <Ionicons name="qr-code-outline" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                      {locale === 'hi' ? 'QR डाउनलोड करें' : 'Download QR'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </FAQItem>
            );
          })()}
        </View>

      </ScrollView>

      {/* Categories Selection Modal */}
      <Modal
        visible={categoryModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setCategoryModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {locale === 'hi' ? 'जांच कैटेगरी चुनें' : 'Select Test Category'}
              </Text>
              <TouchableOpacity onPress={() => setCategoryModalVisible(false)}>
                <Ionicons name="close" size={24} color="#64748b" />
              </TouchableOpacity>
            </View>

            <View style={styles.modalGrid}>
              <View style={styles.modalRow}>
                <TouchableOpacity
                  style={[styles.modalGridBtn, { flex: 1 }]}
                  onPress={() => {
                    setCategoryModalVisible(false);
                    router.push({ pathname: '/body-tests', params: { initialCategory: 'BLOOD TESTS' } });
                  }}
                >
                  <Ionicons name="flask-outline" size={28} color="#00bfa5" style={{ marginBottom: 6 }} />
                  <Text style={styles.modalGridBtnText} numberOfLines={3}>
                    {locale === 'hi' ? 'खून और पेशाब की जांच' : 'Blood & Urine Test'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalGridBtn, { flex: 1 }]}
                  onPress={() => {
                    setCategoryModalVisible(false);
                    router.push({ pathname: '/body-tests', params: { initialCategory: 'RADIOLOGY' } });
                  }}
                >
                  <XRaySvg size={38} style={{ marginBottom: 6 }} />
                  <Text style={styles.modalGridBtnText} numberOfLines={3}>
                    {locale === 'hi' ? 'एक्स-रे और ईसीजी' : 'X-Ray & ECG'}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.modalRow}>
                <TouchableOpacity
                  style={[styles.modalGridBtn, { flex: 1 }]}
                  onPress={() => {
                    setCategoryModalVisible(false);
                    router.push({ pathname: '/body-tests', params: { initialCategory: 'FULL BODY TESTS' } });
                  }}
                >
                  <Ionicons name="body-outline" size={28} color="#00bfa5" style={{ marginBottom: 6 }} />
                  <Text style={styles.modalGridBtnText} numberOfLines={3}>
                    {locale === 'hi' ? 'फुल बॉडी चेकअप' : 'Full Body Checkup'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalGridBtn, { flex: 1 }]}
                  onPress={() => {
                    setCategoryModalVisible(false);
                    router.push({ pathname: '/body-tests', params: { initialCategory: 'All' } });
                  }}
                >
                  <Ionicons name="apps-outline" size={28} color="#00bfa5" style={{ marginBottom: 6 }} />
                  <Text style={styles.modalGridBtnText} numberOfLines={3}>
                    {locale === 'hi' ? 'सभी जांच' : 'All Tests'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'white',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Hero Section
  heroSection: {
    paddingTop: 16,
    backgroundColor: '#E0F7FA', // Light teal background
    paddingBottom: 20,
  },
  heroSliderWrapper: {
    marginBottom: 8,
    marginTop: 10,
  },
  heroDialContainer: {
    height: Math.min(220, Math.round(width * 0.88 * 0.66)),
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 20,
  },
  heroCard: {
    position: 'absolute',
    width: width * 0.88,
    height: Math.min(220, Math.round(width * 0.88 * 0.66)),
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#fff',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  heroCardImage: {
    width: '100%',
    height: '100%',
  },
  heroCardCenter: {
    zIndex: 10,
    transform: [{ scale: 1 }],
    opacity: 1,
  },
  heroCardLeft: {
    zIndex: 5,
    transform: [
      { translateX: -width * 0.78 },
      { scale: 0.9 }
    ],
    opacity: 0.6,
  },
  heroCardRight: {
    zIndex: 5,
    transform: [
      { translateX: width * 0.78 },
      { scale: 0.9 }
    ],
    opacity: 0.6,
  },
  paginationContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  paginationDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 191, 165, 0.3)',
  },
  paginationDotActive: {
    width: 24,
    backgroundColor: '#00bfa5',
  },
  heroContent: {
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  heroTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#0f172a',
    textAlign: 'center',
    lineHeight: 36,
    marginBottom: 24,
  },
  heroDescription: {
    fontSize: 16,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 24,
    marginTop: 8,
    marginBottom: 32,
  },
  heroCta: {
    backgroundColor: '#f30808ff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    paddingVertical: 18,
    borderRadius: 35,
    gap: 12,
    elevation: 8,
    shadowColor: '#f30808ff',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
  },
  heroCtaText: {
    color: 'white',
    fontWeight: '900',
    fontSize: 18,
  },
  impactStats: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.8)',
    borderRadius: 20,
    padding: 20,
    width: '100%',
    borderWidth: 1,
    borderColor: 'rgba(0,191,165,0.2)',
  },
  impactItem: {
    flex: 1,
    alignItems: 'center',
  },
  impactNumber: {
    fontSize: 24,
    fontWeight: '900',
    color: '#00bfa5',
  },
  impactLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#00bfa5',
    marginTop: 4,
  },
  impactDivider: {
    width: 1,
    backgroundColor: 'rgba(0,191,165,0.1)',
  },

  // Welcome Section
  welcomeSection: {
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 20,
    alignItems: 'center',
    backgroundColor: 'white',
  },
  welcomeTitle: {
    fontSize: 30,
    fontWeight: '900',
    color: '#0f172a',
    textAlign: 'center',
    lineHeight: 38,
    marginBottom: 16,
  },
  welcomeUnderline: {
    width: 60,
    height: 5,
    backgroundColor: '#00bfa5',
    borderRadius: 5,
  },

  // Quick Links Grid
  quickLinksContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 30,
    backgroundColor: 'white',
    gap: 12,
  },
  quickLinksRow: {
    flexDirection: 'row',
    gap: 12,
  },
  quickLinkBtn: {
    flex: 1,
    height: 95,
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
  },
  quickLinkText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
    flex: 1,
    marginRight: 6,
  },

  // Crowdfunding Sections
  crowdSection: {
    padding: 24,
    backgroundColor: 'white',
  },
  crowdSectionAlt: {
    backgroundColor: '#f1f5f9',
  },
  crowdImage: {
    width: '100%',
    height: 250,
    borderRadius: 20,
    marginBottom: 24,
  },
  crowdContent: {
    flex: 1,
  },
  crowdTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1e293b',
    marginBottom: 12,
  },
  crowdText: {
    fontSize: 16,
    color: '#475569',
    lineHeight: 26,
  },

  // Why Us
  whyUsSection: {
    padding: 32,
    backgroundColor: 'white',
  },
  sectionHeading: {
    fontSize: 24,
    fontWeight: '900',
    color: '#1e293b',
    marginBottom: 24,
    textAlign: 'center',
  },
  // FAQ Section
  faqSection: {
    padding: 24,
    backgroundColor: '#f8fafc',
  },
  faqItem: {
    backgroundColor: 'white',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  faqHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  faqQuestion: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1e293b',
    flex: 1,
    marginRight: 10,
  },
  faqAnswerContainer: {
    padding: 16,
    paddingTop: 0,
    borderTopWidth: 0,
  },
  faqAnswer: {
    fontSize: 14,
    color: '#64748b',
    lineHeight: 22,
  },
  whyUsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  whyUsItem: {
    width: (width - 64 - 16) / 2,
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  whyUsIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'white',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  whyUsText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
  },

  // Monthly Giving Section
  monthlyGivingSection: {
    margin: 20,
    backgroundColor: 'white',
    borderRadius: 24,
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  monthlyGivingImg: {
    width: '100%',
    height: 180,
  },
  monthlyGivingContent: {
    padding: 24,
    alignItems: 'center',
  },
  monthlyGivingTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#0f172a',
    marginBottom: 12,
    textAlign: 'center',
  },
  monthlyGivingText: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  monthlyHighlight: {
    color: '#00bfa5',
    fontWeight: '800',
  },
  monthlyGivingBtn: {
    backgroundColor: '#00bfa5',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 30,
    gap: 10,
  },
  monthlyGivingBtnText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '800',
  },
  // Detailed Footer
  footerDetailed: {
    padding: 32,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  footerBrand: {
    marginBottom: 32,
  },
  footerBrandName: {
    fontSize: 24,
    fontWeight: '900',
    color: '#1e293b',
    marginBottom: 16,
  },
  socialRow: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 20,
  },
  contactInfo: {
    gap: 4,
  },
  contactText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '600',
  },
  footerLinksGrid: {
    flexDirection: 'row',
    gap: 40,
    marginBottom: 40,
  },
  footerCol: {
    flex: 1,
  },
  footerColTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1e293b',
    marginBottom: 16,
  },
  footerLink: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 12,
    fontWeight: '500',
  },
  footerBottom: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 32,
    alignItems: 'center',
  },
  paymentIcons: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  paymentTag: {
    fontSize: 10,
    fontWeight: '900',
    color: '#94a3b8',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 4,
  },
  copyrightText: {
    fontSize: 11,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 18,
  },
  // Category Selection Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 24,
    width: '100%',
    maxWidth: 400,
    padding: 20,
    elevation: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0f172a',
  },
  modalGrid: {
    gap: 10,
  },
  modalRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modalGridBtn: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalGridBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    textAlign: 'center',
    marginTop: 4,
  },
});

export default LandingScreen;
