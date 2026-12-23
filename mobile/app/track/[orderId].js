import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  Linking,
  RefreshControl
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { formatShippingAddress } from '../../src/utils/addressHelper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import RazorpayCheckout from 'react-native-razorpay';
import api, { API_BASE_URL } from '../../src/services/api';
import { useTranslation } from '../../src/context/LanguageContext';
import { isPartnerCodEligible, resolveImageUrl, downloadAndSharePdf } from '../../src/components/OrderHistoryView';
import { formatRazorpayError } from '../../src/utils/razorpayError';

const getStatusIndex = (status) => {
  if (status === 'Awaiting Approval' || status === 'Payment Pending' || status === 'Doctor Consultation Pending') return 0;
  if (status === 'Advance Paid' || status === 'Processing') return 1;
  if (status === 'Ready for Packing') return 2;
  if (status === 'Ready for Dispatch' || status === 'Dispatched' || status === 'Assigned to Bus') return 3;
  if (['In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery'].includes(status)) return 4;
  if (status === 'Delivered') return 5;
  return 1;
};

export default function SharedTrackerScreen() {
  const { orderId } = useLocalSearchParams();
  const router = useRouter();
  const { locale } = useTranslation();
  const isHindi = locale === 'hi';

  const [order, setOrder] = useState(null);
  const [pharmacyConfig, setPharmacyConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [payingBalance, setPayingBalance] = useState(false);
  const [imageModalSrc, setImageModalSrc] = useState(null);

  const fetchOrder = useCallback(async () => {
    if (!orderId || orderId === 'undefined' || orderId === 'null') {
      setError('Order Details Not Found');
      setLoading(false);
      return;
    }
    try {
      const [ordRes, cfgRes] = await Promise.all([
        api.get(`/orders/public/${orderId}`),
        api.get('/settings/pharmacy/public').catch(() => ({ data: null }))
      ]);
      setOrder(ordRes.data);
      if (cfgRes?.data) setPharmacyConfig(cfgRes.data);
      setError(null);
    } catch (e) {
      setError(e.response?.data?.message || 'Order Details Not Found');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [orderId]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/order-history');
    }
  };

  const handlePayPendingBalance = async () => {
    const balanceDue = Number(order?.advancePaymentDetails?.balanceDue) || 0;
    if (!order || balanceDue <= 0) return;
    setPayingBalance(true);
    try {
      const { data: rzpOrder } = await api.post('/payment/create-order', {
        amount: balanceDue,
        orderId: order._id,
        type: 'order_balance',
        userId: order.user?._id || order.user,
        email: order.user?.email || 'guest@dharmarth.org',
        contact: order.shippingAddress?.phone || order.user?.mobile
      });

      const options = {
        key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_live_TlhzLU5ST8XRIt',
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || 'INR',
        name: 'The Dharmarth Medical Foundation',
        description: `Pending Balance for Order #${order._id.slice(-6).toUpperCase()}`,
        order_id: rzpOrder.order_id,
        prefill: {
          name: order.user?.name || '',
          contact: order.shippingAddress?.phone || order.user?.mobile || ''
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
        Alert.alert(isHindi ? 'भुगतान सफल' : 'Payment Successful', isHindi ? 'शेष राशि का भुगतान पूरा हो गया!' : 'Pending balance paid successfully!');
        await fetchOrder();
      }
    } catch (e) {
      const msg = formatRazorpayError(e);
      if (msg) Alert.alert('Payment Error', msg);
    } finally {
      setPayingBalance(false);
    }
  };

  const handleSelectBalanceCod = async () => {
    if (!order) return;
    setPayingBalance(true);
    try {
      await api.post(`/orders/public/${order._id}/balance-partner-cod`);
      Alert.alert('Partner COD Selected', isHindi ? 'शेष राशि दुकान पर नकद जमा करें।' : 'Selected Partner COD for remaining balance.');
      await fetchOrder();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to switch balance to Partner COD');
    } finally {
      setPayingBalance(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#3b82f6" />
          <Text style={styles.subText}>{isHindi ? 'ट्रैकर लोड हो रहा है...' : 'Securing Tracker Channel...'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !order) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#1e293b" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{isHindi ? 'ऑर्डर ट्रैकर' : 'Order Tracker'}</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={[styles.centerBox, { padding: 24 }]}>
          <Ionicons name="shield-outline" size={56} color="#ef4444" />
          <Text style={styles.errorTitle}>{isHindi ? 'लिंक अमान्य या समाप्त' : 'Link Expired or Invalid'}</Text>
          <Text style={styles.subText}>{error}</Text>
          <TouchableOpacity style={[styles.primaryBtn, { marginTop: 16, paddingHorizontal: 24 }]} onPress={fetchOrder}>
            <Text style={styles.primaryBtnText}>{isHindi ? 'पुनः प्रयास करें' : 'Retry'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const currentIdx = getStatusIndex(order.status);
  const steps = [
    { label: isHindi ? 'लंबित' : 'Pending', idx: 0, icon: 'clipboard-outline' },
    { label: isHindi ? 'प्रोसेसिंग' : 'Processing', idx: 1, icon: 'cube-outline' },
    { label: isHindi ? 'पैक किया गया' : 'Packed', idx: 2, icon: 'archive-outline' },
    { label: isHindi ? 'भेजने के लिए तैयार' : 'Ready to Ship', idx: 3, icon: 'checkmark-done-outline' },
    { label: isHindi ? 'रास्ते में' : 'Shipping', idx: 4, icon: 'car-outline' },
    { label: isHindi ? 'डिलीवर' : 'Delivered', idx: 5, icon: 'checkmark-circle-outline' }
  ];

  const hasDispatchInfo = ['Assigned to Bus', 'Dispatched', 'In Transit', 'Reached Destination', 'Arrived at Partner Shop', 'Ready for Direct Bus Pickup', 'Out for Delivery', 'Delivered'].includes(order.status)
    || Boolean(order.dispatchDetails?.busNumber);
  const busImage = resolveImageUrl(order.dispatchDetails?.busId?.image || order.dispatchDetails?.busImage);
  const bal = Number(order.advancePaymentDetails?.balanceDue) || 0;
  const isAdv = Boolean(order.advancePaymentDetails?.isAdvanceOrder);
  const canPayPending = bal > 0 && (!isAdv || Boolean(order.advancePaymentDetails?.restockedNotifiedAt));
  const codOk = isPartnerCodEligible(order.shippingAddress, pharmacyConfig);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color="#1e293b" />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>{isHindi ? 'ऑर्डर ट्रैकर' : 'Order Tracker'}</Text>
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#0284c7' }}>
            ORDER #{order._id.slice(-8).toUpperCase()}
          </Text>
        </View>
        <TouchableOpacity onPress={() => { setRefreshing(true); fetchOrder(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#00bfa5" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchOrder(); }} colors={['#00bfa5']} />}
      >
        {/* Status Timeline */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{isHindi ? 'लाइव स्थिति' : 'Order Status'}: {order.status}</Text>
          {steps.map((step, i) => {
            const done = currentIdx >= step.idx;
            return (
              <View key={step.idx} style={styles.timelineRow}>
                <View style={styles.timelineLeft}>
                  <View style={[styles.timelineDot, { backgroundColor: done ? '#10b981' : '#f1f5f9' }]}>
                    <Ionicons name={step.icon} size={17} color={done ? '#fff' : '#94a3b8'} />
                  </View>
                  {i !== steps.length - 1 && (
                    <View style={[styles.timelineLine, { backgroundColor: currentIdx > step.idx ? '#10b981' : '#e2e8f0' }]} />
                  )}
                </View>
                <View style={{ flex: 1, paddingTop: 6, paddingBottom: 16 }}>
                  <Text style={[styles.timelineLabel, { color: done ? '#0f172a' : '#94a3b8' }]}>{step.label}</Text>
                </View>
              </View>
            );
          })}
        </View>

        {/* Partner Shop Alert */}
        {order.status === 'Arrived at Partner Shop' && (
          <View style={styles.partnerAlert}>
            <Text style={{ fontWeight: '800', color: '#047857', fontSize: 14 }}>
              पार्सल पार्टनर दुकान पर पहुँच चुका है!
            </Text>
            <Text style={{ fontSize: 13, color: '#065f46', marginTop: 4 }}>
              दुकान: {order.partnerShop?.shopName || 'गाँव पार्टनर शॉप'} {order.partnerShop?.location ? `(${order.partnerShop.location})` : ''}
            </Text>
            {order.partnerShop?.pickupOtp && (
              <Text style={{ fontSize: 14, fontWeight: '900', color: '#065f46', marginTop: 6 }}>
                पिकअप OTP: {order.partnerShop.pickupOtp}
              </Text>
            )}
            {(Number(order.partnerShop?.amountToCollectFromCustomer) > 0 || order.paymentDetails?.method === 'PARTNER_COD' || bal > 0) && (
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#b45309', marginTop: 6 }}>
                नकद भुगतान (Partner COD): ₹{Number(order.partnerShop?.amountToCollectFromCustomer) || (bal > 0 ? bal : order.totalAmount)} दुकान पर जमा करें
              </Text>
            )}
          </View>
        )}

        {/* Direct Bus Pickup Alert */}
        {order.busPickupType === 'Direct Bus' && ['In Transit', 'Ready for Direct Bus Pickup'].includes(order.status) && (
          <View style={[styles.partnerAlert, { backgroundColor: '#eff6ff', borderColor: '#3b82f6' }]}>
            <Text style={{ fontWeight: '800', color: '#1d4ed8', fontSize: 14 }}>
              {order.status === 'Ready for Direct Bus Pickup' ? 'बस पहुँच चुकी है — सीधे बस ड्राइवर से दवाई लें!' : 'सीधे बस से पिकअप (गाँव में पार्टनर दुकान नहीं है)'}
            </Text>
            {Number(order.partnerShop?.amountToCollectFromCustomer) > 0 && (
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#b45309', marginTop: 4 }}>
                देय नकद राशि: ₹{order.partnerShop.amountToCollectFromCustomer}
              </Text>
            )}
          </View>
        )}

        {order.dispatchDetails?.delayMinutes > 0 && (
          <View style={[styles.partnerAlert, { backgroundColor: '#fffbeb', borderColor: '#f59e0b' }]}>
            <Text style={{ fontWeight: '800', color: '#92400e', fontSize: 13 }}>
              बस शेड्यूल अपडेट: {order.dispatchDetails.delayMinutes} मिनट की देरी। {order.dispatchDetails.scheduleNote || ''}
            </Text>
          </View>
        )}

        {/* Delhivery Home Delivery Tracking */}
        {order.deliveryMode === 'Home Delivery' && (
          <View style={[styles.card, { borderColor: '#bae6fd', borderWidth: 1, backgroundColor: '#f0f9ff' }]}>
            <Text style={[styles.sectionTitle, { color: '#0369a1' }]}>
              {isHindi ? 'Delhivery होम डिलीवरी ट्रैकिंग' : 'Delhivery Courier Tracking'}
            </Text>
            <View style={styles.gridRow}>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>{isHindi ? 'कूरियर' : 'COURIER'}</Text>
                <Text style={styles.cellVal}>{isHindi ? 'Delhivery होम डिलीवरी' : 'Delhivery'}</Text>
              </View>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>{isHindi ? 'वेबिल (AWB)' : 'WAYBILL (AWB)'}</Text>
                <Text style={styles.cellVal}>{order.delhiveryDetails?.waybill || (isHindi ? 'बुकिंग प्रतीक्षारत' : 'Pending Manifest')}</Text>
              </View>
            </View>
            <View style={[styles.gridRow, { marginTop: 10 }]}>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>{isHindi ? 'कूरियर स्थिति' : 'COURIER STATUS'}</Text>
                <Text style={[styles.cellVal, { color: '#0369a1' }]}>{order.delhiveryDetails?.courierStatus || order.status}</Text>
              </View>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>{isHindi ? 'वर्तमान स्थान' : 'LOCATION'}</Text>
                <Text style={styles.cellVal}>{order.delhiveryDetails?.courierStatusLocation || order.shippingAddress?.city || (isHindi ? 'रास्ते में' : 'In Transit')}</Text>
              </View>
            </View>
            {order.delhiveryDetails?.waybill && (
              <TouchableOpacity
                style={{ marginTop: 12, backgroundColor: '#0f172a', paddingVertical: 10, borderRadius: 10, alignItems: 'center' }}
                onPress={() => Linking.openURL(`https://www.delhivery.com/track/package/${order.delhiveryDetails.waybill}`)}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                  {isHindi ? 'Delhivery वेबसाइट पर ट्रैक करें' : 'Track on Delhivery Website'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Dispatch & Logistics */}
        {hasDispatchInfo && order.deliveryMode !== 'Home Delivery' && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{isHindi ? 'डिस्पैच विवरण' : 'Dispatch & Logistics'}</Text>
            <View style={styles.gridRow}>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>VEHICLE</Text>
                <Text style={styles.cellVal}>{order.dispatchDetails?.vehicleName || order.dispatchDetails?.busName || 'N/A'}</Text>
              </View>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>BUS NUMBER</Text>
                <Text style={styles.cellVal}>{order.dispatchDetails?.busNumber || 'N/A'}</Text>
              </View>
            </View>
            <View style={[styles.gridRow, { marginTop: 10 }]}>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>PICKUP LOCATION</Text>
                <Text style={styles.cellVal}>{order.dispatchDetails?.pickupLocation || order.dispatchDetails?.pickupStoppage || 'Finalizing Station...'}</Text>
              </View>
              <View style={styles.gridCell}>
                <Text style={styles.cellLabel}>DRIVER & MOBILE</Text>
                <Text style={styles.cellVal}>
                  {order.dispatchDetails?.driverName ? `${order.dispatchDetails.driverName} • ` : ''}
                  {order.dispatchDetails?.conductorNumber || (isHindi ? 'हैंडओवर पर दिखेगा' : 'Shared on handover')}
                </Text>
              </View>
            </View>
            <View style={{ marginTop: 10 }}>
              <Text style={styles.cellLabel}>ESTIMATED ARRIVAL</Text>
              <Text style={{ fontSize: 18, fontWeight: '900', color: '#2563eb', marginTop: 2 }}>
                {order.dispatchDetails?.estimatedArrivalTime || 'Awaiting Schedule'}
              </Text>
            </View>
            {busImage && (
              <TouchableOpacity style={styles.busImgBox} onPress={() => setImageModalSrc(busImage)}>
                <Image source={{ uri: busImage }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Pending Balance */}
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
            {codOk && order.paymentDetails?.method !== 'PARTNER_COD' && (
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

        {/* Order Summary */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>{isHindi ? 'ऑर्डर विवरण' : 'Order Summary'}</Text>
          {(order.items || []).map((item, idx) => (
            <View key={idx} style={styles.itemRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemName}>{item.name || item.medicineName}</Text>
                <Text style={styles.itemSub}>
                  {item.quantity} Unit{item.quantity > 1 ? 's' : ''}{item.frequency ? ` • ${item.frequency}` : ''}
                </Text>
              </View>
              <Text style={styles.itemPrice}>₹{Number(item.price || 0).toFixed(2)}</Text>
            </View>
          ))}
          <View style={styles.divider} />
          {(() => {
            const itemsSum = Number((order.items || []).reduce((s, it) => s + (Number(it.price) || 0), 0).toFixed(2));
            const sub = itemsSum > 0 ? itemsSum : (Number(order.financials?.subtotal) || 0);
            const pFee = Number(order.financials?.platformFee) || 0;
            const dFee = Number(order.financials?.deliveryCharge) || 0;
            const extraDiff = Number((Number(order.totalAmount || 0) - (sub + pFee + dFee)).toFixed(2));
            return (
              <View style={{ gap: 4, marginBottom: 8 }}>
                <View style={styles.feeRow}>
                  <Text style={{ fontSize: 12, color: '#64748b' }}>{isHindi ? 'दवाई कुल' : 'Medicines Subtotal'}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>₹{sub.toFixed(2)}</Text>
                </View>
                {pFee > 0 && (
                  <View style={styles.feeRow}>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>Platform Fee</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>₹{pFee.toFixed(2)}</Text>
                  </View>
                )}
                {dFee > 0 && (
                  <View style={styles.feeRow}>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>Delivery Charge</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>₹{dFee.toFixed(2)}</Text>
                  </View>
                )}
                {extraDiff > 0.01 && (
                  <View style={styles.feeRow}>
                    <Text style={{ fontSize: 12, color: '#64748b' }}>{isHindi ? 'डिलीवरी / अन्य शुल्क' : 'Delivery / Other Charges'}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>₹{extraDiff.toFixed(2)}</Text>
                  </View>
                )}
              </View>
            );
          })()}
          <View style={styles.feeRow}>
            <Text style={styles.totalLabel}>{isHindi ? 'कुल राशि' : 'Total Amount'}</Text>
            <Text style={styles.totalVal}>₹{Number(order.totalAmount || 0).toFixed(2)}</Text>
          </View>

          {order.shippingAddress && (
            <View style={styles.addressBox}>
              <Text style={{ fontWeight: '700', color: '#475569', fontSize: 12, marginBottom: 4 }}>
                {isHindi ? 'डिलीवरी पता' : 'Delivery Address'}
              </Text>
              <Text style={{ color: '#64748b', fontSize: 13, lineHeight: 19 }}>
                {formatShippingAddress(order.shippingAddress, { includeVillage: true, fallback: 'N/A' })}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.secondaryBtn, { marginTop: 12 }]}
            onPress={() => Linking.openURL(`${API_BASE_URL}/api/orders/public/${order._id}/invoice`)}
          >
            <Text style={styles.secondaryBtnText}>{isHindi ? 'रसीद डाउनलोड करें' : 'Download Receipt'}</Text>
          </TouchableOpacity>

          {(order.doctorConsultation?.status === 'Approved' || order.prescription?.doctorConsultation?.status === 'Approved') && (
            <TouchableOpacity
              style={[styles.primaryBtn, { marginTop: 8, backgroundColor: '#4f46e5', flexDirection: 'row', gap: 6 }]}
              onPress={() =>
                downloadAndSharePdf(
                  `${API_BASE_URL}/api/orders/public/${order._id}/doctor-prescription`,
                  `Doctor_Rx_${String(order._id).slice(-6).toUpperCase()}.pdf`,
                  false
                )
              }
            >
              <Ionicons name="download-outline" size={16} color="#fff" />
              <Text style={styles.primaryBtnText}>
                {isHindi ? 'डॉक्टर प्रिस्क्रिप्शन PDF डाउनलोड करें' : 'Download Doctor Prescription PDF'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      <Modal visible={Boolean(imageModalSrc)} transparent animationType="fade">
        <View style={styles.imageModalOverlay}>
          <TouchableOpacity style={styles.closeImgBtn} onPress={() => setImageModalSrc(null)}>
            <Ionicons name="close-circle" size={34} color="#fff" />
          </TouchableOpacity>
          {imageModalSrc && (
            <Image source={{ uri: imageModalSrc }} style={{ width: '100%', height: '75%' }} resizeMode="contain" />
          )}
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
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  subText: { fontSize: 13, color: '#64748b', marginTop: 4, textAlign: 'center' },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginBottom: 12 },
  timelineRow: { flexDirection: 'row', gap: 12 },
  timelineLeft: { alignItems: 'center' },
  timelineDot: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  timelineLine: { width: 2, flex: 1, minHeight: 18 },
  timelineLabel: { fontSize: 14, fontWeight: '700' },
  partnerAlert: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#10b981', borderRadius: 14, padding: 14 },
  gridRow: { flexDirection: 'row', gap: 12 },
  gridCell: { flex: 1, backgroundColor: '#f8fafc', padding: 10, borderRadius: 10 },
  cellLabel: { fontSize: 10, fontWeight: '800', color: '#94a3b8' },
  cellVal: { fontSize: 13, fontWeight: '700', color: '#1e293b', marginTop: 2 },
  busImgBox: { height: 140, borderRadius: 12, overflow: 'hidden', marginTop: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  itemName: { fontSize: 14, fontWeight: '700', color: '#1e293b' },
  itemSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  itemPrice: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  feeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  totalVal: { fontSize: 17, fontWeight: '900', color: '#16a34a' },
  addressBox: { marginTop: 12, padding: 12, backgroundColor: '#f8fafc', borderRadius: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  pendingBox: { padding: 12, borderRadius: 12, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fcd34d' },
  pendingTitle: { fontSize: 13, fontWeight: '800', color: '#92400e', marginBottom: 8 },
  primaryBtn: { backgroundColor: '#00bfa5', paddingVertical: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  secondaryBtn: { paddingVertical: 11, borderRadius: 10, borderWidth: 1.5, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  secondaryBtnText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  imageModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: 16 },
  closeImgBtn: { position: 'absolute', top: 44, right: 20, zIndex: 10 }
});
