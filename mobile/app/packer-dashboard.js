import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Switch
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import api from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { isPackerRole, getExclusiveStaffPortalRoute } from '../src/utils/roleHelper';

export default function PackerDashboardScreen() {
  const { user, loading: authLoading, logout } = useAuth();
  const isExclusiveStaff = Boolean(getExclusiveStaffPortalRoute(user));
  const router = useRouter();
  const authorized = isPackerRole(user);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [verifiedMap, setVerifiedMap] = useState({});
  const [sealMap, setSealMap] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [activeTab, setActiveTab] = useState('to_pack'); // 'to_pack' | 'ready' | 'dispatched'

  const fetchQueue = useCallback(async () => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/orders/packing-queue');
      setOrders(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to load packing queue');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authorized]);

  useEffect(() => {
    if (!authLoading) fetchQueue();
  }, [authLoading, fetchQueue]);

  if (authLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#0284c7" />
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
          <Text style={styles.headerTitle}>Medicine Packing Station</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.centerBox}>
          <Ionicons name="lock-closed" size={52} color="#ef4444" />
          <Text style={styles.deniedTitle}>Access Restricted</Text>
          <Text style={styles.deniedSub}>This portal is only available for Medicine Packer accounts.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const toggleItem = (orderId, idx) => {
    setVerifiedMap((prev) => ({
      ...prev,
      [orderId]: {
        ...(prev[orderId] || {}),
        [idx]: !prev[orderId]?.[idx]
      }
    }));
  };

  const handleStartPacking = async (order) => {
    setSubmittingId(order._id);
    try {
      await api.post(`/orders/${order._id}/start-packing`);
      Alert.alert('Updated', `Order #${String(order._id).slice(-6).toUpperCase()} moved to Ready for Packing.`);
      fetchQueue();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to start packing');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleBookDelhivery = async (order) => {
    setSubmittingId(order._id);
    try {
      const res = await api.post(`/delivery/orders/${order._id}/delhivery/create`);
      Alert.alert('Delhivery Booked', `AWB Generated: ${res.data?.waybill}`);
      fetchQueue();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to book Delhivery shipment');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleSyncDelhivery = async (order) => {
    setSubmittingId(order._id);
    try {
      const res = await api.get(`/delivery/orders/${order._id}/delhivery/track`);
      Alert.alert('Tracking Synced', `Status: ${res.data?.tracking?.courierStatus || res.data?.order?.status}`);
      fetchQueue();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to sync Delhivery tracking');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleMarkPacked = async (order) => {
    const checks = verifiedMap[order._id] || {};
    const allChecked = (order.items || []).every((_, idx) => Boolean(checks[idx]));
    if (!allChecked) {
      Alert.alert('Verification Required', 'Please check off all medicine items before sealing.');
      return;
    }
    if (!sealMap[order._id]) {
      Alert.alert('Seal Required', 'Please confirm the tamper-evident seal is affixed.');
      return;
    }
    setSubmittingId(order._id);
    try {
      await api.post(`/orders/${order._id}/pack`, {
        tamperSealVerified: true,
        packerNotes: `All ${order.items?.length || 0} items verified for ${order.courseDays || 15} days supply.`
      });
      Alert.alert('Packed', `Order #${String(order._id).slice(-6).toUpperCase()} is now Ready for Dispatch!`);
      fetchQueue();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to mark order packed');
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {!isExclusiveStaff && (
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#0f172a" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1, marginLeft: isExclusiveStaff ? 0 : 10 }}>
          <Text style={styles.headerTitle}>Medicine Packing Station</Text>
          <Text style={styles.headerSub}>Pending: {orders.length}</Text>
        </View>
        <TouchableOpacity onPress={() => { setRefreshing(true); fetchQueue(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#0284c7" />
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

      <View style={{ flexDirection: 'row', backgroundColor: '#fff', padding: 10, gap: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
        {[
          { key: 'to_pack', label: `To Pack (${orders.filter(o => o.status === 'Processing' || o.status === 'Ready for Packing').length})` },
          { key: 'ready', label: `Dispatch (${orders.filter(o => o.status === 'Ready for Dispatch').length})` },
          { key: 'dispatched', label: `Sent (${orders.filter(o => o.status === 'In Transit' || o.status === 'Delivered').length})` }
        ].map((t) => (
          <TouchableOpacity
            key={t.key}
            onPress={() => setActiveTab(t.key)}
            style={{
              flex: 1,
              paddingVertical: 8,
              borderRadius: 8,
              alignItems: 'center',
              backgroundColor: activeTab === t.key ? '#0284c7' : '#f1f5f9'
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: activeTab === t.key ? '#fff' : '#475569' }}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#0284c7" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchQueue(); }} colors={['#0284c7']} />}
        >
          {(() => {
            const visibleOrders = orders.filter((o) => {
              if (activeTab === 'to_pack') return o.status === 'Processing' || o.status === 'Ready for Packing';
              if (activeTab === 'ready') return o.status === 'Ready for Dispatch';
              return o.status === 'In Transit' || o.status === 'Delivered';
            });
            if (visibleOrders.length === 0) {
              return (
                <View style={styles.emptyCard}>
                  <Ionicons name="cube-outline" size={44} color="#94a3b8" />
                  <Text style={styles.emptyText}>No orders in this tab.</Text>
                </View>
              );
            }
            return visibleOrders.map((order) => {
              const checks = verifiedMap[order._id] || {};
              const sealed = Boolean(sealMap[order._id]);

              return (
                <View key={order._id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.orderId}>Order #{String(order._id).slice(-6).toUpperCase()}</Text>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{order.status}</Text>
                    </View>
                  </View>

                  <Text style={styles.patientName}>{order.recipientDetails?.patientName || order.user?.name || 'Patient'}</Text>
                  <Text style={styles.addrText}>
                    {order.shippingAddress?.villageName || order.shippingAddress?.city || ''} {order.shippingAddress?.zip || ''} • {order.deliveryMode === 'Home Delivery' ? 'Home Delivery (Delhivery)' : (order.busPickupType || 'Bus / Partner')}
                  </Text>
                  {(order.packingDetails?.packedByName || order.packingDetails?.dispatchedByName) && (
                    <Text style={{ fontSize: 11, color: '#475569', fontWeight: '600', marginTop: 4 }}>
                      {order.packingDetails?.packedByName ? `Packed by: ${order.packingDetails.packedByName}` : ''}
                      {order.packingDetails?.dispatchedByName ? ` • Dispatched by: ${order.packingDetails.dispatchedByName}` : ''}
                    </Text>
                  )}

                  <View style={styles.itemsBox}>
                    {(order.items || []).map((item, idx) => {
                      const isDone = Boolean(checks[idx]);
                      return (
                        <TouchableOpacity key={idx} style={styles.itemCheckRow} onPress={() => toggleItem(order._id, idx)}>
                          <Ionicons name={isDone ? 'checkbox' : 'square-outline'} size={22} color={isDone ? '#059669' : '#64748b'} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.itemName}>{item.name || item.medicineName}</Text>
                            <Text style={styles.itemMeta}>Qty: {item.quantity || 1}{item.margBatch ? ` • Batch: ${item.margBatch}` : ''}</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {order.hasPendingBalance && (
                    <View style={{ backgroundColor: '#fef2f2', padding: 10, borderRadius: 8, marginTop: 8, borderWidth: 1, borderColor: '#fecaca' }}>
                      <Text style={{ color: '#b91c1c', fontSize: 12, fontWeight: '700' }}>
                        Full Payment Pending (Balance Due: ₹{Number(order.balanceDue || 0).toFixed(2)}) — Dispatch blocked
                      </Text>
                    </View>
                  )}

                  {order.status === 'Processing' && (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#2563eb' }]}
                      onPress={() => handleStartPacking(order)}
                      disabled={submittingId === order._id}
                    >
                      <Text style={styles.primaryBtnText}>
                        {submittingId === order._id ? 'Updating...' : 'Start Packing'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {order.status === 'Ready for Packing' && !order.hasPendingBalance && (
                    <>
                      <View style={styles.sealRow}>
                        <Text style={styles.sealLabel}>Tamper-evident seal affixed?</Text>
                        <Switch value={sealed} onValueChange={(v) => setSealMap((prev) => ({ ...prev, [order._id]: v }))} />
                      </View>
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={() => handleMarkPacked(order)}
                        disabled={submittingId === order._id}
                      >
                        <Text style={styles.primaryBtnText}>
                          {submittingId === order._id ? 'Saving...' : 'Mark Ready for Dispatch'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}

                  {order.status === 'Ready for Dispatch' && order.deliveryMode === 'Home Delivery' && !order.delhiveryDetails?.waybill && !order.hasPendingBalance && (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#0284c7' }]}
                      onPress={() => handleBookDelhivery(order)}
                      disabled={submittingId === order._id}
                    >
                      <Text style={styles.primaryBtnText}>
                        {submittingId === order._id ? 'Booking...' : 'Book Delhivery (Generate AWB)'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {order.delhiveryDetails?.waybill && (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#0d9488' }]}
                      onPress={() => handleSyncDelhivery(order)}
                      disabled={submittingId === order._id}
                    >
                      <Text style={styles.primaryBtnText}>
                        Sync Tracking (AWB: {order.delhiveryDetails.waybill})
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            });
          })()}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  iconBtn: { padding: 4 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  headerSub: { fontSize: 12, color: '#0284c7', fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  deniedTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  deniedSub: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 6 },
  listContent: { padding: 12, gap: 12, paddingBottom: 40 },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, padding: 30, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  emptyText: { marginTop: 10, color: '#64748b', fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  orderId: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  statusPill: { backgroundColor: '#e0f2fe', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 11, fontWeight: '800', color: '#0369a1' },
  patientName: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  addrText: { fontSize: 12, color: '#64748b', marginTop: 3 },
  itemsBox: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0', gap: 8 },
  itemCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  itemName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  itemMeta: { fontSize: 11, color: '#64748b' },
  sealRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  sealLabel: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  primaryBtn: { backgroundColor: '#0284c7', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 12 },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 }
});
