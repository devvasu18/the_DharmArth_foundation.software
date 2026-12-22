import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Alert,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  findNodeHandle
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import LocationModal from '../../src/components/LocationModal';
import { Stack, useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../src/context/AuthContext';
import { useTranslation } from '../../src/context/LanguageContext';
import api from '../../src/services/api';
import { useLocationFlow } from '../../src/hooks/useLocationFlow';
import { validatePAN, validateAadhaar } from '../../src/utils/validators';
import RazorpayCheckout from 'react-native-razorpay';
import DonationExitModal from '../../src/components/DonationExitModal';
import { Modal } from 'react-native';
import axios from 'axios';

export default function DonateScreen() {
  const { t, locale } = useTranslation();
  const { user: authUser } = useAuth();
  const router = useRouter();
  const routeParams = useLocalSearchParams();
  const isOneTimeMode = routeParams?.mode === 'one-time';
  const donationType = isOneTimeMode ? 'one-time' : 'monthly';

  // Form State
  const [amount, setAmount] = useState(1000);
  const [customAmount, setCustomAmount] = useState('1000');
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [motivatorMobile, setMotivatorMobile] = useState('');
  const [motivatorName, setMotivatorName] = useState('');
  const [need80G, setNeed80G] = useState(false);
  const [pan, setPan] = useState('');
  const [aadhaar, setAadhaar] = useState('');
  const [referralSource, setReferralSource] = useState('');

  // Config & Loading State
  const [config, setConfig] = useState({ plans: [600, 1000, 5000], popularAmount: 1000 });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isValidatingMotivator, setIsValidatingMotivator] = useState(false);
  const [isMotivatorLocked, setIsMotivatorLocked] = useState(false);
  const [wasAutoFetched, setWasAutoFetched] = useState(false);

  const [donationLabel, setDonationLabel] = useState('');
  const [donationLabelHi, setDonationLabelHi] = useState('');
  const [donationLabelLink, setDonationLabelLink] = useState('');
  const [donationLabelBtnText, setDonationLabelBtnText] = useState('');
  const [donationLabelBtnTextHi, setDonationLabelBtnTextHi] = useState('');

  // Success & Claim Account State
  const [donationSuccess, setDonationSuccess] = useState(null);
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);

  // PAN Confirmation State
  const [confirmPan, setConfirmPan] = useState('');
  const [showPanModal, setShowPanModal] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  // Suggestions states
  const [suggestions, setSuggestions] = useState([]);
  const [sessionToken, setSessionToken] = useState('');

  const { requestLocation, loading: isDetecting } = useLocationFlow();

  // Refs for scrolling & focusing
  const scrollRef = useRef(null);
  const customAmountInputRef = useRef(null);
  const fullNameInputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const panInputRef = useRef(null);
  const aadhaarInputRef = useRef(null);
  const isAmountManuallyEdited = useRef(false);
  const hasLoadedSettings = useRef(false);

  // Validation Errors State
  const [errors, setErrors] = useState({
    amount: false,
    fullName: false,
    mobile: false,
    pan: false,
    aadhaar: false
  });

  const scrollToRef = (ref) => {
    if (scrollRef.current && ref.current) {
      const scrollNode = findNodeHandle(scrollRef.current);
      if (scrollNode) {
        ref.current.measureLayout(
          scrollNode,
          (x, y) => {
            scrollRef.current?.scrollTo({ y: Math.max(0, y - 40), animated: true });
          },
          (err) => {
            ref.current?.focus();
          }
        );
      } else {
        ref.current?.focus();
      }
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      if (!hasLoadedSettings.current) {
        hasLoadedSettings.current = true;
        fetchSettings();
      }

      const urlMotivator = routeParams?.motivator || routeParams?.ref;
      if (urlMotivator && !isMotivatorLocked) {
        setMotivatorMobile(urlMotivator.toString());
        setIsMotivatorLocked(true);
      }

      if (authUser) {
        setFullName(authUser.name || '');
        setMobile(authUser.mobile || '');
        setEmail(authUser.email || '');

        if (!urlMotivator) {
          if (authUser.referredBy) {
            // Directly referred — highest priority
            setMotivatorMobile(authUser.referredBy.mobile || authUser.referredBy.referralCode || '');
            setMotivatorName(authUser.referredBy.name || '');
            setIsMotivatorLocked(true);
          } else if (authUser.lastMotivatorMobile) {
            // Previously used motivator — auto-lock
            setMotivatorMobile(authUser.lastMotivatorMobile);
            if (authUser.lastMotivatorName) setMotivatorName(authUser.lastMotivatorName);
            setIsMotivatorLocked(true);
          }
        }
      }

      const onBackPress = () => {
        // Disable back button
        return true;
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [authUser, routeParams])
  );

  const fetchSettings = async () => {
    try {
      const { data } = await api.get('/content/settings');
      if (data.donation_config) {
        const dConfig = typeof data.donation_config === 'string'
          ? JSON.parse(data.donation_config)
          : data.donation_config;
        setConfig(dConfig);
        if (!isAmountManuallyEdited.current) {
          const defaultAmt = dConfig.popularAmount || dConfig.plans?.[0] || 1000;
          setAmount(defaultAmt);
          setCustomAmount(defaultAmt.toString());
        }
      }
      if (data.donation_label) setDonationLabel(data.donation_label);
      if (data.donation_label_hi) setDonationLabelHi(data.donation_label_hi);
      if (data.donation_label_link) setDonationLabelLink(data.donation_label_link);
      if (data.donation_label_btn_text) setDonationLabelBtnText(data.donation_label_btn_text);
      if (data.donation_label_btn_text_hi) setDonationLabelBtnTextHi(data.donation_label_btn_text_hi);
    } catch (error) {
      console.error("Failed to load settings", error);
    } finally {
      setLoading(false);
    }
  };

  const handleDetectLocation = async () => {
    const result = await requestLocation();
    if (result && result.address) {
      setAddress(result.address);
    }
  };

  // Generate session token on mount or reset
  const resetSessionToken = () => {
    setSessionToken(Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15));
  };

  useEffect(() => {
    resetSessionToken();
  }, []);

  const fetchSuggestions = async (query) => {
    if (!query.trim()) {
      setSuggestions([]);
      return;
    }
    const apiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || 'AIzaSyD76FyTslTaAvL2xNbjf3xHeFFSXrhLd0M';
    try {
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(query)}&key=${apiKey}&components=country:in&sessiontoken=${sessionToken}`;
      const response = await axios.get(url);
      if (response.data.status === 'OK' && response.data.predictions) {
        setSuggestions(response.data.predictions);
      } else {
        setSuggestions([]);
      }
    } catch (error) {
      console.error('Error fetching suggestions:', error);
      setSuggestions([]);
    }
  };

  const handleSelectSuggestion = async (placeId) => {
    const apiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || 'AIzaSyD76FyTslTaAvL2xNbjf3xHeFFSXrhLd0M';
    try {
      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${placeId}&fields=formatted_address&key=${apiKey}&sessiontoken=${sessionToken}`;
      const response = await axios.get(url);
      if (response.data.status === 'OK' && response.data.result) {
        setAddress(response.data.result.formatted_address || '');
        setSuggestions([]);
        resetSessionToken();
      }
    } catch (error) {
      console.error('Error getting place details:', error);
    }
  };

  // Debounced motivator validation — mirrors web logic exactly
  useEffect(() => {
    const checkMotivator = async () => {
      // Skip if locked and already have name
      if (isMotivatorLocked && motivatorName) return;

      // Self-referral guard
      if (motivatorMobile && mobile && motivatorMobile === mobile) {
        setMotivatorName('');
        return;
      }

      if (motivatorMobile.length >= 4) {
        setIsValidatingMotivator(true);
        try {
          const { data } = await api.get(`/donate/validate-motivator/${motivatorMobile}?currentMobile=${mobile}`);
          if (data.valid) {
            setMotivatorName(data.name);
          } else {
            setMotivatorName('');
          }
        } catch (error) {
          setMotivatorName('');
        } finally {
          setIsValidatingMotivator(false);
        }
      } else {
        setMotivatorName('');
      }
    };

    const timer = setTimeout(checkMotivator, 500);
    return () => clearTimeout(timer);
  }, [motivatorMobile, mobile, isMotivatorLocked]);

  // Auto-fetch previous motivator for GUEST users when they type their mobile number
  useEffect(() => {
    // If guest removes a digit from their mobile number, unlock and clear any auto-fetched motivator
    if (mobile.length < 10 && wasAutoFetched) {
      setMotivatorMobile('');
      setMotivatorName('');
      setIsMotivatorLocked(false);
      setWasAutoFetched(false);
      return;
    }

    const fetchPreviousMotivator = async () => {
      // Only for guests (not logged in), full 10-digit number, no motivator set yet
      if (mobile.length === 10 && !authUser && !motivatorMobile) {
        try {
          const { data } = await api.get(`/donate/previous-motivator/${mobile}`);
          if (data.motivatorMobile) {
            setMotivatorMobile(data.motivatorMobile);
            if (data.motivatorName) setMotivatorName(data.motivatorName);
            setIsMotivatorLocked(true);
            setWasAutoFetched(true);
          }
        } catch (error) {
          // Silently fail — guest just won't have pre-filled motivator
          console.log('No previous motivator found for this number');
        }
      }
    };

    const timer = setTimeout(fetchPreviousMotivator, 800);
    return () => clearTimeout(timer);
  }, [mobile, authUser, motivatorMobile, wasAutoFetched]);

  const handleDonate = async () => {
    const finalAmount = parseInt(customAmount) || amount;

    // Calculate validation errors
    const isAmountInvalid = !finalAmount;
    const isFullNameInvalid = !fullName.trim();
    const isMobileInvalid = mobile.length !== 10;
    const isPanInvalid = need80G ? (!pan || !validatePAN(pan)) : false;
    const isAadhaarInvalid = need80G ? (!aadhaar || !validateAadhaar(aadhaar)) : false;

    const newErrors = {
      amount: isAmountInvalid,
      fullName: isFullNameInvalid,
      mobile: isMobileInvalid,
      pan: isPanInvalid,
      aadhaar: isAadhaarInvalid
    };

    setErrors(newErrors);

    // Identify first error, scroll to it, focus it, and alert the user
    if (isAmountInvalid) {
      Alert.alert('Error', 'Please select or enter a donation amount.');
      scrollToRef(customAmountInputRef);
      setTimeout(() => customAmountInputRef.current?.focus(), 150);
      return;
    }

    if (isFullNameInvalid) {
      Alert.alert('Error', 'Please enter your full name.');
      scrollToRef(fullNameInputRef);
      setTimeout(() => fullNameInputRef.current?.focus(), 150);
      return;
    }

    if (isMobileInvalid) {
      Alert.alert('Error', 'Please enter a valid 10-digit mobile number.');
      scrollToRef(mobileInputRef);
      setTimeout(() => mobileInputRef.current?.focus(), 150);
      return;
    }

    if (need80G) {
      if (isPanInvalid) {
        Alert.alert('Error', !pan ? 'PAN is required for 80G benefit.' : 'Invalid PAN Number format (e.g. ABCDE1234F)');
        scrollToRef(panInputRef);
        setTimeout(() => panInputRef.current?.focus(), 150);
        return;
      }
      if (isAadhaarInvalid) {
        Alert.alert('Error', !aadhaar ? 'Aadhaar is required for 80G benefit.' : 'Invalid Aadhaar Number');
        scrollToRef(aadhaarInputRef);
        setTimeout(() => aadhaarInputRef.current?.focus(), 150);
        return;
      }
    }

    if (need80G) {
      setConfirmPan('');
      setConfirmError('');
      setShowPanModal(true);
    } else {
      submitDonation();
    }
  };

  const handlePanConfirm = () => {
    if (confirmPan.toUpperCase() !== pan.toUpperCase()) {
      setConfirmError(locale === 'hi' ? "पैन नंबर मेल नहीं खाते।" : "PAN numbers do not match.");
      return;
    }
    setConfirmError('');
    setShowPanModal(false);
    submitDonation();
  };

  const submitDonation = async () => {
    const finalAmount = parseInt(customAmount) || amount;
    setSubmitting(true);

    if (Platform.OS === 'ios') {
      const webDonationUrl = `https://thedharmarth.com/donate?mode=${donationType}&name=${encodeURIComponent(fullName)}&mobile=${encodeURIComponent(mobile)}&email=${encodeURIComponent(email)}&amount=${finalAmount}&is80G=${need80G}&pan=${encodeURIComponent(pan)}&aadhaar=${encodeURIComponent(aadhaar)}&ref=${encodeURIComponent(motivatorMobile)}&authToken=${encodeURIComponent(authUser?.token || '')}`;

      Alert.alert(
        'Redirecting to Web Checkout',
        'To comply with App Store guidelines, donations are processed securely on our website. You will be redirected to complete your payment.',
        [
          { text: 'Cancel', style: 'cancel', onPress: () => setSubmitting(false) },
          {
            text: 'Proceed',
            onPress: () => {
              Linking.openURL(webDonationUrl);
              setSubmitting(false);
            }
          }
        ]
      );
      return;
    }

    try {
      // Create the donation intent on backend
      const payload = {
        amount: finalAmount,
        donorName: fullName,
        donorMobile: mobile,
        donorEmail: email,
        address: address,
        motivatorMobile: motivatorMobile || null,
        referralSource: referralSource || null,
        panNumber: need80G ? pan : null,
        aadhaarNumber: need80G ? aadhaar : null,
        donationType
      };

      const { data } = await api.post('/donate', payload);

      const options = {
        description: isOneTimeMode ? 'One-Time Donation' : 'Monthly Donation',
        image: 'https://res.cloudinary.com/dbe1ykvg8/image/upload/v1783602963/the_dharmarth_foundation/logo.jpg',
        currency: data.currency || 'INR',
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        name: 'The Dharmarth Medical Foundation',
        prefill: {
          contact: mobile,
          name: fullName,
          ...(email ? { email: email } : {})
        },
        theme: { color: '#00bfa5' }
      };

      if (data.subscriptionId) {
        options.subscription_id = data.subscriptionId;
      } else if (data.order_id) {
        options.order_id = data.order_id;
        options.amount = data.amount;
      }

      RazorpayCheckout.open(options).then(async (razorpayResponse) => {
        try {
          const verifyEndpoint = data.subscriptionId ? '/payment/verify-subscription' : '/payment/verify-payment';
          const verifyPayload = {
            razorpay_payment_id: razorpayResponse.razorpay_payment_id,
            razorpay_signature: razorpayResponse.razorpay_signature,
            ...(data.subscriptionId ? { razorpay_subscription_id: razorpayResponse.razorpay_subscription_id || data.subscriptionId } : { razorpay_order_id: razorpayResponse.razorpay_order_id || data.order_id })
          };

          await api.post(verifyEndpoint, verifyPayload);

          setDonationSuccess({
            donationId: data.subscriptionId || data.order_id,
            amount: finalAmount,
            isAlreadyRegistered: data.isAlreadyRegistered
          });
        } catch (verifyError) {
          Alert.alert('Payment Verified', 'Payment successful but verification failed. Please contact support.');
        }
      }).catch((error) => {
        // Handle cancel or failure
        let errorMessage = locale === 'hi' ? 'भुगतान पूरा नहीं हुआ था।' : 'Payment was not completed.';
        if (error) {
          if (typeof error === 'object') {
            const desc = error.description;
            if (desc) {
              if (typeof desc === 'string' && desc.trim().startsWith('{')) {
                try {
                  const parsed = JSON.parse(desc);
                  if (parsed && parsed.error) {
                    const innerError = parsed.error;
                    if (innerError.code === 'BAD_REQUEST_ERROR' && (innerError.description === 'undefined' || !innerError.description)) {
                      errorMessage = locale === 'hi' ? 'भुगतान रद्द कर दिया गया था।' : 'Payment was cancelled.';
                    } else if (innerError.description && innerError.description !== 'undefined') {
                      errorMessage = innerError.description;
                    } else if (innerError.reason) {
                      errorMessage = locale === 'hi'
                        ? `भुगतान विफल रहा: ${innerError.reason.replace(/_/g, ' ')}`
                        : `Payment failed: ${innerError.reason.replace(/_/g, ' ')}`;
                    }
                  }
                } catch (e) {
                  errorMessage = desc;
                }
              } else if (desc !== 'undefined') {
                errorMessage = desc;
              }
            } else if (error.message) {
              errorMessage = error.message;
            }
          } else if (typeof error === 'string') {
            if (error.trim().startsWith('{')) {
              try {
                const parsed = JSON.parse(error);
                if (parsed && parsed.description) {
                  errorMessage = parsed.description;
                }
              } catch (e) {
                errorMessage = error;
              }
            } else {
              errorMessage = error;
            }
          }
        }
        const alertTitle = locale === 'hi' ? 'भुगतान रद्द किया गया' : 'Payment Cancelled';
        Alert.alert(alertTitle, errorMessage);
      });

    } catch (error) {
      const errMsg = error.response?.data?.message || 'Something went wrong. Please try again.';
      Alert.alert('Error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async () => {
    if (!registerPassword || registerPassword.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return;
    }
    if (registerPassword !== registerConfirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return;
    }

    try {
      setIsRegistering(true);
      const { data } = await api.post('/auth/register', {
        name: fullName,
        mobile: mobile,
        email: email,
        password: registerPassword,
        referralCode: motivatorMobile
      });

      login(data);
      Alert.alert('Success', 'Account Created Successfully!');
      router.replace('/profile');
    } catch (error) {
      console.error("Registration failed:", error);
      Alert.alert('Registration Failed', error.response?.data?.message || 'Something went wrong');
    } finally {
      setIsRegistering(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#00bfa5" />
      </View>
    );
  }

  if (donationSuccess) {
    const isLoggedIn = !!authUser;

    return (
      <View style={[styles.container, { padding: 20, justifyContent: 'center' }]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingBottom: 40, paddingTop: 20 }}>
          <View style={styles.successIconWrapper}>
            <Ionicons name="checkmark-circle" size={60} color="#22c55e" />
          </View>

          <Text style={styles.successTitle}>
            {locale === 'hi' ? `धन्यवाद, ${fullName.split(' ')[0]}!` : `Thank You, ${fullName.split(' ')[0]}!`}
          </Text>
          <Text style={styles.successMessage}>
            {locale === 'hi' ? (
              <Text>आपका <Text style={{ fontWeight: 'bold' }}>₹{donationSuccess.amount.toLocaleString('en-IN')}</Text> का दान सफल रहा।</Text>
            ) : (
              <Text>Your donation of <Text style={{ fontWeight: 'bold' }}>₹{donationSuccess.amount.toLocaleString('en-IN')}</Text> was successful.</Text>
            )}
          </Text>

          <View style={styles.transactionBox}>
            <Text style={styles.transactionLabel}>{locale === 'hi' ? 'लेनदेन आईडी' : 'Transaction ID'}</Text>
            <Text style={styles.transactionId}>{donationSuccess.donationId}</Text>
          </View>

          {!isLoggedIn && (
            <View style={styles.claimAccountBox}>
              {donationSuccess.isAlreadyRegistered ? (
                <View style={{ alignItems: 'center' }}>
                  <Text style={styles.claimTitle}>{locale === 'hi' ? 'आपका स्वागत है!' : 'Welcome Back!'}</Text>
                  <Text style={styles.claimDesc}>
                    {locale === 'hi' ? 'आपका पहले से ही हमारे पास एक खाता है। इस दान को ट्रैक करने और अपने प्रमाणपत्रों को एक्सेस करने के लिए लॉगिन करें।' : 'You already have an account with us. Login to track this donation and access your certificates.'}
                  </Text>
                  <TouchableOpacity
                    style={[styles.donateBtn, { marginTop: 10, width: '100%' }]}
                    onPress={() => router.push('/login')}
                  >
                    <Text style={styles.donateBtnText}>{locale === 'hi' ? 'अपने खाते में लॉगिन करें' : 'Login to Your Account'}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ width: '100%' }}>
                  <Text style={styles.claimTitle}>{locale === 'hi' ? 'अपने खाते का दावा करें' : 'Claim Your Account'}</Text>
                  <Text style={styles.claimDesc}>
                    {locale === 'hi' ? 'अपने 80G प्रमाणपत्रों को सुरक्षित रूप से एक्सेस करने और अपने दान को ट्रैक करने के लिए एक पासवर्ड बनाएं।' : 'Create a password to securely access your 80G certificates and track your donations.'}
                  </Text>

                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>{locale === 'hi' ? 'पासवर्ड बनाएं' : 'Create Password'}</Text>
                    <View style={styles.passwordInputWrapper}>
                      <Ionicons name="lock-closed-outline" size={20} color="#64748b" style={styles.inputIcon} />
                      <TextInput
                        style={styles.passwordInput}
                        placeholder={locale === 'hi' ? 'न्यूनतम 6 वर्ण' : 'Min. 6 characters'}
                        secureTextEntry
                        value={registerPassword}
                        onChangeText={setRegisterPassword}
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>{locale === 'hi' ? 'पासवर्ड की पुष्टि करें' : 'Confirm Password'}</Text>
                    <View style={styles.passwordInputWrapper}>
                      <Ionicons name="lock-closed-outline" size={20} color="#64748b" style={styles.inputIcon} />
                      <TextInput
                        style={styles.passwordInput}
                        placeholder={locale === 'hi' ? 'पासवर्ड पुनः दर्ज करें' : 'Re-enter password'}
                        secureTextEntry
                        value={registerConfirmPassword}
                        onChangeText={setRegisterConfirmPassword}
                      />
                    </View>
                  </View>

                  <TouchableOpacity
                    style={[styles.donateBtn, { marginTop: 10, width: '100%' }]}
                    onPress={handleRegister}
                    disabled={isRegistering}
                  >
                    {isRegistering ? (
                      <ActivityIndicator color="white" />
                    ) : (
                      <Text style={styles.donateBtnText}>{locale === 'hi' ? 'खाता बनाएं' : 'Create Account'}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          <TouchableOpacity
            style={styles.goHomeBtn}
            onPress={() => router.replace(isLoggedIn ? '/profile' : '/')}
          >
            <Text style={styles.goHomeText}>
              {isLoggedIn
                ? (locale === 'hi' ? 'प्रोफ़ाइल पर जाएं' : 'Go to Profile')
                : (locale === 'hi' ? 'छोड़ें और होम पर जाएं' : 'Skip & Go Home')}
            </Text>
            <Ionicons name="arrow-forward" size={18} color="#00bfa5" />
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>

        {/* Amount Selection */}
        <Text style={styles.sectionTitle}>
          {isOneTimeMode
            ? (locale === 'hi' ? 'एक बार दान राशि चुनें (One-Time)' : 'Select One-Time Donation Amount')
            : (locale === 'hi' ? 'मासिक दान राशि चुनें' : 'Select Monthly Donation Amount')}
        </Text>

        {!!(locale === 'hi' ? (donationLabelHi || donationLabel) : donationLabel) && (
          <View style={styles.subtitleContainer}>
            <Text style={styles.donationSubtitle}>
              {locale === 'hi' ? (donationLabelHi || donationLabel) : donationLabel}
            </Text>
            {!!donationLabelLink && (
              <TouchableOpacity
                style={styles.subtitleLinkBtn}
                onPress={() => Linking.openURL(donationLabelLink)}
              >
                <Text style={styles.subtitleLinkText}>
                  {locale === 'hi'
                    ? (donationLabelBtnTextHi || donationLabelBtnText || 'और जानें')
                    : (donationLabelBtnText || 'Learn More')}
                </Text>
                <Ionicons name="open-outline" size={14} color="#00bfa5" />
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.amountGrid}>
          {config.plans.map((p, index) => (
            <TouchableOpacity
              key={`amount-${p}-${index}`}
              style={[styles.amountBtn, amount === p && styles.amountBtnActive]}
              onPress={() => {
                isAmountManuallyEdited.current = true;
                setAmount(p);
                setCustomAmount(p.toString());
                if (errors.amount) setErrors(prev => ({ ...prev, amount: false }));
              }}
            >
              <Text style={[styles.amountBtnText, amount === p && styles.amountBtnTextActive]}>₹{p.toLocaleString('en-IN')}</Text>
              {config.popularAmount === p && <View style={styles.popularBadge}><Text style={styles.popularText}>{locale === 'hi' ? 'लोकप्रिय' : 'POPULAR'}</Text></View>}
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.customAmountContainer, errors.amount && styles.inputError]}>
          <Text style={styles.currencySymbol}>₹</Text>
          <TextInput
            ref={customAmountInputRef}
            style={styles.customInput}
            placeholder={locale === 'hi' ? 'कस्टम राशि' : 'Custom Amount'}
            keyboardType="number-pad"
            value={customAmount}
            onChangeText={(t) => {
              isAmountManuallyEdited.current = true;
              const clean = t.replace(/[^0-9]/g, '');
              setCustomAmount(clean);
              const num = parseInt(clean, 10);
              if (config.plans && config.plans.includes(num)) {
                setAmount(num);
              } else {
                setAmount(0);
              }
              if (errors.amount) setErrors(prev => ({ ...prev, amount: false }));
            }}
          />
        </View>

        <View style={styles.citizenCheck}>
          <Ionicons name="checkbox" size={20} color="#00bfa5" />
          <Text style={styles.checkText}>{locale === 'hi' ? 'मैं एक भारतीय नागरिक हूँ' : 'I am an Indian Citizen'}</Text>
        </View>

        {/* Personal Details */}
        <View style={styles.formSection}>
          <View style={styles.sectionHeader}>
            <Ionicons name="person" size={20} color="#00bfa5" />
            <Text style={styles.sectionHeaderText}>{locale === 'hi' ? 'व्यक्तिगत विवरण' : 'Personal Details'}</Text>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>{locale === 'hi' ? 'पूरा नाम *' : 'Full Name *'}</Text>
            <TextInput
              ref={fullNameInputRef}
              style={[
                styles.input,
                !!(authUser && authUser.name) && styles.inputLocked,
                errors.fullName && styles.inputError
              ]}
              placeholder={locale === 'hi' ? 'जैसे: वासुदेव शर्मा' : "Ex. Vasudev Sharma"}
              value={fullName}
              editable={!(authUser && authUser.name)}
              onChangeText={(text) => {
                setFullName(text);
                if (errors.fullName) setErrors(prev => ({ ...prev, fullName: false }));
              }}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>{locale === 'hi' ? 'मोबाइल नंबर *' : 'Mobile Number *'}</Text>
            <View style={styles.phoneInputRow}>
              <View style={styles.flagAddon}><Text style={styles.flagText}>+91</Text></View>
              <TextInput
                ref={mobileInputRef}
                style={[
                  styles.phoneInput,
                  !!(authUser && authUser.mobile) && styles.inputLocked,
                  errors.mobile && styles.inputError
                ]}
                placeholder="9876543210"
                keyboardType="phone-pad"
                maxLength={10}
                value={mobile}
                editable={!(authUser && authUser.mobile)}
                onChangeText={(text) => {
                  setMobile(text);
                  if (errors.mobile) setErrors(prev => ({ ...prev, mobile: false }));
                }}
              />
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>{locale === 'hi' ? 'ईमेल पता (वैकल्पिक)' : 'Email Address (Optional)'}</Text>
            <TextInput
              style={styles.input}
              placeholder="mail@example.com"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
          </View>

          <View style={styles.inputGroup}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>{locale === 'hi' ? 'पता (वैकल्पिक)' : 'Address (Optional)'}</Text>
              <TouchableOpacity
                style={styles.detectBtn}
                onPress={handleDetectLocation}
                disabled={isDetecting}
              >
                <Ionicons name="location" size={14} color="#00bfa5" />
                <Text style={styles.detectBtnText}>
                  {isDetecting
                    ? (locale === 'hi' ? 'पता लगा रहा है...' : 'Detecting...')
                    : (locale === 'hi' ? 'ऑटो पता लगाएँ' : 'Auto Detect')}
                </Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder={locale === 'hi' ? 'जैसे: मकान नंबर 123, सेक्टर 4, नई दिल्ली' : "Ex. H.No 123, Sector 4, New Delhi"}
              multiline
              numberOfLines={3}
              value={address}
              onChangeText={(text) => {
                setAddress(text);
                fetchSuggestions(text);
              }}
            />
            {suggestions.length > 0 && (
              <View style={styles.suggestionsContainer}>
                {suggestions.map((sug) => (
                  <TouchableOpacity
                    key={sug.place_id}
                    style={styles.suggestionItem}
                    onPress={() => handleSelectSuggestion(sug.place_id)}
                  >
                    <Ionicons name="location-outline" size={16} color="#64748b" style={{ marginRight: 8, marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.suggestionMainText}>{sug.structured_formatting?.main_text || sug.description}</Text>
                      <Text style={styles.suggestionSubText}>{sug.structured_formatting?.secondary_text}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        {/* Motivator Section */}
        <View style={styles.formSection}>
          <View style={styles.sectionHeader}>
            <Ionicons name="phone-portrait" size={20} color="#00bfa5" />
            <Text style={styles.sectionHeaderText}>{locale === 'hi' ? 'प्रेरक विवरण' : 'Motivator Details'}</Text>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>{locale === 'hi' ? 'प्रेरक का मोबाइल/आईडी' : 'Motivated By (Mobile/ID)'}</Text>

            {isMotivatorLocked && motivatorName ? (
              /* Locked verified motivator chip */
              <View style={styles.motivatorChip}>
                <View style={styles.motivatorAvatar}>
                  <Ionicons name="person" size={22} color="#00bfa5" />
                </View>
                <View style={styles.motivatorChipInfo}>
                  <Text style={styles.motivatorChipName}>{motivatorName}</Text>
                  <View style={styles.motivatorChipBadge}>
                    <Ionicons name="shield-checkmark" size={13} color="white" />
                    <Text style={styles.motivatorChipBadgeText}>{locale === 'hi' ? 'सत्यापित प्रेरक' : 'Verified Motivator'}</Text>
                  </View>
                </View>
                <View style={styles.motivatorLockIcon}>
                  <Ionicons name="lock-closed" size={16} color="#94a3b8" />
                </View>
              </View>
            ) : (
              <>
                <View style={styles.motivatorInputWrapper}>
                  <TextInput
                    style={styles.input}
                    placeholder={locale === 'hi' ? 'मोबाइल नंबर या रेफरल कोड' : 'Mobile Number or Referral Code'}
                    keyboardType="phone-pad"
                    maxLength={15}
                    value={motivatorMobile}
                    onChangeText={(val) => setMotivatorMobile(val.toUpperCase().replace(/\s/g, ''))}
                    editable={!isMotivatorLocked}
                  />
                  {isValidatingMotivator && (
                    <ActivityIndicator style={styles.innerLoader} size="small" color="#00bfa5" />
                  )}
                </View>

                {motivatorName ? (
                  /* Verified chip shown below input */
                  <View style={styles.motivatorChip}>
                    <View style={styles.motivatorAvatar}>
                      <Ionicons name="person" size={22} color="#00bfa5" />
                    </View>
                    <View style={styles.motivatorChipInfo}>
                      <Text style={styles.motivatorChipName}>{motivatorName}</Text>
                      <View style={styles.motivatorChipBadge}>
                        <Ionicons name="shield-checkmark" size={13} color="white" />
                        <Text style={styles.motivatorChipBadgeText}>{locale === 'hi' ? 'सत्यापित प्रेरक' : 'Verified Motivator'}</Text>
                      </View>
                    </View>
                  </View>
                ) : motivatorMobile.length >= 10 && !isValidatingMotivator ? (
                  <Text style={styles.motivatorError}>
                    {locale === 'hi' ? '❌ प्रेरक नहीं मिला' : '❌ Motivator not found'}
                  </Text>
                ) : null}
              </>
            )}
          </View>

          <View style={[styles.inputGroup, { marginTop: 16 }]}>
            <Text style={styles.label}>
              {locale === 'hi' ? 'आपने हमारे बारे में कहाँ से सुना? (वैकल्पिक)' : 'How did you hear about us? (Optional)'}
            </Text>
            <View style={styles.referralChipsContainer}>
              {['Instagram', 'Facebook', 'WhatsApp', 'Website', 'Friend', 'Other'].map((source) => (
                <TouchableOpacity
                  key={source}
                  style={[
                    styles.referralChip,
                    referralSource === source && styles.referralChipActive
                  ]}
                  onPress={() => setReferralSource(referralSource === source ? '' : source)}
                >
                  <Text
                    style={[
                      styles.referralChipText,
                      referralSource === source && styles.referralChipTextActive
                    ]}
                  >
                    {source}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        {/* 80G Section */}
        <View style={styles.taxSection}>
          <TouchableOpacity
            style={styles.checkboxRow}
            onPress={() => setNeed80G(!need80G)}
          >
            <Ionicons name={need80G ? "checkbox" : "square-outline"} size={24} color="#00bfa5" />
            <Text style={styles.checkboxLabel}>{locale === 'hi' ? 'मुझे 80G टैक्स लाभ चाहिए' : 'I want 80G Tax Benefit'}</Text>
          </TouchableOpacity>

          {need80G && (
            <View style={styles.taxInputs}>
              <View style={styles.inputGroup}>
                <Text style={styles.label}>{locale === 'hi' ? 'पैन नंबर *' : 'PAN Number *'}</Text>
                <TextInput
                  ref={panInputRef}
                  style={[styles.input, errors.pan && styles.inputError]}
                  placeholder="ABCDE1234F"
                  autoCapitalize="characters"
                  maxLength={10}
                  value={pan}
                  onChangeText={(text) => {
                    setPan(text);
                    if (errors.pan) setErrors(prev => ({ ...prev, pan: false }));
                  }}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.label}>{locale === 'hi' ? 'आधार नंबर *' : 'Aadhaar Number *'}</Text>
                <TextInput
                  ref={aadhaarInputRef}
                  style={[styles.input, errors.aadhaar && styles.inputError]}
                  placeholder={locale === 'hi' ? '12-अंकीय आधार' : "12-digit Aadhaar"}
                  keyboardType="number-pad"
                  maxLength={12}
                  value={aadhaar}
                  onChangeText={(text) => {
                    setAadhaar(text);
                    if (errors.aadhaar) setErrors(prev => ({ ...prev, aadhaar: false }));
                  }}
                />
              </View>
            </View>
          )}
        </View>

        <TouchableOpacity
          style={[styles.donateBtn, submitting && styles.btnDisabled]}
          onPress={handleDonate}
          disabled={submitting}
        >
          {submitting ? (
            <ActivityIndicator color="white" />
          ) : (
            <>
              <Text style={styles.donateBtnText}>
                {locale === 'hi' ? 'भुगतान के लिए आगे बढ़ें' : 'Proceed to Payment'}
              </Text>
              <Ionicons name="arrow-forward" size={20} color="white" />
            </>
          )}
        </TouchableOpacity>

        <View style={styles.secureNote}>
          <Ionicons name="shield-checkmark" size={16} color="#64748b" />
          <Text style={styles.secureText}>
            {locale === 'hi' ? 'रेज़रपे के माध्यम से सुरक्षित 256-बिट एन्क्रिप्टेड भुगतान' : 'Secure 256-bit encrypted payment via Razorpay'}
          </Text>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
      <LocationModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        onDetect={handleDetectLocation}
      />

      {/* PAN Confirmation Modal */}
      <Modal
        visible={showPanModal}
        transparent={true}
        animationType="fade"
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {locale === 'hi' ? "पैन विवरण की पुष्टि करें" : "Confirm PAN Details"}
              </Text>
            </View>

            <Text style={styles.modalText}>
              {locale === 'hi' ? "सत्यापन के लिए कृपया अपना पैन नंबर पुनः दर्ज करें।" : "Please re-enter your PAN Number for verification."}
            </Text>

            <TextInput
              style={[styles.input, confirmError ? styles.inputError : null, { marginBottom: 10 }]}
              placeholder={locale === 'hi' ? "पैन नंबर दोबारा दर्ज करें" : "Enter PAN Number again"}
              value={confirmPan}
              onChangeText={(text) => {
                setConfirmPan(text.toUpperCase());
                if (confirmError) setConfirmError('');
              }}
              autoCapitalize="characters"
              maxLength={10}
            />
            {confirmError ? <Text style={styles.errorText}>{confirmError}</Text> : null}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setShowPanModal(false)}
              >
                <Text style={styles.modalBtnCancelText}>
                  {locale === 'hi' ? "रद्द करें" : "Cancel"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={handlePanConfirm}
              >
                <Text style={styles.modalBtnConfirmText}>
                  {locale === 'hi' ? "सत्यापित करें और भुगतान करें" : "Verify & Pay"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'white' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  // PAN Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 20,
    width: '100%',
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 10
  },
  modalHeader: {
    marginBottom: 16
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#1e293b'
  },
  modalText: {
    fontSize: 15,
    color: '#64748b',
    marginBottom: 20,
    lineHeight: 22
  },
  inputError: {
    borderColor: '#ef4444',
    borderWidth: 1
  },
  errorText: {
    color: '#ef4444',
    fontSize: 13,
    marginBottom: 16
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10
  },
  modalBtn: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center'
  },
  modalBtnCancel: {
    backgroundColor: '#f1f5f9'
  },
  modalBtnCancelText: {
    color: '#64748b',
    fontSize: 16,
    fontWeight: '700'
  },
  modalBtnConfirm: {
    backgroundColor: '#00bfa5'
  },
  modalBtnConfirmText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '700'
  },
  scrollContent: { padding: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginBottom: 12 },
  subtitleContainer: {
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 10,
  },
  donationSubtitle: {
    textAlign: 'center',
    color: '#64748b',
    fontSize: 15,
    fontWeight: '500',
    marginBottom: 10,
  },
  subtitleLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 16,
    backgroundColor: '#f0fdfa',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 165, 0.2)',
  },
  subtitleLinkText: {
    color: '#00bfa5',
    fontSize: 13,
    fontWeight: '700',
  },
  amountGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
    justifyContent: 'center'
  },
  amountBtn: {
    width: '30%',
    height: 60,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  amountBtnActive: {
    borderColor: '#00bfa5',
    backgroundColor: '#00bfa5',
    shadowColor: '#00bfa5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  amountBtnText: { fontSize: 16, fontWeight: '600', color: '#475569' },
  amountBtnTextActive: { color: 'white', fontWeight: '800' },
  popularBadge: {
    position: 'absolute',
    top: -12,
    backgroundColor: '#f59e0b',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  popularText: { color: 'white', fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  customAmountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 56,
    marginBottom: 20,
    backgroundColor: '#f8fafc'
  },
  currencySymbol: { fontSize: 20, fontWeight: '800', color: '#1e293b', marginRight: 8 },
  customInput: { flex: 1, fontSize: 18, fontWeight: '700', color: '#1e293b' },
  citizenCheck: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 24 },
  checkText: { fontSize: 14, color: '#475569', fontWeight: '600' },
  formSection: { marginBottom: 32 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20 },
  sectionHeaderText: { fontSize: 16, fontWeight: '800', color: '#1e293b' },
  inputGroup: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '700', color: '#64748b', marginBottom: 8 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    color: '#1e293b',
  },
  inputLocked: { backgroundColor: '#f1f5f9', color: '#94a3b8' },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  phoneInputRow: { flexDirection: 'row', gap: 10 },
  flagAddon: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    width: 60,
    justifyContent: 'center',
    alignItems: 'center'
  },
  flagText: { fontWeight: '700', color: '#475569' },
  phoneInput: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    letterSpacing: 2
  },
  motivatorInputWrapper: { position: 'relative' },
  innerLoader: { position: 'absolute', right: 14, top: 14 },
  motivatorFound: { color: '#00bfa5', fontSize: 12, fontWeight: '700', marginTop: 4 },
  motivatorError: { color: '#ef4444', fontSize: 12, fontWeight: '700', marginTop: 4 },
  taxSection: { marginBottom: 32, padding: 16, backgroundColor: '#f8fafc', borderRadius: 16 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkboxLabel: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  taxInputs: { marginTop: 16 },
  donateBtn: {
    backgroundColor: '#00bfa5',
    flexDirection: 'row',
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    shadowColor: '#00bfa5',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  btnDisabled: { opacity: 0.7 },
  donateBtnText: { color: 'white', fontSize: 18, fontWeight: '800' },
  secureNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 20 },
  secureText: { fontSize: 12, color: '#64748b', fontWeight: '500' },
  successIconWrapper: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 20
  },
  successTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#1e293b',
    marginBottom: 8,
    textAlign: 'center'
  },
  successMessage: {
    fontSize: 16,
    color: '#475569',
    marginBottom: 24,
    textAlign: 'center',
    paddingHorizontal: 20
  },
  transactionBox: {
    backgroundColor: '#f8fafc',
    padding: 16,
    borderRadius: 12,
    marginBottom: 30,
    alignItems: 'center',
    width: '100%'
  },
  transactionLabel: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 4
  },
  transactionId: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b'
  },
  claimAccountBox: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 24,
    backgroundColor: 'white',
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 3,
    marginBottom: 30
  },
  claimTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#00bfa5',
    marginBottom: 8,
    textAlign: 'center'
  },
  claimDesc: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 24,
    textAlign: 'center',
    lineHeight: 20
  },
  passwordInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 50
  },
  inputIcon: {
    marginRight: 10
  },
  passwordInput: {
    flex: 1,
    fontSize: 16,
    color: '#1e293b'
  },
  goHomeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10
  },
  goHomeText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#00bfa5'
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  detectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 191, 165, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 191, 165, 0.2)',
  },
  detectBtnText: {
    color: '#00bfa5',
    fontSize: 12,
    fontWeight: '700',
  },
  motivatorInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  innerLoader: {
    position: 'absolute',
    right: 14,
  },
  inputLocked: {
    backgroundColor: '#f1f5f9',
    color: '#64748b',
  },
  motivatorError: {
    fontSize: 13,
    color: '#ef4444',
    fontWeight: '600',
    marginTop: 6,
  },
  motivatorFound: {
    fontSize: 13,
    color: '#00bfa5',
    fontWeight: '700',
    marginTop: 6,
  },
  // Premium verified motivator chip
  motivatorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e6fffa',
    borderWidth: 1.5,
    borderColor: '#00bfa5',
    borderRadius: 16,
    padding: 14,
    marginTop: 12,
    gap: 12,
  },
  motivatorAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'white',
    borderWidth: 2,
    borderColor: '#00bfa5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  motivatorChipInfo: {
    flex: 1,
  },
  motivatorChipName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 4,
  },
  motivatorChipBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#00bfa5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
    alignSelf: 'flex-start',
  },
  motivatorChipBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: 'white',
  },
  motivatorLockIcon: {
    padding: 4,
  },
  referralChipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  referralChip: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    marginBottom: 4,
  },
  referralChipActive: {
    borderColor: '#00bfa5',
    backgroundColor: '#e6fffa',
  },
  referralChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748b',
  },
  referralChipTextActive: {
    color: '#00bfa5',
    fontWeight: '700',
  },
  suggestionsContainer: {
    backgroundColor: 'white',
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: 12,
    marginTop: 6,
    maxHeight: 220,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 3,
    overflow: 'hidden',
  },
  suggestionItem: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  suggestionMainText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
  },
  suggestionSubText: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
});
