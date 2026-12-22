import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RazorpayCheckout from 'react-native-razorpay';
import api from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { useTranslation } from '../src/context/LanguageContext';
import OrderHistoryView, { calcRxTotals, isPartnerCodEligible } from '../src/components/OrderHistoryView';

export default function OrderHistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { locale } = useTranslation();
  const isHindi = locale === 'hi';

  const [prescriptions, setPrescriptions] = useState([]);
  const [orders, setOrders] = useState([]);
  const [pharmacyConfig, setPharmacyConfig] = useState(null);
  const [guestMobile, setGuestMobile] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [checkoutRx, setCheckoutRx] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('Online');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState(null);

  const fetchHistory = useCallback(async () => {
    try {
      let gMobile = '';
      if (!user) {
        gMobile = (await AsyncStorage.getItem('guestMobile')) || '';
        setGuestMobile(gMobile);
      }

      const [cfgRes, rxRes, ordRes] = await Promise.all([
        api.get('/settings/pharmacy/public').catch(() => ({ data: null })),
        user
          ? api.get('/prescriptions/my')
          : gMobile
            ? api.get(`/prescriptions/guest-history/${gMobile}`)
            : Promise.resolve({ data: [] }),
        user
          ? api.get('/orders/my')
          : gMobile
            ? api.get(`/orders/guest-history/${gMobile}`)
            : Promise.resolve({ data: [] })
      ]);

      if (cfgRes?.data) setPharmacyConfig(cfgRes.data);
      setPrescriptions(Array.isArray(rxRes?.data) ? rxRes.data : []);
      setOrders(Array.isArray(ordRes?.data) ? ordRes.data : []);
    } catch (e) {
      console.error('Failed to fetch order history:', e.message);
      Alert.alert(
        isHindi ? 'त्रुटि' : 'Error',
        isHindi ? 'ऑर्डर इतिहास लोड करने में विफल।' : 'Failed to load order history.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, isHindi]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchHistory();
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/order-medicine');
    }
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
    const totals = calcRxTotals(rx, pharmacyConfig);
    const addr = rx.pendingShippingAddress || {};
    setCheckoutLoading(true);
    try {
      if (paymentMethod === 'PARTNER_COD') {
        await api.post(`/prescriptions/${rx._id}/approve`, {
          shippingAddress: addr,
          paymentMethod: 'PARTNER_COD'
        });
        setCheckoutRx(null);
        Alert.alert(
          isHindi ? 'ऑर्डर कन्फर्म' : 'Order Confirmed',
          isHindi ? 'आपका पार्टनर COD ऑर्डर सफलतापूर्वक दर्ज हो गया है।' : 'Your Partner COD order has been placed!'
        );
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
        shippingAddress: addr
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
        Alert.alert(
          isHindi ? 'भुगतान सफल' : 'Payment Successful',
          isHindi ? `₹${totals.payableNow.toFixed(2)} का भुगतान सफल रहा।` : `Paid ₹${totals.payableNow.toFixed(2)} successfully!`
        );
        fetchHistory();
      } else {
        Alert.alert('Verification Failed', 'Could not verify payment.');
      }
    } catch (e) {
      if (e?.code !== 2) {
        Alert.alert('Payment Error', e.response?.data?.message || e.description || 'Payment cancelled or failed.');
      }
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
        Alert.alert(
          isHindi ? 'भुगतान सफल' : 'Payment Successful',
          isHindi ? 'शेष राशि का भुगतान पूरा हो गया है!' : 'Pending balance paid successfully!'
        );
        fetchHistory();
      }
    } catch (e) {
      if (e?.code !== 2) {
        Alert.alert('Payment Error', e.response?.data?.message || e.description || 'Payment cancelled or failed.');
      }
    } finally {
      setPayingOrderId(null);
    }
  };

  const handleSelectBalanceCod = async (order) => {
    setPayingOrderId(order._id);
    try {
      await api.post(`/orders/public/${order._id}/balance-partner-cod`);
      Alert.alert(
        'Partner COD Selected',
        isHindi ? 'शेष राशि दुकान पर नकद जमा करें।' : 'Selected Partner COD for remaining balance.'
      );
      fetchHistory();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to select Partner COD.');
    } finally {
      setPayingOrderId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color="#1e293b" />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.headerTitle}>{isHindi ? 'ऑर्डर इतिहास' : 'Order History'}</Text>
        </View>
        <TouchableOpacity onPress={onRefresh} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#00bfa5" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#00bfa5']} />}
      >
        <OrderHistoryView
          prescriptions={prescriptions}
          orders={orders}
          pharmacyConfig={pharmacyConfig}
          loading={loading}
          isHindi={isHindi}
          onCheckoutRx={(rx) => { setCheckoutRx(rx); setPaymentMethod('Online'); }}
          onPayPendingBalance={handlePayPendingBalance}
          onSelectBalanceCod={handleSelectBalanceCod}
          payingOrderId={payingOrderId}
          onOrderMedicinePress={() => router.push('/order-medicine')}
          onReorder={(ord) => router.push({ pathname: '/order-medicine', params: { reorderOrderId: ord._id } })}
        />
      </ScrollView>

      {/* Checkout Modal for Verified Prescription */}
      <Modal visible={Boolean(checkoutRx)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            {checkoutRx && (() => {
              const totals = calcRxTotals(checkoutRx, pharmacyConfig);
              const addr = checkoutRx.pendingShippingAddress || {};
              const codOk = isPartnerCodEligible(addr, pharmacyConfig);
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
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#fff', borderRadius: 18, padding: 20 },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginBottom: 6 },
  billItemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  choiceChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  choiceChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  choiceChipText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  primaryBtn: {
    backgroundColor: '#00bfa5',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 }
});
