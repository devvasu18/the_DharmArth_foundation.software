import React, { useState, useEffect, useCallback } from 'react';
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
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import RazorpayCheckout from 'react-native-razorpay';
import api, { API_BASE_URL } from '../../src/services/api';
import { useAuth } from '../../src/context/AuthContext';
import { useTranslation } from '../../src/context/LanguageContext';
import { calcRxTotals, isPartnerCodEligible, resolveImageUrl } from '../../src/components/OrderHistoryView';

export default function SharedCheckoutScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user: authUser } = useAuth();
  const { locale } = useTranslation();
  const isHindi = locale === 'hi';

  const [prescription, setPrescription] = useState(null);
  const [pharmacyConfig, setPharmacyConfig] = useState(null);
  const [linkedOrder, setLinkedOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [payingBalance, setPayingBalance] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('Online');
  const [imageModalUrls, setImageModalUrls] = useState([]);

  const [shippingDetails, setShippingDetails] = useState({
    street: '',
    city: '',
    villageName: '',
    state: 'Rajasthan',
    zip: '',
    phone: ''
  });
  const [delhiveryQuote, setDelhiveryQuote] = useState({
    loading: false,
    checkedPin: '',
    serviceable: null,
    estimatedCharge: null,
    error: null
  });

  useEffect(() => {
    if (prescription?.deliveryMode !== 'Home Delivery') {
      setDelhiveryQuote({ loading: false, checkedPin: '', serviceable: null, estimatedCharge: null, error: null });
      return;
    }
    const cleanPin = String(shippingDetails?.zip || '').replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      setDelhiveryQuote({ loading: false, checkedPin: '', serviceable: null, estimatedCharge: null, error: null });
      return;
    }
    let cancelled = false;
    setDelhiveryQuote(prev => ({ ...prev, loading: true, checkedPin: cleanPin, error: null }));
    api.get(`/delivery/delhivery/serviceability?pincode=${cleanPin}`)
      .then(res => {
        if (cancelled) return;
        const d = res.data || {};
        setDelhiveryQuote({
          loading: false,
          checkedPin: cleanPin,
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
          checkedPin: cleanPin,
          serviceable: false,
          estimatedCharge: null,
          error: err.response?.data?.message || 'Unable to verify Delhivery serviceability.'
        });
      });
    return () => { cancelled = true; };
  }, [prescription?.deliveryMode, shippingDetails?.zip]);

  const fetchLinkedOrder = useCallback(async (orderId) => {
    if (!orderId) return;
    try {
      const res = await api.get(`/orders/public/${orderId}`);
      setLinkedOrder(res.data);
    } catch (e) {
      console.error('Failed to fetch linked order:', e.message);
    }
  }, []);

  const loadData = useCallback(async () => {
    if (!id) {
      setError('Invalid checkout link');
      setLoading(false);
      return;
    }
    try {
      const [rxRes, cfgRes] = await Promise.all([
        api.get(`/prescriptions/${id}/public`),
        api.get('/settings/pharmacy/public').catch(() => ({ data: null }))
      ]);

      const rx = rxRes.data;
      setPrescription(rx);
      if (cfgRes?.data) setPharmacyConfig(cfgRes.data);

      if (rx.status === 'Ordered' && rx.orderId) {
        fetchLinkedOrder(rx.orderId);
      }

      if (rx.pendingShippingAddress && rx.pendingShippingAddress.street) {
        setShippingDetails(prev => ({ ...prev, ...rx.pendingShippingAddress }));
      } else if (rx.user?.savedAddresses?.length > 0) {
        setShippingDetails(prev => ({ ...prev, ...rx.user.savedAddresses[0] }));
      } else if (authUser) {
        try {
          const profRes = await api.get('/users/profile');
          if (profRes.data?.savedAddresses?.length > 0) {
            setShippingDetails(prev => (prev.street ? prev : { ...prev, ...profRes.data.savedAddresses[0] }));
          }
        } catch {
          // ignore
        }
      }
      setError(null);
    } catch (e) {
      setError(e.response?.data?.message || 'Prescription not found or inaccessible.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id, authUser, fetchLinkedOrder]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/order-history');
    }
  };

  const handleApproveProvision = async () => {
    setCheckoutLoading(true);
    try {
      await api.post(`/prescriptions/${id}/approve-provision`);
      Alert.alert(isHindi ? 'स्वीकृत' : 'Approved', isHindi ? 'प्रोविजन बिल स्वीकृत हो गया!' : 'Provision bill approved!');
      loadData();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to approve provision bill');
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleCheckout = async () => {
    if (!shippingDetails.street?.trim() || !shippingDetails.city?.trim() || !shippingDetails.phone?.trim()) {
      Alert.alert(
        isHindi ? 'पता अधूरा है' : 'Incomplete Address',
        isHindi ? 'कृपया पता, शहर और मोबाइल नंबर भरें।' : 'Please enter street address, city, and phone number.'
      );
      return;
    }

    if (prescription?.deliveryMode === 'Home Delivery') {
      const cleanPin = String(shippingDetails?.zip || '').replace(/\D/g, '');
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

    const totals = calcRxTotals(prescription, pharmacyConfig, delhiveryQuote.estimatedCharge);
    setCheckoutLoading(true);
    try {
      if (paymentMethod === 'PARTNER_COD') {
        const { data: newOrder } = await api.post(`/prescriptions/${id}/approve`, {
          shippingAddress: shippingDetails,
          paymentMethod: 'PARTNER_COD'
        });
        Alert.alert(
          isHindi ? 'ऑर्डर कन्फर्म' : 'Order Placed',
          isHindi ? 'पार्टनर COD के साथ ऑर्डर दर्ज हो गया!' : 'Order placed with Village Partner COD!'
        );
        setPrescription(prev => ({ ...prev, status: 'Ordered', orderId: newOrder._id }));
        fetchLinkedOrder(newOrder._id);
        return;
      }

      const { data: rzpOrder } = await api.post('/payment/create-order', {
        amount: totals.payableNow,
        prescriptionId: id,
        type: 'prescription',
        userId: prescription.user?._id || authUser?._id,
        email: prescription.user?.email || authUser?.email || 'guest@dharmarth.org',
        contact: shippingDetails.phone || prescription.user?.mobile,
        shippingAddress: shippingDetails,
        deliveryMode: prescription?.deliveryMode || 'Bus / Partner Shop Pickup'
      });

      const options = {
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || 'INR',
        name: 'The Dharmarth Medical Foundation',
        description: `Medicine Order #${String(id).slice(-6).toUpperCase()}`,
        order_id: rzpOrder.order_id,
        prefill: {
          name: prescription.user?.name || authUser?.name || '',
          email: prescription.user?.email || authUser?.email || '',
          contact: shippingDetails.phone || prescription.user?.mobile || ''
        },
        theme: { color: '#00bfa5' }
      };

      const rzpRes = await RazorpayCheckout.open(options);
      const { data: verifyData } = await api.post('/payment/verify-payment', {
        razorpay_order_id: rzpRes.razorpay_order_id || rzpOrder.order_id,
        razorpay_payment_id: rzpRes.razorpay_payment_id,
        razorpay_signature: rzpRes.razorpay_signature
      });

      if (verifyData.success) {
        let resolvedOrderId = verifyData.orderId || prescription?.orderId || null;
        if (!resolvedOrderId) {
          try {
            const { data: latestPresc } = await api.get(`/prescriptions/${id}/public`);
            resolvedOrderId = latestPresc?.orderId || null;
          } catch {
            // ignore
          }
        }
        Alert.alert(isHindi ? 'भुगतान सफल' : 'Payment Successful', isHindi ? 'आपका ऑर्डर कन्फर्म हो गया है!' : 'Your order has been placed!');
        setPrescription(prev => ({ ...prev, status: 'Ordered', orderId: resolvedOrderId }));
        if (resolvedOrderId) fetchLinkedOrder(resolvedOrderId);
      } else {
        Alert.alert('Verification Failed', 'Payment verification failed.');
      }
    } catch (e) {
      if (e?.code !== 2) {
        Alert.alert('Payment Error', e.response?.data?.message || e.description || 'Checkout failed or cancelled.');
      }
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handlePayPendingBalance = async () => {
    const balanceDue = Number(linkedOrder?.advancePaymentDetails?.balanceDue) || 0;
    if (!linkedOrder || balanceDue <= 0) return;
    setPayingBalance(true);
    try {
      const { data: rzpOrder } = await api.post('/payment/create-order', {
        amount: balanceDue,
        orderId: linkedOrder._id,
        type: 'order_balance',
        userId: linkedOrder.user?._id || linkedOrder.user,
        email: linkedOrder.user?.email || 'guest@dharmarth.org',
        contact: linkedOrder.shippingAddress?.phone || linkedOrder.user?.mobile
      });

      const options = {
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || 'INR',
        name: 'The Dharmarth Medical Foundation',
        description: `Pending Balance for Order #${linkedOrder._id.slice(-6).toUpperCase()}`,
        order_id: rzpOrder.order_id,
        prefill: {
          name: linkedOrder.user?.name || '',
          contact: linkedOrder.shippingAddress?.phone || linkedOrder.user?.mobile || ''
        },
        theme: { color: '#d97706' }
      };

      const rzpRes = await RazorpayCheckout.open(options);
      const { data: verifyData } = await api.post('/payment/verify-payment', {
        razorpay_order_id: rzpRes.razorpay_order_id || rzpOrder.order_id,
        razorpay_payment_id: rzpRes.razorpay_payment_id,
        razorpay_signature: rzpRes.razorpay_signature
      });

      if (verifyData.success) {
        Alert.alert(isHindi ? 'भुगतान सफल' : 'Payment Successful', isHindi ? 'शेष राशि का भुगतान पूरा हो गया!' : 'Pending balance paid successfully!');
        await fetchLinkedOrder(linkedOrder._id);
      }
    } catch (e) {
      if (e?.code !== 2) {
        Alert.alert('Payment Error', e.response?.data?.message || e.description || 'Payment cancelled or failed.');
      }
    } finally {
      setPayingBalance(false);
    }
  };

  const handleSelectBalanceCod = async () => {
    if (!linkedOrder) return;
    setPayingBalance(true);
    try {
      await api.post(`/orders/public/${linkedOrder._id}/balance-partner-cod`);
      Alert.alert('Partner COD Selected', isHindi ? 'शेष राशि दुकान पर नकद जमा करें।' : 'Selected Partner COD for remaining balance.');
      await fetchLinkedOrder(linkedOrder._id);
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to switch balance to Partner COD');
    } finally {
      setPayingBalance(false);
    }
  };

  const openRxImages = () => {
    const imgs = Array.isArray(prescription?.images) && prescription.images.length > 0
      ? prescription.images
      : prescription?.image
        ? [prescription.image]
        : [];
    const resolved = imgs.map(resolveImageUrl).filter(Boolean);
    if (resolved.length > 0) setImageModalUrls(resolved);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#00bfa5" />
          <Text style={styles.subText}>{isHindi ? 'बिल लोड हो रहा है...' : 'Loading prescription checkout...'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !prescription) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#1e293b" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{isHindi ? 'चेकआउट' : 'Checkout'}</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={[styles.centerBox, { padding: 24 }]}>
          <Ionicons name="alert-circle-outline" size={56} color="#ef4444" />
          <Text style={styles.errorTitle}>{isHindi ? 'पर्ची उपलब्ध नहीं है' : 'Checkout Unavailable'}</Text>
          <Text style={styles.subText}>{error}</Text>
          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 16, paddingHorizontal: 24 }]} onPress={loadData}>
            <Text style={styles.primaryBtnText}>{isHindi ? 'पुनः प्रयास करें' : 'Retry'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const totals = calcRxTotals(prescription, pharmacyConfig, delhiveryQuote.estimatedCharge);
  const codOk = isPartnerCodEligible(shippingDetails, pharmacyConfig, prescription?.deliveryMode);
  const isOrdered = prescription.status === 'Ordered';
  const bal = Number(linkedOrder?.advancePaymentDetails?.balanceDue) || 0;
  const isAdv = Boolean(linkedOrder?.advancePaymentDetails?.isAdvanceOrder);
  const canPayPending = bal > 0 && (!isAdv || Boolean(linkedOrder?.advancePaymentDetails?.restockedNotifiedAt));
  const rxThumb = resolveImageUrl(prescription.image || (Array.isArray(prescription.images) ? prescription.images[0] : null));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color="#1e293b" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isHindi ? 'दवा चेकआउट' : 'Medicine Checkout'}</Text>
        <TouchableOpacity onPress={() => { setRefreshing(true); loadData(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#00bfa5" />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} colors={['#00bfa5']} />}
        >
          {isOrdered ? (
            <View style={styles.card}>
              <Ionicons name="checkmark-circle" size={56} color="#16a34a" style={{ alignSelf: 'center' }} />
              <Text style={styles.successTitle}>{isHindi ? 'ऑर्डर कन्फर्म हो गया!' : 'Order Confirmed!'}</Text>
              <Text style={styles.subText}>
                {isHindi
                  ? `पर्ची #${String(prescription._id).slice(-6).toUpperCase()} का ऑर्डर सफलतापूर्वक दर्ज हो चुका है।`
                  : `Order for Prescription #${String(prescription._id).slice(-6).toUpperCase()} has been placed.`}
              </Text>

              {canPayPending && (
                <View style={styles.pendingBox}>
                  <Text style={styles.pendingTitle}>
                    {isHindi ? `शेष राशि देय: ₹${bal.toFixed(2)}` : `Pending Balance Due: ₹${bal.toFixed(2)}`}
                  </Text>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#d97706' }]}
                    onPress={handlePayPendingBalance}
                    disabled={payingBalance}
                  >
                    <Text style={styles.primaryBtnText}>
                      {payingBalance ? 'Opening...' : `Pay Pending ₹${bal.toFixed(2)} Online`}
                    </Text>
                  </TouchableOpacity>
                  {isPartnerCodEligible(linkedOrder?.shippingAddress, pharmacyConfig) &&
                    linkedOrder?.paymentDetails?.method !== 'PARTNER_COD' && (
                      <TouchableOpacity
                        style={[styles.secondaryBtn, { marginTop: 8, borderColor: '#0d9488' }]}
                        onPress={handleSelectBalanceCod}
                        disabled={payingBalance}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#0f766e' }]}>
                          Pay ₹{bal.toFixed(2)} on Delivery (Partner COD)
                        </Text>
                      </TouchableOpacity>
                    )}
                </View>
              )}

              {isAdv && bal > 0 && !linkedOrder?.advancePaymentDetails?.restockedNotifiedAt && (
                <View style={styles.infoBox}>
                  <Text style={styles.infoBoxText}>
                    {isHindi
                      ? `अनुमानित शेष राशि: ₹${bal.toFixed(2)} — स्टॉक आने के बाद भुगतान सक्रिय होगा।`
                      : `Estimated remaining balance: ₹${bal.toFixed(2)} — Payment will enable once stock arrives.`}
                  </Text>
                </View>
              )}

              {prescription.orderId && (
                <View style={{ gap: 10, marginTop: 16 }}>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => router.push(`/track/${prescription.orderId}`)}
                  >
                    <Text style={styles.primaryBtnText}>{isHindi ? 'ऑर्डर ट्रैक करें' : 'Track Order'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => Linking.openURL(`${API_BASE_URL}/api/orders/public/${prescription.orderId}/invoice`)}
                  >
                    <Text style={styles.secondaryBtnText}>{isHindi ? 'रसीद डाउनलोड करें' : 'Download Receipt'}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              {/* Prescription Header Card */}
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <TouchableOpacity style={styles.thumbBox} onPress={openRxImages} disabled={!rxThumb}>
                    {rxThumb ? (
                      <Image source={{ uri: rxThumb }} style={styles.thumbImg} />
                    ) : (
                      <Ionicons name="document-text-outline" size={28} color="#64748b" />
                    )}
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Rx #{String(prescription._id).slice(-8).toUpperCase()}</Text>
                    <Text style={styles.subText}>Status: {prescription.status}</Text>
                    {rxThumb && (
                      <Text style={{ fontSize: 11, color: '#0284c7', fontWeight: '700', marginTop: 4 }}>
                        {isHindi ? 'पर्ची देखने के लिए टैप करें' : 'Tap thumbnail to view prescription'}
                      </Text>
                    )}
                  </View>
                </View>
              </View>

              {/* Verified Medicines */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isHindi ? 'दवाइयां एवं बिल' : 'Verified Medicines'}</Text>
                {(prescription.verifiedItems || []).length === 0 ? (
                  <Text style={styles.subText}>{isHindi ? 'कोई दवाई सूचीबद्ध नहीं है।' : 'No verified items yet.'}</Text>
                ) : (
                  (prescription.verifiedItems || []).map((it, idx) => (
                    <View key={idx} style={styles.itemRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemName}>
                          {it.medicineName} {it.fulfillmentStatus === 'Shortlisted' ? '(50% Adv)' : ''}
                        </Text>
                        {Boolean(it.frequency || it.dosage) && (
                          <Text style={styles.itemSub}>{[it.dosage, it.frequency].filter(Boolean).join(' • ')}</Text>
                        )}
                      </View>
                      <Text style={styles.itemPrice}>₹{(Number(it.price) || 0).toFixed(2)}</Text>
                    </View>
                  ))
                )}

                <View style={styles.divider} />
                {totals.isRghsTid && (
                  <View style={{ backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe', borderRadius: 8, padding: 8, marginBottom: 8 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#5b21b6' }}>
                      RGHS TID Applied (ID: {prescription?.rghsTid?.tidNumber || 'N/A'}) — Medicine ₹0.00
                    </Text>
                  </View>
                )}
                <View style={styles.feeRow}>
                  <Text style={styles.feeLabel}>
                    {totals.isRghsTid
                      ? (isHindi ? 'दवाई राशि (RGHS TID)' : 'Medicine Amount (RGHS TID)')
                      : (isHindi ? 'सबटोटल' : 'Subtotal')}
                  </Text>
                  <Text style={[styles.feeVal, totals.isRghsTid && { color: '#059669' }]}>₹{totals.sub.toFixed(2)}</Text>
                </View>
                <View style={styles.feeRow}>
                  <Text style={styles.feeLabel}>{totals.isRghsTid ? 'Platform Fee (RGHS TID)' : 'Platform Fee'}</Text>
                  <Text style={styles.feeVal}>₹{totals.pFee.toFixed(2)}</Text>
                </View>
                <View style={styles.feeRow}>
                  <Text style={styles.feeLabel}>
                    Delivery{(!totals.isRghsTid && totals.hasShortlisted) ? ' (2nd Payment)' : ''}
                  </Text>
                  <Text style={styles.feeVal}>₹{totals.dFee.toFixed(2)}</Text>
                </View>
                {!totals.isRghsTid && totals.hasShortlisted && (
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>{isHindi ? 'आगमन पर शेष' : 'Remaining on Arrival'}</Text>
                    <Text style={styles.feeVal}>₹{totals.remainingOnArrival.toFixed(2)}</Text>
                  </View>
                )}
                <View style={[styles.feeRow, { marginTop: 8 }]}>
                  <Text style={styles.totalLabel}>{isHindi ? 'अभी देय राशि' : 'Payable Now'}</Text>
                  <Text style={styles.totalVal}>₹{totals.payableNow.toFixed(2)}</Text>
                </View>
              </View>

              {/* Shipping Address */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>{isHindi ? 'डिलीवरी पता' : 'Delivery Address'}</Text>
                <TextInput
                  style={styles.input}
                  placeholder={isHindi ? 'मकान नं. / गली / मोहल्ला' : 'Street / House No. / Landmark'}
                  value={shippingDetails.street}
                  onChangeText={(v) => setShippingDetails(p => ({ ...p, street: v }))}
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder={isHindi ? 'शहर / तहसील' : 'City'}
                    value={shippingDetails.city}
                    onChangeText={(v) => setShippingDetails(p => ({ ...p, city: v }))}
                  />
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder={isHindi ? 'पिन कोड' : 'PIN Code'}
                    keyboardType="number-pad"
                    value={shippingDetails.zip}
                    onChangeText={(v) => setShippingDetails(p => ({ ...p, zip: v }))}
                  />
                </View>
                <TextInput
                  style={styles.input}
                  placeholder={isHindi ? 'मोबाइल नंबर' : 'Phone Number'}
                  keyboardType="phone-pad"
                  value={shippingDetails.phone}
                  onChangeText={(v) => setShippingDetails(p => ({ ...p, phone: v }))}
                />
              </View>

              {/* Payment Action */}
              <View style={styles.card}>
                {prescription.approvalRequired && !prescription.userApproved ? (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#f59e0b' }]}
                    onPress={handleApproveProvision}
                    disabled={checkoutLoading}
                  >
                    <Text style={styles.primaryBtnText}>
                      {isHindi ? 'प्रोविजन बिल स्वीकृत करें' : 'Approve Provision Bill'}
                    </Text>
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
                      onPress={handleCheckout}
                      disabled={checkoutLoading}
                    >
                      {checkoutLoading ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          {paymentMethod === 'PARTNER_COD'
                            ? (isHindi ? 'पार्टनर COD कन्फर्म करें' : 'Confirm Partner COD')
                            : (isHindi ? `₹${totals.payableNow.toFixed(2)} भुगतान करें` : `Pay ₹${totals.payableNow.toFixed(2)}`)}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Image Viewer Modal */}
      <Modal visible={imageModalUrls.length > 0} transparent animationType="fade">
        <View style={styles.imageModalOverlay}>
          <TouchableOpacity style={styles.closeImgBtn} onPress={() => setImageModalUrls([])}>
            <Ionicons name="close-circle" size={34} color="#fff" />
          </TouchableOpacity>
          <ScrollView contentContainerStyle={styles.imageModalScroll}>
            {imageModalUrls.map((uri, idx) => (
              <Image key={idx} source={{ uri }} style={styles.fullRxImage} resizeMode="contain" />
            ))}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0'
  },
  iconBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  scrollContent: { padding: 16, paddingBottom: 40 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  successTitle: { fontSize: 20, fontWeight: '800', color: '#15803d', textAlign: 'center', marginTop: 10 },
  subText: { fontSize: 13, color: '#64748b', marginTop: 4, textAlign: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  thumbBox: { width: 58, height: 58, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbImg: { width: '100%', height: '100%' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  itemName: { fontSize: 14, fontWeight: '700', color: '#1e293b' },
  itemSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  itemPrice: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  feeRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  feeLabel: { fontSize: 13, color: '#64748b' },
  feeVal: { fontSize: 13, fontWeight: '700', color: '#334155' },
  totalLabel: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  totalVal: { fontSize: 17, fontWeight: '900', color: '#16a34a' },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#0f172a', backgroundColor: '#fff', marginBottom: 10 },
  choiceChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  choiceChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  choiceChipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  primaryBtn: { backgroundColor: '#00bfa5', paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  secondaryBtn: { paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  secondaryBtnText: { color: '#334155', fontWeight: '700', fontSize: 14 },
  pendingBox: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fcd34d' },
  pendingTitle: { fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 8 },
  infoBox: { marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe' },
  infoBoxText: { fontSize: 12, fontWeight: '600', color: '#1e40af' },
  imageModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
  closeImgBtn: { position: 'absolute', top: 44, right: 20, zIndex: 10 },
  imageModalScroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 16 },
  fullRxImage: { width: '100%', height: 460 }
});
