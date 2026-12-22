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
  Image
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import api from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { isDeliveryRole, getExclusiveStaffPortalRoute } from '../src/utils/roleHelper';

export default function DeliveryBoyScreen() {
  const { user, loading: authLoading, logout } = useAuth();
  const isExclusiveStaff = Boolean(getExclusiveStaffPortalRoute(user));
  const router = useRouter();
  const authorized = isDeliveryRole(user);

  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('Assigned');
  const getNowHHMM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const computeEtaPreview = (hhmm, mins) => {
    if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return '';
    const [hh, mm] = hhmm.split(':').map(Number);
    const d = new Date();
    d.setHours(hh, mm + (Number(mins) || 15), 0, 0);
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [busNumber, setBusNumber] = useState('');
  const [busName, setBusName] = useState('');
  const [driverNumber, setDriverNumber] = useState('');
  const [startTime, setStartTime] = useState(getNowHHMM());
  const [handoverImage, setHandoverImage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const fetchAssignments = useCallback(async () => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/delivery/my-assignments');
      setAssignments(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to load assignments');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authorized]);

  useEffect(() => {
    if (!authLoading) fetchAssignments();
  }, [authLoading, fetchAssignments]);

  if (authLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2563eb" />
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
          <Text style={styles.headerTitle}>Delivery Runner Portal</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.centerBox}>
          <Ionicons name="lock-closed" size={52} color="#ef4444" />
          <Text style={styles.deniedTitle}>Access Restricted</Text>
          <Text style={styles.deniedSub}>This console is only available for Delivery Rider / Dispatch staff accounts.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const handleMarkInTransit = async (id) => {
    try {
      await api.patch(`/delivery/assignments/${id}/status`, { status: 'In Transit' });
      Alert.alert('Updated', 'Assignment marked In Transit!');
      fetchAssignments();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to update status');
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  };

  const handleSelectSameBus = (busId) => {
    const matching = filtered.filter((a) => (a.busId?._id || a.busId) === busId).map((a) => a._id);
    setSelectedIds(matching);
  };

  const handlePickHandoverPhoto = async (useCamera = false) => {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission Required', 'Camera permission is required to take a bus handover photo.');
          return;
        }
      }
      const res = useCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.7
          });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const fd = new FormData();
      fd.append('image', { uri: asset.uri, name: 'handover.jpg', type: 'image/jpeg' });
      setUploading(true);
      const upRes = await api.post('/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setHandoverImage(upRes.data?.imageUrl || '');
    } catch (e) {
      Alert.alert('Upload Failed', 'Could not upload bus handover photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleCompleteHandover = async () => {
    if (!selectedAssignment) return;
    const isBulk = selectedAssignment._id === 'BULK';
    setSubmitting(true);
    try {
      if (isBulk) {
        await api.patch('/delivery/assignments/bulk-status', {
          assignmentIds: selectedIds,
          status: 'Delivered',
          busNumber: busNumber.trim(),
          busName: busName.trim(),
          driverNumber: driverNumber.trim(),
          startTime: startTime.trim(),
          handoverImage
        });
        Alert.alert('Handover Complete', `${selectedIds.length} parcels handed over to bus!`);
        setSelectedIds([]);
      } else {
        await api.patch(`/delivery/assignments/${selectedAssignment._id}/status`, {
          status: 'Delivered',
          busNumber: busNumber.trim(),
          busName: busName.trim(),
          driverNumber: driverNumber.trim(),
          startTime: startTime.trim(),
          handoverImage
        });
        Alert.alert('Handover Complete', 'Parcel handed over to bus conductor & customer notified!');
      }
      setSelectedAssignment(null);
      setHandoverImage('');
      fetchAssignments();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to complete handover');
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = assignments.filter((a) => a.status === filter);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {!isExclusiveStaff && (
          <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={24} color="#0f172a" />
          </TouchableOpacity>
        )}
        <View style={{ flex: 1, marginLeft: isExclusiveStaff ? 0 : 10 }}>
          <Text style={styles.headerTitle}>Delivery Runner Portal</Text>
          <Text style={styles.headerSub}>{user?.name || 'Delivery Staff'}</Text>
        </View>
        <TouchableOpacity onPress={() => { setRefreshing(true); fetchAssignments(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#2563eb" />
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

      <View style={styles.tabsRow}>
        {['Assigned', 'In Transit', 'Delivered'].map((tab) => {
          const count = assignments.filter((a) => a.status === tab).length;
          return (
            <TouchableOpacity
              key={tab}
              style={[styles.tabBtn, filter === tab && styles.tabBtnActive]}
              onPress={() => { setFilter(tab); setSelectedIds([]); }}
            >
              <Text style={[styles.tabText, filter === tab && styles.tabTextActive]}>{tab} ({count})</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {filter !== 'Delivered' && filtered.length > 1 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#eff6ff', borderBottomWidth: 1, borderBottomColor: '#bfdbfe' }}>
          <TouchableOpacity
            onPress={() => setSelectedIds(selectedIds.length === filtered.length ? [] : filtered.map((a) => a._id))}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#1d4ed8' }}>
              {selectedIds.length === filtered.length ? 'Unselect All' : `Select All (${filtered.length})`}
            </Text>
          </TouchableOpacity>
          {selectedIds.length > 0 && (
            <TouchableOpacity
              style={{ backgroundColor: '#2563eb', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 }}
              onPress={() => {
                const first = assignments.find((a) => a._id === selectedIds[0]);
                setSelectedAssignment({
                  _id: 'BULK',
                  count: selectedIds.length,
                  busId: first?.busId,
                  pickupStoppage: first?.pickupStoppage,
                  stoppageTravelMinutes: first?.stoppageTravelMinutes
                });
                setBusNumber(first?.busId?.busNumber || first?.busNumber || '');
                setBusName(first?.busId?.busName || first?.vehicleName || '');
                setDriverNumber(first?.busId?.mobileNumber || first?.driverNumber || '');
                setStartTime(getNowHHMM());
                setHandoverImage('');
              }}
            >
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>
                Handover Selected ({selectedIds.length}) to Bus
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchAssignments(); }} colors={['#2563eb']} />}
        >
          {filtered.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="bicycle-outline" size={44} color="#94a3b8" />
              <Text style={styles.emptyText}>No {filter.toLowerCase()} deliveries.</Text>
            </View>
          ) : (
            filtered.map((a) => {
              const order = a.orderId || {};
              const bus = a.busId || {};
              const custPhone = order.shippingAddress?.phone || order.user?.mobile;
              return (
                <View key={a._id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {a.status !== 'Delivered' && (
                        <TouchableOpacity onPress={() => toggleSelect(a._id)}>
                          <Ionicons
                            name={selectedIds.includes(a._id) ? 'checkbox' : 'square-outline'}
                            size={22}
                            color={selectedIds.includes(a._id) ? '#2563eb' : '#64748b'}
                          />
                        </TouchableOpacity>
                      )}
                      <Text style={styles.orderId}>Order #{String(order._id || a._id).slice(-6).toUpperCase()}</Text>
                    </View>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>{a.status}</Text>
                    </View>
                  </View>

                  <Text style={styles.patientName}>{order.user?.name || 'Customer'}</Text>
                  {custPhone ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${custPhone}`)} style={styles.phoneRow}>
                      <Ionicons name="call" size={14} color="#2563eb" />
                      <Text style={styles.phoneText}>{custPhone}</Text>
                    </TouchableOpacity>
                  ) : null}

                  <Text style={styles.addrText}>
                    {order.shippingAddress?.street || ''} {order.shippingAddress?.villageName || order.shippingAddress?.city || ''} {order.shippingAddress?.zip || ''}
                  </Text>

                  <View style={styles.busBox}>
                    <Text style={styles.busTitle}>
                      🚌 {a.vehicleName || bus.busName || 'Guest Bus'}: {a.busNumber || bus.busNumber || 'Pending'}
                    </Text>
                    <Text style={styles.busMeta}>Stop: {a.pickupStoppage || 'Assigned Stop'} • ETA: {a.estimatedArrivalTime || 'Schedule'}</Text>
                    {bus.mobileNumber ? (
                      <TouchableOpacity onPress={() => Linking.openURL(`tel:${bus.mobileNumber}`)} style={{ marginTop: 4 }}>
                        <Text style={[styles.busMeta, { color: '#2563eb', fontWeight: '700' }]}>📞 Driver: {bus.driverName || ''} ({bus.mobileNumber})</Text>
                      </TouchableOpacity>
                    ) : null}
                    {a.status !== 'Delivered' && (a.busId?._id || a.busId) && filtered.filter(x => (x.busId?._id || x.busId) === (a.busId?._id || a.busId)).length > 1 && (
                      <TouchableOpacity onPress={() => handleSelectSameBus(a.busId?._id || a.busId)} style={{ marginTop: 6 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369a1' }}>+ Select all orders for this bus</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {a.status === 'Assigned' && (
                    <View style={styles.btnRow}>
                      <TouchableOpacity style={[styles.primaryBtn, { flex: 1, backgroundColor: '#f59e0b' }]} onPress={() => handleMarkInTransit(a._id)}>
                        <Text style={styles.primaryBtnText}>Start Transit</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { flex: 1 }]}
                        onPress={() => {
                          setSelectedAssignment(a);
                          setBusNumber(bus.busNumber || a.busNumber || '');
                          setBusName(bus.busName || a.vehicleName || '');
                          setDriverNumber(bus.mobileNumber || a.driverNumber || '');
                          setStartTime(getNowHHMM());
                          setHandoverImage('');
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Handover to Bus</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {a.status === 'In Transit' && (
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => {
                        setSelectedAssignment(a);
                        setBusNumber(bus.busNumber || a.busNumber || '');
                        setBusName(bus.busName || a.vehicleName || '');
                        setDriverNumber(bus.mobileNumber || a.driverNumber || '');
                        setStartTime(getNowHHMM());
                        setHandoverImage('');
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Confirm Bus Handover</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Bus Handover Modal */}
      <Modal visible={Boolean(selectedAssignment)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>
              {selectedAssignment?._id === 'BULK'
                ? `Handover ${selectedIds.length} Orders to Bus`
                : 'Handover Parcel to Guest Bus'}
            </Text>
            {selectedAssignment?.pickupStoppage ? (
              <Text style={{ fontSize: 12, color: '#0369a1', fontWeight: '700', marginBottom: 8 }}>
                Stop: {selectedAssignment.pickupStoppage} • Travel: {Number(selectedAssignment.stoppageTravelMinutes) || 15} mins
                {startTime ? ` • ETA: ${computeEtaPreview(startTime, selectedAssignment.stoppageTravelMinutes)}` : ''}
              </Text>
            ) : null}
            <Text style={styles.label}>Guest Bus Number *</Text>
            <TextInput
              style={styles.input}
              value={busNumber}
              onChangeText={(t) => setBusNumber(t.toUpperCase())}
              placeholder="e.g. RJ 21 PA 1234"
            />
            <Text style={styles.label}>Bus Name (Optional)</Text>
            <TextInput
              style={styles.input}
              value={busName}
              onChangeText={setBusName}
              placeholder="e.g. Churu Express"
            />
            <Text style={styles.label}>Bus Driver / Conductor Mobile *</Text>
            <TextInput
              style={styles.input}
              keyboardType="phone-pad"
              value={driverNumber}
              onChangeText={setDriverNumber}
              placeholder="10-digit driver number"
            />
            <Text style={styles.label}>Bus Start Time (HH:MM) *</Text>
            <TextInput
              style={styles.input}
              value={startTime}
              onChangeText={setStartTime}
              placeholder="e.g. 16:30"
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={[styles.uploadBtn, { flex: 1 }]} onPress={() => handlePickHandoverPhoto(true)} disabled={uploading}>
                <Ionicons name="camera" size={18} color="#2563eb" />
                <Text style={styles.uploadText}>{uploading ? 'Uploading...' : 'Take Photo'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.uploadBtn, { flex: 1 }]} onPress={() => handlePickHandoverPhoto(false)} disabled={uploading}>
                <Ionicons name="images" size={18} color="#2563eb" />
                <Text style={styles.uploadText}>{handoverImage ? 'Photo Ready ✓' : 'Gallery'}</Text>
              </TouchableOpacity>
            </View>
            {handoverImage ? <Image source={{ uri: handoverImage }} style={styles.previewImg} /> : null}

            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelectedAssignment(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]} onPress={handleCompleteHandover} disabled={submitting}>
                <Text style={styles.primaryBtnText}>{submitting ? 'Saving...' : 'Confirm Handover'}</Text>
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
  headerSub: { fontSize: 12, color: '#2563eb', fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  deniedTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  deniedSub: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 6 },
  tabsRow: { flexDirection: 'row', padding: 12, gap: 8 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: '#e2e8f0', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#2563eb' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  tabTextActive: { color: '#fff' },
  listContent: { padding: 12, gap: 12, paddingBottom: 40 },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, padding: 30, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  emptyText: { marginTop: 10, color: '#64748b', fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  orderId: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  statusPill: { backgroundColor: '#dbeafe', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 11, fontWeight: '800', color: '#1d4ed8' },
  patientName: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  phoneText: { fontSize: 13, color: '#2563eb', fontWeight: '700' },
  addrText: { fontSize: 12, color: '#64748b', marginTop: 4 },
  busBox: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  busTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  busMeta: { fontSize: 12, color: '#475569', marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'center' },
  primaryBtn: { backgroundColor: '#2563eb', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  modalBox: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 12 },
  uploadBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: '#93c5fd', backgroundColor: '#eff6ff', marginBottom: 10 },
  uploadText: { fontSize: 13, fontWeight: '700', color: '#1d4ed8' },
  previewImg: { width: '100%', height: 110, borderRadius: 10, marginBottom: 10 },
  cancelBtn: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1' },
  cancelBtnText: { fontWeight: '700', color: '#475569' }
});
