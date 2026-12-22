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
  TextInput,
  RefreshControl,
  Linking,
  Switch
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { isPartnerRole, getExclusiveStaffPortalRoute } from '../src/utils/roleHelper';

export default function PartnerShopScreen() {
  const { user, loading: authLoading, logout } = useAuth();
  const isExclusiveStaff = Boolean(getExclusiveStaffPortalRoute(user));
  const router = useRouter();
  const authorized = isPartnerRole(user);

  const [orders, setOrders] = useState([]);
  const [summary, setSummary] = useState({ totalCollected: 0, pendingToAdmin: 0, settledToAdmin: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('incoming');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [cashCollected, setCashCollected] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const fetchOrders = useCallback(async () => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    try {
      const [ordRes, sumRes] = await Promise.all([
        api.get('/partner-shop/orders'),
        api.get('/partner-shop/settlement-summary').catch(() => ({ data: { totalCollected: 0, pendingToAdmin: 0, settledToAdmin: 0 } }))
      ]);
      setOrders(Array.isArray(ordRes.data) ? ordRes.data : []);
      if (sumRes?.data) setSummary(sumRes.data);
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to load partner shop orders');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authorized]);

  useEffect(() => {
    if (!authLoading) fetchOrders();
  }, [authLoading, fetchOrders]);

  if (authLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#059669" />
        </View>
      </SafeAreaView>
    );
  }

  if (!authorized) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#0f172a" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Village Partner Portal</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.centerBox}>
          <Ionicons name="lock-closed" size={52} color="#ef4444" />
          <Text style={styles.deniedTitle}>Access Restricted</Text>
          <Text style={styles.deniedSub}>This console is only available for assigned Village Partner accounts.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const handleReceiveFromBus = async (orderId) => {
    try {
      await api.post(`/partner-shop/orders/${orderId}/receive-bus`);
      Alert.alert('Success', 'Parcel confirmed received from bus! Customer has been notified with Pickup OTP.');
      fetchOrders();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to confirm parcel receipt');
    }
  };

  const handleCompleteHandover = async () => {
    if (!selectedOrder) return;
    if (!otpInput.trim()) {
      Alert.alert('OTP Required', 'Please enter the 4-digit Pickup OTP from the customer.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/partner-shop/orders/${selectedOrder._id}/handover-otp`, {
        otp: otpInput.trim(),
        cashCollected
      });
      Alert.alert('Delivered', 'Medicine handed over to patient successfully!');
      setSelectedOrder(null);
      setOtpInput('');
      fetchOrders();
    } catch (e) {
      Alert.alert('Verification Failed', e.response?.data?.message || 'Invalid OTP or handover error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!selectedOrder) return;
    try {
      await api.post(`/partner-shop/orders/${selectedOrder._id}/resend-otp`);
      Alert.alert('OTP Sent', 'Pickup OTP has been resent to the customer!');
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to resend OTP');
    }
  };

  const incomingOrders = orders.filter((o) =>
    ['Assigned to Bus', 'In Transit', 'Reached Destination', 'Ready for Dispatch', 'Out for Delivery'].includes(o.status)
  );
  const inShopOrders = orders.filter((o) => o.status === 'Arrived at Partner Shop');
  const completedOrders = orders.filter((o) => o.status === 'Delivered');

  const visibleOrders = activeTab === 'incoming' ? incomingOrders : activeTab === 'in_shop' ? inShopOrders : completedOrders;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {!isExclusiveStaff && (
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#0f172a" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1, marginLeft: isExclusiveStaff ? 0 : 10 }}>
          <Text style={styles.headerTitle}>Village Partner Console</Text>
          <Text style={styles.headerSub}>{user?.assignedShopName || user?.assignedVillage || 'Partner Shop'}</Text>
        </View>
        <TouchableOpacity onPress={() => { setRefreshing(true); fetchOrders(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#059669" />
        </TouchableOpacity>
        {isExclusiveStaff && (
          <TouchableOpacity
            onPress={async () => {
              await logout();
              router.replace('/(tabs)');
            }}
            style={[styles.iconBtn, { marginLeft: 4 }]}
          >
            <Ionicons name="log-out-outline" size={22} color="#dc2626" />
          </TouchableOpacity>
        )}
      </View>

      {/* COD & Admin Settlement Banner */}
      <View style={styles.summaryBar}>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryLabel}>COD Collected</Text>
          <Text style={styles.summaryVal}>₹{summary.totalCollected || 0}</Text>
        </View>
        <View style={[styles.summaryBox, { backgroundColor: '#fffbeb', borderColor: '#fde68a' }]}>
          <Text style={[styles.summaryLabel, { color: '#b45309' }]}>Due to Admin</Text>
          <Text style={[styles.summaryVal, { color: '#92400e' }]}>₹{summary.pendingToAdmin || 0}</Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsRow}>
        {[
          { key: 'incoming', label: `Incoming (${incomingOrders.length})` },
          { key: 'in_shop', label: `In Shop (${inShopOrders.length})` },
          { key: 'completed', label: `Done (${completedOrders.length})` }
        ].map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[styles.tabBtn, activeTab === t.key && styles.tabBtnActive]}
            onPress={() => setActiveTab(t.key)}
          >
            <Text style={[styles.tabText, activeTab === t.key && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#059669" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchOrders(); }} colors={['#059669']} />}
        >
          {visibleOrders.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="storefront-outline" size={44} color="#94a3b8" />
              <Text style={styles.emptyText}>No orders in this section right now.</Text>
            </View>
          ) : (
            visibleOrders.map((order) => {
              const custDue = Number(order.partnerShop?.amountToCollectFromCustomer)
                || Number(order.advancePaymentDetails?.balanceDue)
                || (order.paymentDetails?.method === 'PARTNER_COD' ? Number(order.totalAmount || 0) : 0);
              const isCod = custDue > 0;
              const patientPhone = order.recipientDetails?.patientPhone || order.shippingAddress?.phone || order.user?.mobile;
              const driverPhone = order.dispatchDetails?.conductorNumber;

              return (
                <View key={order._id} style={styles.orderCard}>
                  <View style={styles.cardTop}>
                    <Text style={styles.orderId}>#{order._id.slice(-6).toUpperCase()}</Text>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{order.status}</Text>
                    </View>
                  </View>

                  <Text style={styles.patientName}>{order.recipientDetails?.patientName || order.user?.name || 'Patient'}</Text>
                  {patientPhone ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${patientPhone}`)} style={styles.phoneRow}>
                      <Ionicons name="call" size={14} color="#0284c7" />
                      <Text style={styles.phoneText}>{patientPhone}</Text>
                    </TouchableOpacity>
                  ) : null}

                  <View style={styles.busBox}>
                    <Text style={styles.busTitle}>
                      🚌 {order.dispatchDetails?.busName || order.dispatchDetails?.vehicleName || 'Bus'}: {order.dispatchDetails?.busNumber || 'Pending'}
                    </Text>
                    <Text style={styles.busMeta}>
                      Driver: {order.dispatchDetails?.driverName || 'N/A'} {driverPhone ? `(${driverPhone})` : ''}
                    </Text>
                    <Text style={styles.busMeta}>
                      Stop: {order.dispatchDetails?.pickupLocation || order.dispatchDetails?.pickupStoppage || order.shippingAddress?.stoppageName || order.shippingAddress?.villageName || order.partnerShop?.location || order.shippingAddress?.city || 'Assigned Stop'}
                    </Text>
                    <Text style={styles.busMeta}>
                      ETA: {order.dispatchDetails?.estimatedArrivalTime || 'On Schedule'}
                      {order.dispatchDetails?.delayMinutes > 0 ? ` (+${order.dispatchDetails.delayMinutes}m delay)` : ''}
                    </Text>
                  </View>

                  {activeTab === 'incoming' && (
                    <>
                      <Text style={styles.codLine}>
                        Collect from Customer: {isCod ? `₹${custDue}` : 'Paid Online (₹0)'}
                      </Text>
                      <TouchableOpacity style={styles.primaryBtn} onPress={() => handleReceiveFromBus(order._id)}>
                        <Text style={styles.primaryBtnText}>Confirm Parcel Received from Bus</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  {activeTab === 'in_shop' && (
                    <>
                      <View style={[styles.codBanner, !isCod && { backgroundColor: '#ecfdf5', borderColor: '#a7f3d0' }]}>
                        <Text style={[styles.codBannerText, !isCod && { color: '#065f46' }]}>
                          {isCod ? `Collect Cash on Handover: ₹${custDue}` : 'Fully Paid Online (No Cash to Collect)'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#0284c7' }]}
                        onPress={() => {
                          setSelectedOrder(order);
                          setOtpInput('');
                          setCashCollected(isCod);
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Verify OTP & Hand Over</Text>
                      </TouchableOpacity>
                    </>
                  )}

                  {activeTab === 'completed' && order.partnerShop?.codCollected && (
                    <Text style={styles.doneCodText}>
                      Cash Collected: ₹{order.partnerShop?.codAmount || 0} • Admin Settlement: {order.partnerShop?.adminSettlementStatus || 'Pending'}
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Handover OTP Modal */}
      <Modal visible={Boolean(selectedOrder)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Verify Patient Handover</Text>
            <Text style={styles.modalSub}>Enter the 4-digit Pickup OTP shown on the customer's phone:</Text>
            <TextInput
              style={styles.otpInput}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="e.g. 1234"
              value={otpInput}
              onChangeText={setOtpInput}
            />

            {selectedOrder && ((Number(selectedOrder.partnerShop?.amountToCollectFromCustomer) || Number(selectedOrder.advancePaymentDetails?.balanceDue) || (selectedOrder.paymentDetails?.method === 'PARTNER_COD' ? Number(selectedOrder.totalAmount) : 0)) > 0) && (
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>
                  Collected ₹{Number(selectedOrder.partnerShop?.amountToCollectFromCustomer) || Number(selectedOrder.advancePaymentDetails?.balanceDue) || selectedOrder.totalAmount} cash?
                </Text>
                <Switch value={cashCollected} onValueChange={setCashCollected} />
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={handleResendOtp} disabled={submitting}>
                <Text style={styles.cancelBtnText}>Resend OTP</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelectedOrder(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} onPress={handleCompleteHandover} disabled={submitting}>
                <Text style={styles.primaryBtnText}>{submitting ? 'Verifying...' : 'Complete Handover'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  iconBtn: { padding: 4 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  headerSub: { fontSize: 12, color: '#059669', fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  deniedTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  deniedSub: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 6 },
  summaryBar: { flexDirection: 'row', gap: 10, padding: 12 },
  summaryBox: { flex: 1, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0', borderRadius: 12, padding: 10 },
  summaryLabel: { fontSize: 11, fontWeight: '700', color: '#065f46' },
  summaryVal: { fontSize: 18, fontWeight: '900', color: '#047857', marginTop: 2 },
  tabsRow: { flexDirection: 'row', paddingHorizontal: 12, gap: 8, marginBottom: 8 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: '#e2e8f0', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#059669' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  tabTextActive: { color: '#fff' },
  listContent: { padding: 12, gap: 12, paddingBottom: 40 },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, padding: 30, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  emptyText: { marginTop: 10, color: '#64748b', fontWeight: '600' },
  orderCard: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  orderId: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  statusPill: { backgroundColor: '#e0f2fe', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 11, fontWeight: '800', color: '#0369a1' },
  patientName: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  phoneText: { fontSize: 13, color: '#0284c7', fontWeight: '700' },
  busBox: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  busTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  busMeta: { fontSize: 12, color: '#475569', marginTop: 2 },
  codLine: { fontSize: 12, fontWeight: '700', color: '#b45309', marginTop: 10 },
  codBanner: { backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 8, padding: 8, marginTop: 10 },
  codBannerText: { fontSize: 12, fontWeight: '800', color: '#92400e' },
  doneCodText: { fontSize: 12, fontWeight: '700', color: '#065f46', marginTop: 10 },
  primaryBtn: { backgroundColor: '#059669', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  modalBox: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  modalSub: { fontSize: 13, color: '#475569', marginTop: 6 },
  otpInput: { borderWidth: 1.5, borderColor: '#cbd5e1', borderRadius: 10, padding: 12, fontSize: 18, fontWeight: '800', letterSpacing: 4, textAlign: 'center', marginTop: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  switchLabel: { fontSize: 13, fontWeight: '700', color: '#1e293b', flex: 1, marginRight: 8 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16, alignItems: 'center' },
  cancelBtn: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', marginTop: 10 },
  cancelBtnText: { fontWeight: '700', color: '#475569' }
});
