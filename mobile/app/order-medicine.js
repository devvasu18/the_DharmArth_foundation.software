import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  Linking,
  RefreshControl,
  Platform,
  KeyboardAvoidingView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { extractCleanStreet } from '../src/utils/addressHelper';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RazorpayCheckout from 'react-native-razorpay';
import { formatRazorpayError } from '../src/utils/razorpayError';
import api, { API_BASE_URL } from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { useTranslation } from '../src/context/LanguageContext';
import OrderHistoryView from '../src/components/OrderHistoryView';

export default function OrderMedicineScreen() {
  const router = useRouter();
  const { reorderOrderId } = useLocalSearchParams();
  const { user } = useAuth();
  const { locale } = useTranslation();
  const isHindi = locale === 'hi';

  const [activeTab, setActiveTab] = useState('new'); // 'new' | 'history'
  const [step, setStep] = useState(1); // 1: Address, 2: Prescription, 3: Preference, 4: Notes & FAQs
  const mainScrollRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [pharmacyConfig, setPharmacyConfig] = useState(null);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [shipping, setShipping] = useState({
    street: '',
    city: '',
    villageName: '',
    state: 'Rajasthan',
    zip: '',
    phone: '',
    deliveryMode: 'Bus / Partner Shop Pickup'
  });
  const [pickupPreference, setPickupPreference] = useState('Partner Shop');
  const [villagePartnerInfo, setVillagePartnerInfo] = useState({ hasPartner: false, partner: null });
  const [delhiveryQuote, setDelhiveryQuote] = useState({
    loading: false,
    checkedPin: '',
    serviceable: null,
    estimatedCharge: null,
    error: null
  });

  useEffect(() => {
    const vil = (shipping.villageName || '').trim();
    const cty = (shipping.city || '').trim();
    if (!vil && !cty) {
      setVillagePartnerInfo({ hasPartner: false, partner: null });
      return;
    }
    api.get(`/partner-shop/lookup?village=${encodeURIComponent(vil)}&city=${encodeURIComponent(cty)}`)
      .then((res) => {
        const data = res.data || { hasPartner: false, partner: null };
        setVillagePartnerInfo(data);
        setPickupPreference(data.hasPartner ? 'Partner Shop' : 'Direct Bus');
      })
      .catch(() => setVillagePartnerInfo({ hasPartner: false, partner: null }));
  }, [shipping.villageName, shipping.city]);

  useEffect(() => {
    const activeMode = checkoutRx?.deliveryMode || shipping.deliveryMode;
    const activePin = String((checkoutRx?.pendingShippingAddress?.zip || shipping.zip || '')).replace(/\D/g, '').slice(0, 6);
    if (activeMode !== 'Home Delivery' || activePin.length !== 6) {
      setDelhiveryQuote({ loading: false, checkedPin: '', serviceable: null, estimatedCharge: null, error: null });
      return;
    }
    let cancelled = false;
    setDelhiveryQuote(prev => ({ ...prev, loading: true, checkedPin: activePin, error: null }));
    api.get(`/delivery/delhivery/serviceability?pincode=${activePin}`)
      .then(res => {
        if (cancelled) return;
        const d = res.data || {};
        setDelhiveryQuote({
          loading: false,
          checkedPin: activePin,
          serviceable: Boolean(d.serviceable),
          estimatedCharge: d.estimatedCharge !== null && d.estimatedCharge !== undefined ? Number(d.estimatedCharge) : null,
          error: !d.serviceable
            ? (d.remarks || 'Delhivery does not service this pincode.')
            : (d.rateError || null)
        });
      })
      .catch(err => {
        if (cancelled) return;
        setDelhiveryQuote({
          loading: false,
          checkedPin: activePin,
          serviceable: false,
          estimatedCharge: null,
          error: err.response?.data?.message || 'Unable to verify Delhivery serviceability.'
        });
      });
    return () => { cancelled = true; };
  }, [shipping.deliveryMode, shipping.zip, checkoutRx]);

  // Step 2: Prescription Images (max 3) or Past Prescription
  const [pickedImages, setPickedImages] = useState([]); // [{ uri, name, type }]
  const [selectedPastRx, setSelectedPastRx] = useState(null);

  // Step 3: Preference & Course
  const [needAllMedicines, setNeedAllMedicines] = useState(true);
  const [isRghsTid, setIsRghsTid] = useState(false);
  const [rghsTidId, setRghsTidId] = useState('');
  const [courseDays, setCourseDays] = useState('15');

  // Step 4: Notes, FAQs & Guest
  const [notes, setNotes] = useState('');
  const [faqAnswers, setFaqAnswers] = useState({});
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');

  // History & Checkout
  const [prescriptions, setPrescriptions] = useState([]);
  const [orders, setOrders] = useState([]);
  const [postUploadVisible, setPostUploadVisible] = useState(false);
  const [checkoutRx, setCheckoutRx] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('Online');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [paymentSuccessInfo, setPaymentSuccessInfo] = useState(null);
  const [payingOrderId, setPayingOrderId] = useState(null);
  const [streetSuggestions, setStreetSuggestions] = useState([]);
  const [isDetecting, setIsDetecting] = useState(false);
  const [contactPhone, setContactPhone] = useState('8306305569');
  const streetDebounceRef = useRef(null);

  const loadInitialData = useCallback(async () => {
    // 1. Instantly hydrate from local AsyncStorage in parallel (0ms network wait)
    const localPromise = Promise.all([
      AsyncStorage.getItem('guestMobile'),
      AsyncStorage.getItem('savedAddresses'),
      AsyncStorage.getItem('pharmacyConfigCache')
    ]).then(([storedGuest, storedAddr, cachedCfg]) => {
      if (storedGuest && !guestMobile) setGuestMobile(storedGuest);
      if (cachedCfg) {
        try {
          const parsedCfg = JSON.parse(cachedCfg);
          if (parsedCfg) setPharmacyConfig(prev => prev || parsedCfg);
        } catch (_) {}
      }
      if (storedAddr) {
        try {
          const parsed = JSON.parse(storedAddr);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSavedAddresses(parsed);
            setShipping(prev => (prev.zip ? prev : { ...prev, ...parsed[0] }));
          }
        } catch (_) {}
      }
    }).catch((e) => console.error('Failed to load local cache:', e.message));

    if (user) {
      setShipping(prev => ({ ...prev, phone: prev.phone || user.mobile || '' }));
      if (Array.isArray(user.savedAddresses) && user.savedAddresses.length > 0) {
        setSavedAddresses(user.savedAddresses);
        setShipping(prev => (prev.zip ? prev : { ...prev, ...user.savedAddresses[0] }));
      }
    }

    // 2. Refresh pharmacy config and user profile in parallel (no waterfall)
    const cfgPromise = api.get('/settings/pharmacy/public')
      .then((cfgRes) => {
        if (cfgRes?.data) {
          setPharmacyConfig(cfgRes.data);
          AsyncStorage.setItem('pharmacyConfigCache', JSON.stringify(cfgRes.data)).catch(() => {});
        }
      })
      .catch((e) => console.error('Failed to fetch pharmacy config:', e.message));

    const contentCfgPromise = api.get('/content/settings')
      .then((cRes) => {
        if (cRes?.data?.contact_phone) {
          setContactPhone(cRes.data.contact_phone);
        }
      })
      .catch(() => {});

    const profilePromise = user
      ? api.get('/users/profile')
          .then((prof) => {
            if (Array.isArray(prof.data?.savedAddresses) && prof.data.savedAddresses.length > 0) {
              setSavedAddresses(prof.data.savedAddresses);
              setShipping(prev => (prev.zip ? prev : { ...prev, ...prof.data.savedAddresses[0] }));
              AsyncStorage.setItem('savedAddresses', JSON.stringify(prof.data.savedAddresses)).catch(() => {});
            }
          })
          .catch(() => {})
      : Promise.resolve();

    await Promise.all([localPromise, cfgPromise, contentCfgPromise, profilePromise]);
  }, [user]);

  const fetchHistory = useCallback(async () => {
    try {
      const gMobile = guestMobile || (await AsyncStorage.getItem('guestMobile')) || '';
      if (!user && !gMobile) return;

      const cacheKey = user?._id ? `med_history_${user._id}` : `med_history_guest_${gMobile}`;
      AsyncStorage.getItem(cacheKey)
        .then((cached) => {
          if (!cached) return;
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed?.prescriptions)) setPrescriptions(parsed.prescriptions);
          if (Array.isArray(parsed?.orders)) setOrders(parsed.orders);
        })
        .catch(() => {});

      const [rxRes, ordRes] = await Promise.all([
        user ? api.get('/prescriptions/my') : api.get(`/prescriptions/guest-history/${gMobile}`),
        user ? api.get('/orders/my') : api.get(`/orders/guest-history/${gMobile}`)
      ]);
      const nextRx = Array.isArray(rxRes.data) ? rxRes.data : [];
      const nextOrd = Array.isArray(ordRes.data) ? ordRes.data : [];
      setPrescriptions(nextRx);
      setOrders(nextOrd);
      AsyncStorage.setItem(cacheKey, JSON.stringify({ prescriptions: nextRx, orders: nextOrd })).catch(() => {});
    } catch (e) {
      console.error('Failed to fetch medicine history:', e.message);
    }
  }, [user, guestMobile]);

  useEffect(() => {
    loadInitialData();
    fetchHistory();
  }, [loadInitialData, fetchHistory]);

  const handleReorderOrder = useCallback((ord) => {
    if (!ord) return;
    if (ord.shippingAddress) {
      setShipping((prev) => ({
        ...prev,
        street: ord.shippingAddress.street || prev.street,
        city: ord.shippingAddress.city || ord.shippingAddress.villageName || prev.city,
        villageName: ord.shippingAddress.villageName || ord.shippingAddress.city || prev.villageName,
        state: ord.shippingAddress.state || prev.state || 'Rajasthan',
        zip: ord.shippingAddress.zip || prev.zip,
        phone: ord.shippingAddress.phone || prev.phone,
        deliveryMode: ord.deliveryMode || prev.deliveryMode
      }));
    }
    if (ord.prescription) {
      const rxObj = typeof ord.prescription === 'object'
        ? ord.prescription
        : { _id: ord.prescription, image: null };
      setSelectedPastRx(rxObj);
      setPickedImages([]);
    }
    if (ord.courseDays) setCourseDays(String(ord.courseDays));
    if (ord.rghsTid?.isRghsTid) {
      setIsRghsTid(true);
      setRghsTidId(ord.rghsTid.tidNumber || '');
    } else {
      setIsRghsTid(false);
      setRghsTidId('');
    }
    setActiveTab('new');
    setStep(1);
    setTimeout(() => mainScrollRef.current?.scrollTo({ y: 0, animated: true }), 100);
  }, []);

  const appliedReorderRef = useRef(null);
  useEffect(() => {
    if (reorderOrderId && orders.length > 0 && appliedReorderRef.current !== reorderOrderId) {
      const matched = orders.find((o) => String(o._id) === String(reorderOrderId));
      if (matched) {
        appliedReorderRef.current = reorderOrderId;
        handleReorderOrder(matched);
      }
    }
  }, [reorderOrderId, orders, handleReorderOrder]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadInitialData(), fetchHistory()]);
    setRefreshing(false);
  };

  // 2-level PIN -> Villages helpers (strictly 6-digit numeric rule)
  const cleanZip = String(shipping.zip || '').trim();
  const isSixDigitPin = /^\d{6}$/.test(cleanZip);

  const fromAcceptedPins = String(pharmacyConfig?.acceptedPincodes || '')
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  const acceptedPins = fromAcceptedPins.length > 0
    ? fromAcceptedPins
    : (pharmacyConfig?.pincodeVillages || []).map(m => String(m.pincode || '').trim()).filter(Boolean);

  const pvList = Array.isArray(pharmacyConfig?.pincodeVillages) ? pharmacyConfig.pincodeVillages : [];
  const matchedPinRows = isSixDigitPin
    ? pvList.filter(m => String(m.pincode || '').trim() === cleanZip)
    : [];

  const pinVillageOptions = !isSixDigitPin
    ? []
    : matchedPinRows.length > 0
      ? [...new Set(matchedPinRows.flatMap(m => String(m.villages || '').split(',').map(v => v.trim()).filter(Boolean)))]
      : pvList.length === 0 && pharmacyConfig?.serviceableVillages
        ? String(pharmacyConfig.serviceableVillages).split(',').map(v => v.trim()).filter(Boolean)
        : [];

  const isPinServiceable = !isSixDigitPin || acceptedPins.length === 0 || acceptedPins.includes(cleanZip);

  const googleMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '';

  const applyParsedAddress = (street, city, state, zip) => {
    const cleanDetectedZip = String(zip || '').replace(/\D/g, '').slice(0, 6);
    let matchedVillage = city || '';
    if (/^\d{6}$/.test(cleanDetectedZip)) {
      const pinRows = (pharmacyConfig?.pincodeVillages || []).filter(
        pv => String(pv.pincode || '').trim() === cleanDetectedZip
      );
      const vList = [...new Set(pinRows.flatMap(m => String(m.villages || '').split(',').map(v => v.trim()).filter(Boolean)))];
      if (vList.length > 0) {
        const found = vList.find(
          v => (city || '').toLowerCase().includes(v.toLowerCase()) || v.toLowerCase().includes((city || '').toLowerCase())
        );
        matchedVillage = found || vList[0];
      }
    }
    setShipping(prev => ({
      ...prev,
      street: street || prev.street,
      city: matchedVillage || city || prev.city,
      villageName: matchedVillage || prev.villageName,
      state: state || prev.state || 'Rajasthan',
      zip: cleanDetectedZip || prev.zip
    }));
  };

  const handleStreetChange = (val) => {
    setShipping(prev => ({ ...prev, street: val }));
    if (streetDebounceRef.current) clearTimeout(streetDebounceRef.current);
    if (!val || val.trim().length < 3 || !googleMapsKey) {
      setStreetSuggestions([]);
      return;
    }
    streetDebounceRef.current = setTimeout(async () => {
      try {
        const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(val)}&components=country:in&key=${googleMapsKey}`;
        const res = await fetch(url);
        const data = await res.json();
        if (data.status === 'OK' && Array.isArray(data.predictions)) {
          setStreetSuggestions(data.predictions.slice(0, 5));
        } else {
          setStreetSuggestions([]);
        }
      } catch {
        setStreetSuggestions([]);
      }
    }, 350);
  };

  const handleSelectSuggestion = async (placeId) => {
    if (!googleMapsKey) return;
    try {
      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=address_components,formatted_address&key=${googleMapsKey}`;
      const res = await fetch(url);
      const data = await res.json();
      const place = data.result;
      if (data.status === 'OK' && place) {
        let city = '';
        let state = '';
        let zip = '';
        (place.address_components || []).forEach(c => {
          if (c.types.includes('locality')) city = c.long_name;
          else if (c.types.includes('sublocality_level_1') && !city) city = c.long_name;
          if (c.types.includes('administrative_area_level_1')) state = c.long_name;
          if (c.types.includes('postal_code')) zip = c.long_name;
        });
        const cleanStreet = extractCleanStreet(place.address_components || [], place.formatted_address, { city, state, zip });
        applyParsedAddress(cleanStreet, city, state, zip);
      }
    } catch (e) {
      console.error('Place details error:', e.message);
    } finally {
      setStreetSuggestions([]);
    }
  };

  const handleDetectLocation = async () => {
    if (!googleMapsKey) {
      Alert.alert('Unavailable', 'Google Maps key not configured.');
      return;
    }
    setIsDetecting(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          isHindi ? 'अनुमति आवश्यक' : 'Permission Required',
          isHindi ? 'लोकेशन पता करने के लिए अनुमति दें।' : 'Please allow location permission to auto-fill your address.'
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { latitude, longitude } = pos.coords;
      const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${googleMapsKey}`);
      const data = await res.json();
      if (data.status === 'OK' && data.results?.[0]) {
        const result = data.results[0];
        let city = '';
        let state = '';
        let zip = '';
        (result.address_components || []).forEach(c => {
          if (c.types.includes('locality')) city = c.long_name;
          else if (c.types.includes('sublocality_level_1') && !city) city = c.long_name;
          else if (c.types.includes('postal_town') && !city) city = c.long_name;
          else if (c.types.includes('administrative_area_level_2') && !city) city = c.long_name;
          if (c.types.includes('administrative_area_level_1')) state = c.long_name;
          if (c.types.includes('postal_code')) zip = c.long_name;
        });
        const cleanStreet = extractCleanStreet(result.address_components || [], result.formatted_address, { city, state, zip });
        applyParsedAddress(cleanStreet, city, state, zip);
        setStreetSuggestions([]);
      } else {
        Alert.alert('Error', isHindi ? 'पता प्राप्त नहीं हो सका।' : 'Could not fetch address from location.');
      }
    } catch (e) {
      Alert.alert('Error', isHindi ? 'लोकेशन प्राप्त करने में समस्या।' : 'Failed to detect location.');
    } finally {
      setIsDetecting(false);
    }
  };

  const getContactTiming = () => {
    const hour = new Date().getHours();
    if (hour >= 21 || hour < 8) {
      return {
        isNight: true,
        text: isHindi
          ? (pharmacyConfig?.nightTimeContactTextHi || pharmacyConfig?.nightTimeContactText || 'फाउंडेशन आपसे सुबह 8:30 बजे संपर्क करेगा')
          : (pharmacyConfig?.nightTimeContactText || 'Foundation will contact you at 8:30 AM')
      };
    }
    return {
      isNight: false,
      text: isHindi
        ? (pharmacyConfig?.dayTimeContactTextHi || pharmacyConfig?.dayTimeContactText || 'फार्मासिस्ट आपसे 10-20 मिनट में संपर्क करेगा')
        : (pharmacyConfig?.dayTimeContactText || 'Pharmacist will contact you in 10-20 minutes')
    };
  };

  const pickImage = async (useCamera) => {
    try {
      const remaining = 3 - pickedImages.length;
      if (remaining <= 0) {
        Alert.alert(isHindi ? 'सीमा पूर्ण' : 'Limit Reached', isHindi ? 'अधिकतम 3 फोटो ही अपलोड किए जा सकते हैं।' : 'Maximum 3 prescription photos allowed.');
        return;
      }

      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(isHindi ? 'अनुमति आवश्यक' : 'Permission Required', isHindi ? 'कैमरा उपयोग करने की अनुमति दें।' : 'Please allow camera access.');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.8
        });
        if (!res.canceled && res.assets?.[0]) {
          const asset = res.assets[0];
          setPickedImages(prev => [
            ...prev,
            {
              uri: asset.uri,
              name: asset.fileName || `prescription_${Date.now()}.jpg`,
              type: asset.mimeType || 'image/jpeg'
            }
          ].slice(0, 3));
          setSelectedPastRx(null);
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(isHindi ? 'अनुमति आवश्यक' : 'Permission Required', isHindi ? 'गैलरी की अनुमति दें।' : 'Please allow gallery access.');
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsMultipleSelection: true,
          selectionLimit: remaining,
          quality: 0.8
        });
        if (!res.canceled && Array.isArray(res.assets) && res.assets.length > 0) {
          const added = res.assets.slice(0, remaining).map((asset, i) => ({
            uri: asset.uri,
            name: asset.fileName || `prescription_${Date.now()}_${i}.jpg`,
            type: asset.mimeType || 'image/jpeg'
          }));
          setPickedImages(prev => [...prev, ...added].slice(0, 3));
          setSelectedPastRx(null);
        }
      }
    } catch (e) {
      Alert.alert('Error', 'Could not select image.');
    }
  };

  const handleNextFromStep1 = () => {
    const zip = shipping.zip.trim();
    if (!zip || zip.length !== 6) {
      Alert.alert(isHindi ? 'अमान्य पिन कोड' : 'Invalid PIN Code', isHindi ? 'कृपया 6 अंकों का पिन कोड दर्ज करें।' : 'Please enter a valid 6-digit PIN code.');
      return;
    }
    if (!isPinServiceable) {
      Alert.alert(
        isHindi ? 'सेवा उपलब्ध नहीं' : 'Area Not Serviceable',
        pharmacyConfig?.unserviceableNotice || 'Service is not available in this PIN code yet.'
      );
      return;
    }
    if (pinVillageOptions.length > 0 && !shipping.villageName && !shipping.city) {
      Alert.alert(isHindi ? 'गाँव / शहर चुनें' : 'Select Village / City', isHindi ? 'कृपया सूची से अपना गाँव या शहर चुनें।' : 'Please select your village or city.');
      return;
    }
    if (!shipping.street.trim()) {
      Alert.alert(isHindi ? 'पता आवश्यक है' : 'Address Required', isHindi ? 'कृपया गली / घर का पता लिखें।' : 'Please enter your street/house address.');
      return;
    }
    const phone = (shipping.phone || user?.mobile || '').trim();
    if (!/^\d{10}$/.test(phone)) {
      Alert.alert(isHindi ? 'मोबाइल नंबर' : 'Mobile Required', isHindi ? 'कृपया 10 अंकों का मोबाइल नंबर दर्ज करें।' : 'Please enter a valid 10-digit delivery mobile number.');
      return;
    }
    setStep(2);
  };

  const handleSubmitPrescription = async () => {
    if (pickedImages.length === 0 && !selectedPastRx) {
      Alert.alert(isHindi ? 'पर्ची अपलोड करें' : 'Prescription Required', isHindi ? 'कृपया डॉक्टर की पर्ची की फोटो अपलोड करें।' : 'Please upload a prescription photo.');
      return;
    }
    const effectiveGuestMobile = guestMobile.trim() || shipping.phone.trim();
    const effectiveGuestName = guestName.trim() || 'Guest Patient';
    if (!user && !/^\d{10}$/.test(effectiveGuestMobile)) {
      Alert.alert(isHindi ? 'मोबाइल नंबर आवश्यक' : 'Mobile Required', isHindi ? 'कृपया पते में 10 अंकों का मोबाइल नंबर लिखें।' : 'Please enter a valid 10-digit mobile number in the Address step.');
      return;
    }
    if (pharmacyConfig?.faqs?.length > 0) {
      const missing = pharmacyConfig.faqs.find(f => !faqAnswers[f.id]?.trim());
      if (missing) {
        Alert.alert(isHindi ? 'उत्तर आवश्यक' : 'Answer Required', isHindi ? (missing.question_hi || missing.question) : missing.question);
        return;
      }
    }

    setLoading(true);
    try {
      const formData = new FormData();
      pickedImages.slice(0, 3).forEach((img) => {
        formData.append('prescription', {
          uri: Platform.OS === 'ios' ? img.uri.replace('file://', '') : img.uri,
          name: img.name,
          type: img.type
        });
      });
      if (selectedPastRx) formData.append('reusedPrescriptionId', selectedPastRx._id);
      if (notes.trim()) formData.append('notes', notes.trim());
      formData.append('courseDays', String(Number(courseDays) > 0 ? Number(courseDays) : 15));
      formData.append('needAllMedicines', needAllMedicines ? 'ALL' : 'PARTIAL');
      formData.append('isRghsTid', isRghsTid ? 'true' : 'false');
      if (isRghsTid && rghsTidId.trim()) {
        formData.append('rghsTidId', rghsTidId.trim());
      }
      formData.append('deliveryMode', shipping.deliveryMode || 'Bus / Partner Shop Pickup');
      formData.append('pickupPreference', (shipping.deliveryMode || 'Bus / Partner Shop Pickup') === 'Bus / Partner Shop Pickup' ? pickupPreference : 'Partner Shop');

      const ansArr = (pharmacyConfig?.faqs || [])
        .filter(f => faqAnswers[f.id])
        .map(f => ({ question: f.question, answer: faqAnswers[f.id] }));
      if (ansArr.length > 0) formData.append('faqAnswers', JSON.stringify(ansArr));

      const finalPhone = shipping.phone.trim() || user?.mobile || effectiveGuestMobile;
      const finalShipping = {
        ...shipping,
        city: shipping.city || shipping.villageName,
        phone: finalPhone
      };
      formData.append('shippingAddress', JSON.stringify(finalShipping));

      if (!user) {
        formData.append('guestName', effectiveGuestName);
        formData.append('guestMobile', effectiveGuestMobile);
        await AsyncStorage.setItem('guestMobile', effectiveGuestMobile);
      } else {
        api.post('/users/profile/addresses', finalShipping).catch(() => { });
      }

      await api.post('/prescriptions', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const updatedSaved = [finalShipping, ...savedAddresses.filter(a => a.street !== finalShipping.street)].slice(0, 5);
      setSavedAddresses(updatedSaved);
      await AsyncStorage.setItem('savedAddresses', JSON.stringify(updatedSaved));

      setPickedImages([]);
      setSelectedPastRx(null);
      setNotes('');
      setStep(1);
      setPostUploadVisible(true);
      fetchHistory();
    } catch (e) {
      Alert.alert('Upload Failed', e.response?.data?.message || 'Could not submit prescription.');
    } finally {
      setLoading(false);
    }
  };

  // Checkout Billing Helpers (aligned with backend: delivery deferred to 2nd payment for advance orders)
  const calcRxTotals = (rx) => {
    const items = rx?.verifiedItems || [];
    const inStockSub = items
      .filter(i => i.fulfillmentStatus !== 'Shortlisted' && (i.isAvailable !== false || Number(i.price) > 0))
      .reduce((s, i) => s + (Number(i.price) || 0), 0);
    const shortlistedTotal = items
      .filter(i => i.fulfillmentStatus === 'Shortlisted' && Number(i.price) > 0)
      .reduce((s, i) => s + (Number(i.price) || 0), 0);
    const hasShortlisted = shortlistedTotal > 0 || items.some(i => i.fulfillmentStatus === 'Shortlisted');
    const rawSub = inStockSub + shortlistedTotal;
    const shortlistedAdv = Number((shortlistedTotal * 0.5).toFixed(2));
    const sub = inStockSub + shortlistedAdv;

    let dFee = 0;
    if (sub > 0) {
      if (rx?.deliveryMode === 'Home Delivery') {
        dFee = delhiveryQuote.estimatedCharge !== null ? Number(delhiveryQuote.estimatedCharge) : 0;
      } else if (pharmacyConfig) {
        const addr = rx?.pendingShippingAddress?.street ? rx.pendingShippingAddress : shipping;
        const targetPin = String(addr?.zip || '').trim();
        const targetVillage = String(addr?.villageName || addr?.city || '').trim().toLowerCase();
        const rowHasVillage = (row, vilLower) =>
          Boolean(vilLower) && String(row?.villages || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean).includes(vilLower);
        const hasValidCharge = (row) =>
          row && row.deliveryCharge !== undefined && row.deliveryCharge !== null && row.deliveryCharge !== '' && !Number.isNaN(Number(row.deliveryCharge));
        let matched = targetPin && targetVillage
          ? pvList.find(r => String(r?.pincode || '').trim() === targetPin && rowHasVillage(r, targetVillage) && hasValidCharge(r))
          : null;
        if (!matched && targetVillage) matched = pvList.find(r => rowHasVillage(r, targetVillage) && hasValidCharge(r));
        if (!matched && targetPin) {
          const pinRows = pvList.filter(r => String(r?.pincode || '').trim() === targetPin && hasValidCharge(r));
          if (pinRows.length === 1) matched = pinRows[0];
        }
        if (matched) {
          dFee = Number(matched.deliveryCharge);
        } else if (pharmacyConfig.deliveryChargeType === 'flat') {
          dFee = Number(pharmacyConfig.flatDeliveryCharge) || 0;
        } else if (sub < (pharmacyConfig.percentDeliveryThreshold || 0)) {
          dFee = sub * ((pharmacyConfig.percentDeliveryBelowThreshold || 0) / 100);
        } else {
          dFee = sub * ((pharmacyConfig.percentDeliveryAboveThreshold || 0) / 100);
        }
      }
    }

    const totalBase = rawSub + dFee;
    const pFee = totalBase > 0 ? Number((totalBase * ((pharmacyConfig?.platformFeePercent || 0) / 100)).toFixed(2)) : 0;
    const firstPaymentDelivery = hasShortlisted ? 0 : dFee;
    const payableNow = Number((sub + pFee + firstPaymentDelivery).toFixed(2));
    const remainingOnArrival = Number(Math.max(0, (shortlistedTotal - shortlistedAdv) + (hasShortlisted ? dFee : 0)).toFixed(2));
    return { inStockSub, shortlistedTotal, shortlistedAdv, hasShortlisted, sub, pFee, dFee, payableNow, remainingOnArrival };
  };

  const isPartnerCodEligible = (addr) => {
    if (checkoutRx?.deliveryMode === 'Home Delivery') return false;
    if (pharmacyConfig?.allowPartnerCod !== true) return false;
    const locs = String(pharmacyConfig?.partnerCodLocations || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!locs.length) return false;
    const pin = String(addr?.zip || '').trim().toLowerCase();
    const vil = String(addr?.villageName || '').trim().toLowerCase();
    const city = String(addr?.city || '').trim().toLowerCase();
    return Boolean((pin && locs.includes(pin)) || (vil && locs.includes(vil)) || (city && locs.includes(city)));
  };

  const handleApproveProvision = async (rx) => {
    setCheckoutLoading(true);
    try {
      await api.post(`/prescriptions/${rx._id}/approve-provision`);
      await fetchHistory();
      setCheckoutRx(prev => (prev ? { ...prev, userApproved: true } : null));
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to approve provision bill');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handlePayPrescription = async (rx) => {
    const addr = rx.pendingShippingAddress?.street ? rx.pendingShippingAddress : shipping;
    if ((rx?.deliveryMode || shipping.deliveryMode) === 'Home Delivery') {
      const cleanPin = String(addr?.zip || '').replace(/\D/g, '');
      if (cleanPin.length !== 6) {
        Alert.alert(
          isHindi ? 'गलत पिनकोड' : 'Invalid Pincode',
          isHindi ? 'होम डिलीवरी के लिए कृपया 6 अंकों का सही पिनकोड दर्ज करें।' : 'Please enter a valid 6-digit pincode for Home Delivery.'
        );
        return;
      }
      if (delhiveryQuote.serviceable === false || delhiveryQuote.error) {
        Alert.alert(
          isHindi ? 'पिनकोड उपलब्ध नहीं' : 'Unserviceable Pincode',
          delhiveryQuote.error || (isHindi ? 'इस पिनकोड पर Delhivery सेवा उपलब्ध नहीं है।' : 'Delhivery does not service this pincode.')
        );
        return;
      }
    }
    const totals = calcRxTotals(rx);
    setCheckoutLoading(true);
    try {
      if (paymentMethod === 'PARTNER_COD') {
        await api.post(`/prescriptions/${rx._id}/approve`, {
          shippingAddress: addr,
          paymentMethod: 'PARTNER_COD'
        });
        setCheckoutRx(null);
        setPaymentSuccessInfo({ amount: totals.payableNow, timing: getContactTiming() });
        fetchHistory();
        return;
      }

      const { data: rzpOrder } = await api.post('/payment/create-order', {
        amount: totals.payableNow,
        prescriptionId: rx._id,
        type: 'prescription',
        userId: user?._id || rx.user?._id,
        email: user?.email || 'guest@dharmarth.org',
        contact: addr?.phone || user?.mobile || guestMobile,
        shippingAddress: addr,
        deliveryMode: rx?.deliveryMode || shipping.deliveryMode || 'Bus / Partner Shop Pickup'
      });

      const options = {
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || 'INR',
        name: 'The Dharmarth Medical Foundation',
        description: `Medicine Order #${rx._id.slice(-6).toUpperCase()}`,
        order_id: rzpOrder.order_id,
        prefill: {
          name: user?.name || rx.guestName || '',
          contact: addr?.phone || user?.mobile || guestMobile || ''
        },
        theme: { color: '#00bfa5' }
      };

      const rzpRes = await RazorpayCheckout.open(options);
      const { data: verifyRes } = await api.post('/payment/verify-payment', {
        razorpay_order_id: rzpRes.razorpay_order_id || rzpOrder.order_id,
        razorpay_payment_id: rzpRes.razorpay_payment_id,
        razorpay_signature: rzpRes.razorpay_signature
      });

      if (verifyRes.success) {
        setCheckoutRx(null);
        setPaymentSuccessInfo({ amount: totals.payableNow, timing: getContactTiming() });
        fetchHistory();
      } else {
        Alert.alert('Verification Failed', 'Could not verify payment.');
      }
    } catch (e) {
      const msg = formatRazorpayError(e);
      if (msg) Alert.alert('Payment Error', msg);
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handlePayPendingBalance = async (order) => {
    const balanceDue = Number(order?.advancePaymentDetails?.balanceDue) || 0;
    if (!order || balanceDue <= 0) return;
    setPayingOrderId(order._id);
    try {
      const { data: rzpOrder } = await api.post('/payment/create-order', {
        amount: balanceDue,
        orderId: order._id,
        type: 'order_balance',
        userId: order.user?._id || order.user,
        email: user?.email || 'guest@dharmarth.org',
        contact: order.shippingAddress?.phone || user?.mobile || guestMobile
      });

      const options = {
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || 'INR',
        name: 'The Dharmarth Medical Foundation',
        description: `Pending Balance for Order #${order._id.slice(-6).toUpperCase()}`,
        order_id: rzpOrder.order_id,
        prefill: {
          name: user?.name || '',
          contact: order.shippingAddress?.phone || user?.mobile || ''
        },
        theme: { color: '#d97706' }
      };

      const rzpRes = await RazorpayCheckout.open(options);
      const { data: verifyRes } = await api.post('/payment/verify-payment', {
        razorpay_order_id: rzpRes.razorpay_order_id || rzpOrder.order_id,
        razorpay_payment_id: rzpRes.razorpay_payment_id,
        razorpay_signature: rzpRes.razorpay_signature
      });

      if (verifyRes.success) {
        Alert.alert(isHindi ? 'भुगतान सफल' : 'Payment Successful', isHindi ? 'शेष राशि का भुगतान पूरा हो गया है!' : 'Pending balance paid successfully!');
        fetchHistory();
      }
    } catch (e) {
      const msg = formatRazorpayError(e);
      if (msg) Alert.alert('Payment Error', msg);
    } finally {
      setPayingOrderId(null);
    }
  };

  const handleSelectBalanceCod = async (order) => {
    setPayingOrderId(order._id);
    try {
      await api.post(`/orders/public/${order._id}/balance-partner-cod`);
      Alert.alert('Partner COD Selected', isHindi ? 'शेष राशि दुकान पर नकद जमा करें।' : 'Selected Partner COD for remaining balance.');
      fetchHistory();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to select Partner COD.');
    } finally {
      setPayingOrderId(null);
    }
  };

  const pastVerifiedPrescriptions = prescriptions.filter(p => p.image && ['Verified', 'Ordered'].includes(p.status));

  return (
    <SafeAreaView style={styles.container}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color="#1e293b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isHindi ? 'ऑनलाइन दवा ऑर्डर' : 'Order Medicine'}</Text>
        <View style={{ width: 32 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'new' && styles.tabBtnActive]}
          onPress={() => setActiveTab('new')}
        >
          <Text style={[styles.tabText, activeTab === 'new' && styles.tabTextActive]}>
            {isHindi ? 'नया ऑर्डर' : 'New Order'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'history' && styles.tabBtnActive]}
          onPress={() => { setActiveTab('history'); fetchHistory(); }}
        >
          <Text style={[styles.tabText, activeTab === 'history' && styles.tabTextActive]}>
            {isHindi ? `मेरे ऑर्डर (${orders.length + prescriptions.length})` : `My Orders (${orders.length + prescriptions.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {paymentSuccessInfo && (
        <View style={styles.successBanner}>
          <Ionicons name="checkmark-circle" size={22} color="#16a34a" />
          <View style={{ flex: 1 }}>
            <Text style={styles.successBannerTitle}>
              {isHindi ? `भुगतान सफल (₹${paymentSuccessInfo.amount.toFixed(2)})` : `Payment Successful (₹${paymentSuccessInfo.amount.toFixed(2)})`}
            </Text>
            <Text style={styles.successBannerSub}>{paymentSuccessInfo.timing.text}</Text>
          </View>
          <TouchableOpacity onPress={() => setPaymentSuccessInfo(null)}>
            <Ionicons name="close" size={18} color="#166534" />
          </TouchableOpacity>
        </View>
      )}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 24}
      >
        <ScrollView
          ref={mainScrollRef}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 90 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#00bfa5']} />}
        >
          {activeTab === 'new' ? (
            <View style={styles.card}>
              {/* Step Indicator */}
              <View style={styles.stepBar}>
                {[1, 2, 3, 4, 5].map(s => (
                  <View key={s} style={[styles.stepDot, step >= s && styles.stepDotActive]}>
                    <Text style={[styles.stepDotText, step >= s && { color: '#fff' }]}>{s}</Text>
                  </View>
                ))}
              </View>

              {/* STEP 1: ADDRESS */}
              {step === 1 && (
                <View>
                  <Text style={styles.stepTitle}>{isHindi ? '1. डिलीवरी का पता' : '1. Delivery Address'}</Text>
 
                  {savedAddresses.length > 0 && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                      {savedAddresses.map((addr, idx) => (
                        <TouchableOpacity
                          key={idx}
                          style={styles.savedChip}
                          onPress={() => setShipping(prev => ({ ...prev, ...addr }))}
                        >
                          <Ionicons name="location" size={14} color="#0284c7" />
                          <Text style={styles.savedChipText}>
                            {isHindi ? `पता ${idx + 1}` : `Add ${idx + 1}`}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}

                  <Text style={styles.label}>{isHindi ? 'पूरा पता (गली / मोहल्ला / मकान नं.) *' : 'Street / House Address *'}</Text>
                  <View style={styles.streetRow}>
                    <TextInput
                      style={[styles.input, { flex: 1, marginBottom: 0 }]}
                      value={shipping.street}
                      onChangeText={handleStreetChange}
                      placeholder={isDetecting
                        ? (isHindi ? 'लोकेशन खोजी जा रही है...' : 'Detecting location...')
                        : (isHindi ? 'जैसे: नया बाजार, सुजानगढ़ रोड' : 'House/Plot No, Street, Landmark...')}
                    />
                    <TouchableOpacity
                      style={styles.detectBtn}
                      onPress={handleDetectLocation}
                      disabled={isDetecting}
                    >
                      {isDetecting ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="locate" size={15} color="#fff" />
                          <Text style={styles.detectBtnText}>{isHindi ? 'पता लगाएं' : 'Detect'}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>

                  {streetSuggestions.length > 0 && (
                    <View style={styles.suggestionsBox}>
                      {streetSuggestions.map((sug) => (
                        <TouchableOpacity
                          key={sug.place_id}
                          style={styles.suggestionItem}
                          onPress={() => handleSelectSuggestion(sug.place_id)}
                        >
                          <Ionicons name="location-outline" size={16} color="#0284c7" style={{ marginTop: 2 }} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.suggestionMain}>{sug.structured_formatting?.main_text || sug.description}</Text>
                            {Boolean(sug.structured_formatting?.secondary_text) && (
                              <Text style={styles.suggestionSub}>{sug.structured_formatting.secondary_text}</Text>
                            )}
                          </View>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <Text style={[styles.label, { marginTop: 12 }]}>{isHindi ? 'पिन कोड (PIN Code) *' : 'PIN Code *'}</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="number-pad"
                    maxLength={6}
                    autoComplete="off"
                    importantForAutofill="no"
                    textContentType="none"
                    value={shipping.zip}
                    onChangeText={(val) => {
                      const nextZip = val.replace(/\D/g, '').slice(0, 6);
                      let autoVillage = '';
                      if (/^\d{6}$/.test(nextZip)) {
                        const pinRows = pvList.filter(pv => String(pv.pincode || '').trim() === nextZip);
                        const vList = pinRows.length > 0
                          ? [...new Set(pinRows.flatMap(m => String(m.villages || '').split(',').map(v => v.trim()).filter(Boolean)))]
                          : pvList.length === 0 && pharmacyConfig?.serviceableVillages
                            ? String(pharmacyConfig.serviceableVillages).split(',').map(v => v.trim()).filter(Boolean)
                            : [];
                        if (vList.length > 0) autoVillage = vList[0];
                      }
                      setShipping(prev => ({ ...prev, zip: nextZip, villageName: autoVillage, city: autoVillage }));
                    }}
                    placeholder="e.g. 331502"
                  />

                  {isSixDigitPin && !isPinServiceable && (
                    <View style={styles.warnBox}>
                      <Text style={styles.warnText}>
                        {pharmacyConfig?.unserviceableNotice || 'Service is not available in this PIN code yet.'}
                      </Text>
                    </View>
                  )}

                  {isSixDigitPin && isPinServiceable && pinVillageOptions.length > 0 && (
                    <View style={{ marginBottom: 12, backgroundColor: '#f0fdf4', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#bbf7d0' }}>
                      <Text style={[styles.label, { color: '#166534' }]}>
                        {isHindi ? `गाँव / शहर चुनें (पिन ${cleanZip} के लिए) *` : `Select Village / City (For PIN ${cleanZip}) *`}
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {pinVillageOptions.map((vil) => {
                          const active = shipping.villageName === vil || shipping.city === vil;
                          return (
                            <TouchableOpacity
                              key={vil}
                              style={[styles.choiceChip, active && styles.choiceChipActive]}
                              onPress={() => setShipping(prev => ({ ...prev, villageName: vil, city: vil }))}
                            >
                              <Text style={[styles.choiceChipText, active && { color: '#fff' }]}>{vil}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}

                  <Text style={styles.label}>{isHindi ? ' आपके मोबाइल नंबर *' : 'Your Mobile Number *'}</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="phone-pad"
                    maxLength={10}
                    autoComplete="off"
                    importantForAutofill="no"
                    textContentType="none"
                    value={shipping.phone}
                    onChangeText={(val) => setShipping(prev => ({ ...prev, phone: val.replace(/\D/g, '') }))}
                    placeholder="10-digit mobile"
                  />

                  <TouchableOpacity style={styles.primaryBtn} onPress={handleNextFromStep1}>
                    <Text style={styles.primaryBtnText}>{isHindi ? 'आगे बढ़ें' : 'Next'}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* STEP 2: UPLOAD PRESCRIPTION */}
              {step === 2 && (
                <View>
                  <Text style={styles.stepTitle}>
                    {isHindi ? `2. डॉक्टर की पर्ची अपलोड करें (${pickedImages.length}/3)` : `2. Upload Prescription (${pickedImages.length}/3)`}
                  </Text>

                  {/* Order Medicine by Phone Card (shows unavailable notice outside admin-configured service hours) */}
                  {(() => {
                    const h = new Date().getHours();
                    const startH = Number(pharmacyConfig?.phoneOrderStartHour ?? 9);
                    const endH = Number(pharmacyConfig?.phoneOrderEndHour ?? 19);
                    const isServiceHours = startH <= endH ? (h >= startH && h < endH) : (h >= startH || h < endH);
                    const fmtHour = (hr) => (hr === 0 ? '12 AM' : hr < 12 ? `${hr} AM` : hr === 12 ? '12 PM' : `${hr - 12} PM`);
                    const dialNumber = String(contactPhone || '8306305569').replace(/\s+/g, '');

                    if (!isServiceHours) {
                      return (
                        <View style={{ marginBottom: 14 }}>
                          <View
                            style={{
                              borderRadius: 12,
                              backgroundColor: '#f8fafc',
                              borderWidth: 1.5,
                              borderStyle: 'dashed',
                              borderColor: '#cbd5e1',
                              padding: 12,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10
                            }}
                          >
                            <View
                              style={{
                                width: 36,
                                height: 36,
                                borderRadius: 18,
                                backgroundColor: '#fef3c7',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              <Ionicons name="time-outline" size={18} color="#b45309" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontWeight: '800', fontSize: 13, color: '#1e293b', marginBottom: 2 }}>
                                {isHindi ? 'कॉल विकल्प अभी उपलब्ध नहीं है' : 'Call option is not available now'}
                              </Text>
                              <Text style={{ fontSize: 12, color: '#64748b', fontWeight: '600' }}>
                                {isHindi
                                  ? `उपलब्ध समय: ${fmtHour(startH)} - ${fmtHour(endH)}`
                                  : `Available time: ${fmtHour(startH)} - ${fmtHour(endH)}`}
                              </Text>
                            </View>
                          </View>
                        </View>
                      );
                    }

                    return (
                      <View style={{ marginBottom: 14 }}>
                        <View
                          style={{
                            borderRadius: 14,
                            backgroundColor: '#f0fdf4',
                            borderWidth: 1.5,
                            borderColor: '#86efac',
                            padding: 14,
                            alignItems: 'center'
                          }}
                        >
                          <View
                            style={{
                              width: 40,
                              height: 40,
                              borderRadius: 20,
                              backgroundColor: '#dcfce7',
                              alignItems: 'center',
                              justifyContent: 'center',
                              marginBottom: 8
                            }}
                          >
                            <Ionicons name="call" size={20} color="#16a34a" />
                          </View>
                          <Text style={{ fontWeight: '800', fontSize: 15, color: '#0f172a', marginBottom: 3 }}>
                            {isHindi ? 'फोन पर दवाई ऑर्डर करें' : 'Order Medicine by Phone'}
                          </Text>
                          <Text style={{ fontSize: 12, color: '#475569', textAlign: 'center', marginBottom: 10 }}>
                            {isHindi
                              ? `फार्मासिस्ट उपलब्ध हैं (${fmtHour(startH)} - ${fmtHour(endH)})`
                              : `Pharmacists available now (${fmtHour(startH)} - ${fmtHour(endH)})`}
                          </Text>
                          <TouchableOpacity
                            onPress={() => Linking.openURL(`tel:${dialNumber}`)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              backgroundColor: '#16a34a',
                              paddingVertical: 10,
                              paddingHorizontal: 18,
                              borderRadius: 10,
                              width: '100%'
                            }}
                          >
                            <Ionicons name="call" size={16} color="#fff" />
                            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                              {isHindi ? `कॉल करें: ${contactPhone || '8306305569'}` : `Call: ${contactPhone || '8306305569'}`}
                            </Text>
                          </TouchableOpacity>
                        </View>

                        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 }}>
                          <View style={{ flex: 1, height: 1, backgroundColor: '#e2e8f0' }} />
                          <Text style={{ fontSize: 11, fontWeight: '800', color: '#94a3b8' }}>
                            {isHindi ? 'या (OR)' : 'OR'}
                          </Text>
                          <View style={{ flex: 1, height: 1, backgroundColor: '#e2e8f0' }} />
                        </View>
                      </View>
                    );
                  })()}

                  <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
                    <TouchableOpacity style={[styles.uploadBtn, { flex: 1 }]} onPress={() => pickImage(true)}>
                      <Ionicons name="camera" size={22} color="#0284c7" />
                      <Text style={styles.uploadBtnText}>{isHindi ? 'कैमरा' : 'Camera'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.uploadBtn, { flex: 1 }]} onPress={() => pickImage(false)}>
                      <Ionicons name="images" size={22} color="#0284c7" />
                      <Text style={styles.uploadBtnText}>{isHindi ? 'गैलरी' : 'Gallery'}</Text>
                    </TouchableOpacity>
                  </View>

                  {(pickedImages.length > 0 || selectedPastRx) && (
                    <View style={{ marginBottom: 14 }}>
                      {pickedImages.length > 0 ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                          {pickedImages.map((img, idx) => (
                            <View key={idx} style={{ position: 'relative', marginRight: 10 }}>
                              <Image
                                source={{ uri: img.uri }}
                                style={{ width: 120, height: 150, borderRadius: 12, backgroundColor: '#f1f5f9' }}
                                resizeMode="cover"
                              />
                              <TouchableOpacity
                                onPress={() => setPickedImages(prev => prev.filter((_, i) => i !== idx))}
                                style={{
                                  position: 'absolute',
                                  top: 6,
                                  right: 6,
                                  width: 24,
                                  height: 24,
                                  borderRadius: 12,
                                  backgroundColor: 'rgba(239,68,68,0.92)',
                                  alignItems: 'center',
                                  justifyContent: 'center'
                                }}
                              >
                                <Ionicons name="close" size={15} color="#fff" />
                              </TouchableOpacity>
                            </View>
                          ))}
                        </ScrollView>
                      ) : (
                        <View style={{ alignItems: 'center' }}>
                          <Image
                            source={{ uri: selectedPastRx.image }}
                            style={{ width: '100%', height: 220, borderRadius: 12, backgroundColor: '#f1f5f9' }}
                            resizeMode="contain"
                          />
                          <TouchableOpacity style={{ marginTop: 8 }} onPress={() => setSelectedPastRx(null)}>
                            <Text style={{ color: '#dc2626', fontWeight: '700' }}>{isHindi ? 'हटाएँ / बदलें' : 'Remove / Change'}</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}

                  {pastVerifiedPrescriptions.length > 0 && pickedImages.length === 0 && (
                    <View style={{ marginBottom: 14 }}>
                      <Text style={styles.label}>{isHindi ? 'या पुरानी पर्ची चुनें:' : 'Or Reuse Past Prescription:'}</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        {pastVerifiedPrescriptions.map((p) => (
                          <TouchableOpacity
                            key={p._id}
                            onPress={() => { setSelectedPastRx(p); setPickedImages([]); }}
                            style={[styles.pastRxThumb, selectedPastRx?._id === p._id && { borderColor: '#2563eb', borderWidth: 2 }]}
                          >
                            <Image source={{ uri: p.image }} style={{ width: 64, height: 64, borderRadius: 8 }} />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  )}

                  {shipping.deliveryMode !== 'Home Delivery' && (shipping.villageName || shipping.city) && (
                    <View style={{ marginBottom: 14, backgroundColor: villagePartnerInfo.hasPartner ? '#ecfdf5' : '#eff6ff', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: villagePartnerInfo.hasPartner ? '#a7f3d0' : '#bfdbfe' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: villagePartnerInfo.hasPartner ? '#065f46' : '#1e40af' }}>
                        {villagePartnerInfo.hasPartner
                          ? `${isHindi ? 'पार्टनर दुकान पिकअप:' : 'Partner Shop Pickup:'} ${villagePartnerInfo.partner?.shopName || ''}`
                          : (isHindi ? 'सीधे बस से पिकअप: बस नंबर, ड्राइवर मोबाइल व समय भेजा जाएगा' : 'Direct Bus Pickup: Bus number, driver mobile & arrival time will be shared')}
                      </Text>
                      {villagePartnerInfo.hasPartner && villagePartnerInfo.partner?.address ? (
                        <Text style={{ fontSize: 12, color: '#047857', marginTop: 4 }}>
                          {isHindi ? 'दुकान का पता: ' : 'Store Address: '}
                          {villagePartnerInfo.partner.address}
                        </Text>
                      ) : null}
                    </View>
                  )}

                  <View style={styles.rowBtns}>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(1)}>
                      <Text style={styles.secondaryBtnText}>{isHindi ? 'पीछे' : 'Back'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { flex: 1 }]}
                      onPress={() => {
                        if (pickedImages.length === 0 && !selectedPastRx) {
                          Alert.alert(isHindi ? 'पर्ची चुनें' : 'Required', isHindi ? 'कृपया पर्ची की फोटो अपलोड करें।' : 'Please upload a prescription image.');
                          return;
                        }
                        setStep(3);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>{isHindi ? 'आगे बढ़ें' : 'Next'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* STEP 3: HA / NA + COURSE DAYS */}
              {step === 3 && (
                <View>
                  <Text style={styles.stepTitle}>{isHindi ? '3. दवाई की जानकारी' : '3. Medicine Preference'}</Text>
                  <Text style={styles.label}>{isHindi ? 'पर्ची की सारी दवाई चाहिए ?' : 'Do you need all medicines from the prescription?'}</Text>
                  <View style={{ flexDirection: 'row', gap: 12, marginBottom: 18 }}>
                    <TouchableOpacity
                      style={[styles.haNaBtn, needAllMedicines && styles.haNaBtnActive]}
                      onPress={() => setNeedAllMedicines(true)}
                    >
                      <Text style={[styles.haNaText, needAllMedicines && { color: '#1d4ed8' }]}>
                        {isHindi ? 'हाँ' : 'Yes'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.haNaBtn, !needAllMedicines && styles.haNaBtnActive]}
                      onPress={() => setNeedAllMedicines(false)}
                    >
                      <Text style={[styles.haNaText, !needAllMedicines && { color: '#1d4ed8' }]}>
                        {isHindi ? 'ना' : 'No'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.label}>{isHindi ? 'कितने दिन की दवाई चाहिए?' : 'Course Duration (Days)'}</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                    {['7', '15', '30'].map((d) => (
                      <TouchableOpacity
                        key={d}
                        style={[styles.choiceChip, courseDays === d && styles.choiceChipActive]}
                        onPress={() => setCourseDays(d)}
                      >
                        <Text style={[styles.choiceChipText, courseDays === d && { color: '#fff' }]}>
                          {d} {isHindi ? 'दिन' : 'Days'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TextInput
                    style={styles.input}
                    keyboardType="number-pad"
                    maxLength={3}
                    value={courseDays}
                    onChangeText={(val) => setCourseDays(val.replace(/\D/g, ''))}
                    placeholder={isHindi ? 'या दिन लिखें (जैसे: 10, 45)' : 'Or enter custom days (e.g. 10, 45)'}
                  />

                  {/* RGHS TID Benefit Checkbox */}
                  <View
                    style={{
                      backgroundColor: isRghsTid ? '#f5f3ff' : '#f8fafc',
                      borderWidth: 1.5,
                      borderColor: isRghsTid ? '#7c3aed' : '#e2e8f0',
                      borderRadius: 12,
                      padding: 12,
                      marginTop: 6,
                      marginBottom: 14
                    }}
                  >
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}
                      onPress={() => {
                        const nextVal = !isRghsTid;
                        setIsRghsTid(nextVal);
                        if (!nextVal) setRghsTidId('');
                      }}
                    >
                      <Ionicons
                        name={isRghsTid ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={isRghsTid ? '#7c3aed' : '#64748b'}
                      />
                      <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: isRghsTid ? '#4c1d95' : '#1e293b', lineHeight: 19 }}>
                        {isHindi
                          ? 'क्या आप सरकारी कर्मचारी हैं और RGHS TID का लाभ लेना चाहते हैं?'
                          : 'Are you a government employee and need benefit from RGHS TID?'}
                      </Text>
                    </TouchableOpacity>

                    {isRghsTid && (
                      <View style={{ marginTop: 10 }}>
                        <Text style={[styles.label, { color: '#5b21b6', marginBottom: 4 }]}>
                          {isHindi ? `RGHS TID आईडी दर्ज करें (15 अंक) * (${rghsTidId.length}/15)` : `Enter 15-Digit RGHS TID ID * (${rghsTidId.length}/15)`}
                        </Text>
                        <TextInput
                          style={[styles.input, { borderColor: '#c4b5fd', backgroundColor: '#fff', marginBottom: 6 }]}
                          keyboardType="number-pad"
                          maxLength={15}
                          value={rghsTidId}
                          onChangeText={(val) => setRghsTidId(val.replace(/\D/g, '').slice(0, 15))}
                          onFocus={() => setTimeout(() => mainScrollRef.current?.scrollToEnd({ animated: true }), 250)}
                          placeholder={isHindi ? '15 अंकों की संख्या दर्ज करें' : 'Enter 15-digit numeric ID'}
                        />
                        <Text style={{ fontSize: 11, color: '#6d28d9', fontWeight: '600' }}>
                          {isHindi
                            ? 'RGHS TID पर दवाई की राशि नहीं ली जाएगी। केवल प्लेटफॉर्म व डिलीवरी शुल्क लागू होगा।'
                            : 'Medicine amount will not be charged under RGHS TID. Only platform & delivery charges apply.'}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.rowBtns}>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(2)}>
                      <Text style={styles.secondaryBtnText}>{isHindi ? 'पीछे' : 'Back'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { flex: 1 }]}
                      onPress={() => {
                        if (isRghsTid && !/^\d{15}$/.test(rghsTidId.trim())) {
                          Alert.alert(
                            isHindi ? 'RGHS TID आवश्यक' : 'Invalid RGHS TID',
                            isHindi ? 'कृपया सही 15 अंकों की RGHS TID संख्या दर्ज करें।' : 'Please enter a valid 15-digit numeric RGHS TID ID.'
                          );
                          return;
                        }
                        setStep(4);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>{isHindi ? 'आगे बढ़ें' : 'Next'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* STEP 4: DELIVERY MODE */}
              {step === 4 && (
                <View>
                  <Text style={styles.stepTitle}>{isHindi ? '4. डिलीवरी का माध्यम' : '4. Delivery Mode'}</Text>

                  <View style={{ marginBottom: 14 }}>
                    <Text style={styles.label}>
                      {isHindi ? 'डिलीवरी का माध्यम चुनें (Mode of Delivery):' : 'Mode of Delivery:'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {[
                        {
                          value: 'Bus / Partner Shop Pickup',
                          label: villagePartnerInfo.hasPartner
                            ? (isHindi ? 'पार्टनर दुकान पिकअप' : 'Partner Shop Pickup')
                            : (isHindi ? 'सीधे बस पिकअप' : 'Bus Station (Direct Bus)')
                        },
                        {
                          value: 'Home Delivery',
                          label: isHindi ? 'होम डिलीवरी' : 'Home Delivery'
                        }
                      ].map(opt => {
                        const active = shipping.deliveryMode === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            onPress={() => setShipping(prev => ({ ...prev, deliveryMode: opt.value }))}
                            style={{
                              flex: 1,
                              paddingVertical: 10,
                              paddingHorizontal: 10,
                              borderRadius: 10,
                              borderWidth: active ? 2 : 1,
                              borderColor: active ? '#0284c7' : '#cbd5e1',
                              backgroundColor: active ? '#e0f2fe' : '#ffffff',
                              alignItems: 'center'
                            }}
                          >
                            <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#0369a1' : '#475569', textAlign: 'center' }}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {shipping.deliveryMode === 'Home Delivery' && (
                      <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: delhiveryQuote.error ? '#fef2f2' : '#f0fdf4', borderWidth: 1, borderColor: delhiveryQuote.error ? '#fecaca' : '#bbf7d0' }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: delhiveryQuote.error ? '#b91c1c' : '#166534' }}>
                          {delhiveryQuote.loading
                            ? (isHindi ? 'Delhivery सेवा और डिलीवरी शुल्क की जाँच हो रही है...' : 'Checking Delhivery serviceability & shipping charge...')
                            : delhiveryQuote.error
                              ? `⚠️ ${delhiveryQuote.error}`
                              : delhiveryQuote.serviceable
                                ? (isHindi
                                    ? `📦 ${delhiveryQuote.checkedPin} पर Delhivery उपलब्ध है${delhiveryQuote.estimatedCharge !== null ? ` • डिलीवरी शुल्क: ₹${delhiveryQuote.estimatedCharge.toFixed(2)}` : ''}`
                                    : `📦 Delhivery available for ${delhiveryQuote.checkedPin}${delhiveryQuote.estimatedCharge !== null ? ` • Delivery Charge: ₹${delhiveryQuote.estimatedCharge.toFixed(2)}` : ''}`)
                                : (isHindi ? '📦 Delhivery शुल्क देखने के लिए पते में 6 अंकों का पिनकोड भरें।' : '📦 Enter 6-digit pincode in Address step to check Delhivery charge.')}
                        </Text>
                      </View>
                    )}

                    <View style={{ marginTop: 10, padding: 11, borderRadius: 10, backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 3 }}>
                        {isHindi ? 'ℹ️ यह कैसे काम करता है:' : 'ℹ️ How it works:'}
                      </Text>
                      <Text style={{ fontSize: 12, color: '#475569', lineHeight: 18 }}>
                        {shipping.deliveryMode === 'Home Delivery'
                          ? (isHindi
                              ? 'आपकी दवाई Delhivery कूरियर द्वारा भेजी जाएगी और 3–5 दिनों में आपके घर पर डिलीवर होगी।'
                              : 'Your medicine will be dispatched via Delhivery courier and delivered to your doorstep in 3–5 days.')
                          : villagePartnerInfo.hasPartner
                            ? (isHindi
                                ? 'आपका पार्सल बस द्वारा भेजा जाएगा और हमारे शॉप पार्टनर उसे बस से प्राप्त करेंगे। आप 12–24 घंटे के भीतर कभी भी उनकी दुकान पर जाकर अपनी दवाई ले सकते हैं (WhatsApp और ऐप में पिकअप OTP मिलेगा)।'
                                : 'Your parcel will be sent by bus and collected by our Shop Partner. You can visit their store anytime within 12–24 hours to pick up your medicine (Pickup OTP will be shared on WhatsApp and in-app).')
                            : (isHindi
                                ? 'यहाँ कोई गाँव पार्टनर दुकान नहीं है — आपका पार्सल 12–24 घंटे में सीधे आपके बस स्टॉप पर भेजा जाएगा। बस की जानकारी (बस नंबर, ड्राइवर मोबाइल व आने का समय) आपको WhatsApp और ऐप में भेजी जाएगी।'
                                : 'No Village Partner shop is available for this location — your parcel will be sent to the direct bus stop within 12–24 hours. Bus details (bus number, driver mobile & arrival time) will be shared on WhatsApp and in-app.')}
                      </Text>
                    </View>
                  </View>

                  {shipping.deliveryMode !== 'Home Delivery' && (shipping.villageName || shipping.city) && (
                    <View style={{ marginBottom: 14, backgroundColor: villagePartnerInfo.hasPartner ? '#ecfdf5' : '#eff6ff', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: villagePartnerInfo.hasPartner ? '#a7f3d0' : '#bfdbfe' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: villagePartnerInfo.hasPartner ? '#065f46' : '#1e40af' }}>
                        {villagePartnerInfo.hasPartner
                          ? `${isHindi ? 'पार्टनर दुकान पिकअप:' : 'Partner Shop Pickup:'} ${villagePartnerInfo.partner?.shopName || ''}`
                          : (isHindi ? 'सीधे बस से पिकअप: बस नंबर, ड्राइवर मोबाइल व समय भेजा जाएगा' : 'Direct Bus Pickup: Bus number, driver mobile & arrival time will be shared')}
                      </Text>
                      {villagePartnerInfo.hasPartner && villagePartnerInfo.partner?.address ? (
                        <Text style={{ fontSize: 12, color: '#047857', marginTop: 4 }}>
                          {isHindi ? 'दुकान का पता: ' : 'Store Address: '}
                          {villagePartnerInfo.partner.address}
                        </Text>
                      ) : null}
                    </View>
                  )}

                  <View style={styles.rowBtns}>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(3)}>
                      <Text style={styles.secondaryBtnText}>{isHindi ? 'पीछे' : 'Back'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { flex: 1 }]}
                      onPress={() => {
                        if (shipping.deliveryMode === 'Home Delivery') {
                          const cleanPin = String(shipping.zip || '').replace(/\D/g, '');
                          if (cleanPin.length !== 6) {
                            Alert.alert(
                              isHindi ? 'गलत पिनकोड' : 'Invalid Pincode',
                              isHindi ? 'होम डिलीवरी के लिए कृपया पते में 6 अंकों का सही पिनकोड भरें।' : 'Please enter a valid 6-digit pincode in Address for Home Delivery.'
                            );
                            return;
                          }
                          if (delhiveryQuote.serviceable === false || delhiveryQuote.error) {
                            Alert.alert(
                              isHindi ? 'पिनकोड उपलब्ध नहीं' : 'Unserviceable Pincode',
                              delhiveryQuote.error || (isHindi ? 'इस पिनकोड पर Delhivery सेवा उपलब्ध नहीं है।' : 'Delhivery does not service this pincode.')
                            );
                            return;
                          }
                        }
                        setStep(5);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>{isHindi ? 'आगे बढ़ें' : 'Next'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* STEP 5: NOTES, FAQS & SUBMIT */}
              {step === 5 && (
                <View>
                  <Text style={styles.stepTitle}>{isHindi ? '5. अंतिम पुष्टि' : '5. Final Details'}</Text>

                  <Text style={styles.label}>{isHindi ? 'विशेष नोट (वैकल्पिक)' : 'Notes / Specific Medicine Names (Optional)'}</Text>
                  <TextInput
                    style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
                    multiline
                    value={notes}
                    onChangeText={setNotes}
                    placeholder={isHindi ? 'यदि केवल कुछ दवाइयाँ चाहिए तो यहाँ लिखें...' : 'Write any instructions or specific medicine names...'}
                  />

                  {(pharmacyConfig?.faqs || []).map((faq) => (
                    <View key={faq.id} style={{ marginBottom: 10 }}>
                      <Text style={styles.label}>{isHindi ? (faq.question_hi || faq.question) : faq.question} *</Text>
                      <TextInput
                        style={styles.input}
                        value={faqAnswers[faq.id] || ''}
                        onChangeText={(val) => setFaqAnswers(prev => ({ ...prev, [faq.id]: val }))}
                        placeholder={isHindi ? 'अपना उत्तर लिखें...' : 'Your answer...'}
                      />
                    </View>
                  ))}

                  <View style={styles.rowBtns}>
                    <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep(4)}>
                      <Text style={styles.secondaryBtnText}>{isHindi ? 'पीछे' : 'Back'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { flex: 1, backgroundColor: '#16a34a' }]}
                      onPress={handleSubmitPrescription}
                      disabled={loading}
                    >
                      {loading ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.primaryBtnText}>{isHindi ? 'पर्ची भेजें' : 'Submit Prescription'}</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          ) : (
            /* HISTORY & PENDING ORDERS */
            <OrderHistoryView
              prescriptions={prescriptions}
              orders={orders}
              pharmacyConfig={pharmacyConfig}
              loading={false}
              isHindi={isHindi}
              onCheckoutRx={(rx) => { setCheckoutRx(rx); setPaymentMethod('Online'); }}
              onPayPendingBalance={handlePayPendingBalance}
              onSelectBalanceCod={handleSelectBalanceCod}
              payingOrderId={payingOrderId}
              onOrderMedicinePress={() => setActiveTab('new')}
              onReorder={handleReorderOrder}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Post Upload Modal */}
      <Modal visible={postUploadVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Ionicons name="checkmark-circle" size={54} color="#16a34a" style={{ alignSelf: 'center' }} />
            <Text style={styles.modalTitle}>{isHindi ? 'पर्ची सफलतापूर्वक अपलोड हुई!' : 'Prescription Uploaded!'}</Text>
            <Text style={styles.modalDesc}>
              {getContactTiming().text}
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => { setPostUploadVisible(false); setActiveTab('history'); }}
            >
              <Text style={styles.primaryBtnText}>{isHindi ? 'ठीक है' : 'OK'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Checkout Modal for Verified Prescription */}
      <Modal visible={Boolean(checkoutRx)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            {checkoutRx && (() => {
              const totals = calcRxTotals(checkoutRx);
              const addr = checkoutRx.pendingShippingAddress?.street ? checkoutRx.pendingShippingAddress : shipping;
              const codOk = isPartnerCodEligible(addr);
              return (
                <ScrollView>
                  <View style={styles.cardRow}>
                    <Text style={styles.modalTitle}>{isHindi ? 'बिल विवरण' : 'Order Summary'}</Text>
                    <TouchableOpacity onPress={() => setCheckoutRx(null)}>
                      <Ionicons name="close" size={24} color="#64748b" />
                    </TouchableOpacity>
                  </View>
                  {(checkoutRx.verifiedItems || []).map((it, idx) => (
                    <View key={idx} style={styles.billItemRow}>
                      <Text style={{ flex: 1, fontSize: 13, color: '#0f172a', fontWeight: '600' }}>
                        {it.medicineName} {it.fulfillmentStatus === 'Shortlisted' ? '(50% Adv)' : ''}
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: '700' }}>₹{(Number(it.price) || 0).toFixed(2)}</Text>
                    </View>
                  ))}
                  <View style={styles.divider} />
                  {totals.hasShortlisted && (
                    <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 4 }}>
                      {isHindi
                        ? `आगमन पर शेष (डिलीवरी सहित): ₹${totals.remainingOnArrival.toFixed(2)}`
                        : `Remaining on Arrival (incl. Delivery): ₹${totals.remainingOnArrival.toFixed(2)}`}
                    </Text>
                  )}
                  <Text style={{ fontSize: 12, color: '#475569' }}>
                    Platform Fee: ₹{totals.pFee.toFixed(2)}  |  Delivery{totals.hasShortlisted ? ' (2nd Payment)' : ''}: ₹{totals.dFee.toFixed(2)}
                  </Text>
                  <Text style={{ fontSize: 17, fontWeight: '800', color: '#0f172a', marginVertical: 10 }}>
                    {isHindi ? `अभी भुगतान करें: ₹${totals.payableNow.toFixed(2)}` : `Pay Now: ₹${totals.payableNow.toFixed(2)}`}
                  </Text>

                  {checkoutRx.approvalRequired && !checkoutRx.userApproved ? (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#f59e0b' }]}
                      onPress={() => handleApproveProvision(checkoutRx)}
                      disabled={checkoutLoading}
                    >
                      <Text style={styles.primaryBtnText}>{isHindi ? 'प्रोविजन बिल स्वीकृत करें' : 'Approve Provision Bill'}</Text>
                    </TouchableOpacity>
                  ) : (
                    <>
                      {codOk ? (
                        <View style={{ marginBottom: 12, gap: 8 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569' }}>
                            {isHindi ? 'भुगतान विकल्प चुनें' : 'Payment Option'}
                          </Text>
                          <TouchableOpacity
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}
                            onPress={() => setPaymentMethod('Online')}
                          >
                            <Ionicons
                              name={paymentMethod === 'Online' ? 'radio-button-on' : 'radio-button-off'}
                              size={20}
                              color={paymentMethod === 'Online' ? '#16a34a' : '#94a3b8'}
                            />
                            <Text style={{ fontSize: 14, fontWeight: '600', color: '#0f172a' }}>
                              {isHindi ? 'ऑनलाइन भुगतान (UPI / कार्ड)' : 'Online Payment (UPI / Card)'}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}
                            onPress={() => setPaymentMethod('PARTNER_COD')}
                          >
                            <Ionicons
                              name={paymentMethod === 'PARTNER_COD' ? 'radio-button-on' : 'radio-button-off'}
                              size={20}
                              color={paymentMethod === 'PARTNER_COD' ? '#16a34a' : '#94a3b8'}
                            />
                            <Text style={{ fontSize: 14, fontWeight: '600', color: '#0f172a' }}>
                              {isHindi ? 'पार्टनर COD (दुकान पर नकद)' : 'Partner COD (Pay at Shop)'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 10, fontWeight: '600' }}>
                          {isHindi ? 'भुगतान माध्यम: ऑनलाइन (UPI / कार्ड)' : 'Payment Mode: Online (UPI / Card)'}
                        </Text>
                      )}
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#16a34a' }]}
                        onPress={() => handlePayPrescription(checkoutRx)}
                        disabled={checkoutLoading}
                      >
                        {checkoutLoading ? (
                          <ActivityIndicator color="#fff" />
                        ) : (
                          <Text style={styles.primaryBtnText}>
                            {paymentMethod === 'PARTNER_COD' ? 'Confirm Partner COD' : `Pay ₹${totals.payableNow.toFixed(2)}`}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </>
                  )}
                </ScrollView>
              );
            })()}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  tabRow: { flexDirection: 'row', padding: 12, gap: 10, backgroundColor: '#fff' },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#f1f5f9', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#00bfa5' },
  tabText: { fontWeight: '700', color: '#475569', fontSize: 13 },
  tabTextActive: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  stepBar: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  stepDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  stepDotActive: { backgroundColor: '#00bfa5' },
  stepDotText: { fontSize: 12, fontWeight: '800', color: '#475569' },
  stepTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#0f172a', backgroundColor: '#fff', marginBottom: 12 },
  savedChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#e0f2fe', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, marginRight: 8 },
  savedChipText: { fontSize: 12, fontWeight: '700', color: '#0369a1' },
  choiceChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  choiceChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  choiceChipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  haNaBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, borderWidth: 2, borderColor: '#e2e8f0', alignItems: 'center', backgroundColor: '#fff' },
  haNaBtnActive: { borderColor: '#2563eb', backgroundColor: '#eff6ff' },
  haNaText: { fontSize: 15, fontWeight: '800', color: '#1e293b' },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, borderWidth: 1.5, borderColor: '#0284c7', backgroundColor: '#f0f9ff' },
  uploadBtnText: { fontWeight: '700', color: '#0284c7' },
  pastRxThumb: { marginRight: 10, borderRadius: 10, padding: 2, borderWidth: 1, borderColor: '#cbd5e1' },
  rowBtns: { flexDirection: 'row', gap: 10, marginTop: 8 },
  primaryBtn: { backgroundColor: '#00bfa5', paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  secondaryBtn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1.5, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  secondaryBtnText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  warnBox: { backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', borderRadius: 10, padding: 10, marginBottom: 12 },
  warnText: { color: '#b91c1c', fontSize: 12, fontWeight: '600' },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  cardSub: { fontSize: 12, color: '#64748b', marginTop: 4 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  pendingBox: { marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fcd34d' },
  successBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 12, marginBottom: 0, padding: 12, borderRadius: 12, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#86efac' },
  successBannerTitle: { fontSize: 13, fontWeight: '800', color: '#166534' },
  successBannerSub: { fontSize: 12, fontWeight: '600', color: '#15803d', marginTop: 2 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#fff', borderRadius: 18, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a', textAlign: 'center', marginTop: 8, marginBottom: 8 },
  modalDesc: { fontSize: 13, color: '#475569', textAlign: 'center', marginBottom: 16, lineHeight: 19 },
  billItemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  streetRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  detectBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#2563eb', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10 },
  detectBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  suggestionsBox: { marginTop: 6, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, backgroundColor: '#fff', overflow: 'hidden' },
  suggestionItem: { flexDirection: 'row', gap: 8, padding: 10, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  suggestionMain: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  suggestionSub: { fontSize: 11, color: '#64748b', marginTop: 2 }
});
