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
import api from '../src/services/api';
import { useAuth } from '../src/context/AuthContext';
import { isDoctorRole, getExclusiveStaffPortalRoute } from '../src/utils/roleHelper';

export default function DoctorConsultationsScreen() {
  const { user, loading: authLoading, logout } = useAuth();
  const isExclusiveStaff = Boolean(getExclusiveStaffPortalRoute(user));
  const router = useRouter();
  const authorized = isDoctorRole(user);

  const [consultations, setConsultations] = useState([]);
  const [statusFilter, setStatusFilter] = useState('Pending');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedRx, setSelectedRx] = useState(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [imageModalSrc, setImageModalSrc] = useState(null);

  const fetchConsultations = useCallback(async () => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.get(`/doctor/consultations?status=${encodeURIComponent(statusFilter)}`);
      setConsultations(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to load doctor consultations');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [authorized, statusFilter]);

  useEffect(() => {
    if (!authLoading) fetchConsultations();
  }, [authLoading, fetchConsultations]);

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
          <Text style={styles.headerTitle}>Doctor H1 Approval</Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.centerBox}>
          <Ionicons name="lock-closed" size={52} color="#ef4444" />
          <Text style={styles.deniedTitle}>Access Restricted</Text>
          <Text style={styles.deniedSub}>This portal is only available for authorized Doctor accounts.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const submitDecision = async (decision) => {
    if (!selectedRx) return;
    if (decision === 'Rejected' && !decisionNotes.trim()) {
      Alert.alert('Reason Required', 'Please enter a reason when rejecting an H1 / prescription request.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/doctor/consultations/${selectedRx._id}/decision`, {
        decision,
        notes: decisionNotes.trim()
      });
      Alert.alert('Recorded', `Prescription marked as ${decision}.`);
      setSelectedRx(null);
      setDecisionNotes('');
      fetchConsultations();
    } catch (e) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to record decision');
    } finally {
      setSubmitting(false);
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
          <Text style={styles.headerTitle}>Doctor H1 Approval Portal</Text>
          <Text style={styles.headerSub}>Dr. {user?.name || 'Physician'}</Text>
        </View>
        <TouchableOpacity onPress={() => { setRefreshing(true); fetchConsultations(); }} style={styles.iconBtn}>
          <Ionicons name="refresh" size={22} color="#0284c7" />
        </TouchableOpacity>
        {isExclusiveStaff && (
          <TouchableOpacity onPress={() => logout()} style={[styles.iconBtn, { marginLeft: 4 }]}>
            <Ionicons name="log-out-outline" size={22} color="#dc2626" />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.tabsRow}>
        {['Pending', 'Approved', 'Rejected', 'All'].map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.tabBtn, statusFilter === tab && styles.tabBtnActive]}
            onPress={() => { setLoading(true); setStatusFilter(tab); }}
          >
            <Text style={[styles.tabText, statusFilter === tab && styles.tabTextActive]}>{tab}</Text>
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
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchConsultations(); }} colors={['#0284c7']} />}
        >
          {consultations.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="medkit-outline" size={44} color="#94a3b8" />
              <Text style={styles.emptyText}>No {statusFilter.toLowerCase()} H1 consultations.</Text>
            </View>
          ) : (
            consultations.map((rx) => {
              const patientName = rx.recipientDetails?.patientName || rx.guestName || rx.user?.name || 'Patient';
              const patientPhone = rx.recipientDetails?.patientPhone || rx.guestMobile || rx.user?.mobile;
              const rxImg = rx.image || (Array.isArray(rx.images) ? rx.images[0] : null);
              const docStatus = rx.doctorConsultation?.status || 'Pending';

              return (
                <View key={rx._id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.orderId}>Rx #{String(rx._id).slice(-6).toUpperCase()}</Text>
                    <View style={[styles.statusPill, docStatus === 'Approved' ? { backgroundColor: '#dcfce7' } : docStatus === 'Rejected' ? { backgroundColor: '#fee2e2' } : {}]}>
                      <Text style={[styles.statusText, docStatus === 'Approved' ? { color: '#166534' } : docStatus === 'Rejected' ? { color: '#991b1b' } : {}]}>
                        {docStatus}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.patientName}>{patientName}</Text>
                  {patientPhone ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${patientPhone}`)} style={styles.phoneRow}>
                      <Ionicons name="call" size={14} color="#0284c7" />
                      <Text style={styles.phoneText}>{patientPhone}</Text>
                    </TouchableOpacity>
                  ) : null}

                  {rx.adminNote ? <Text style={styles.noteText}>Pharmacist Note: {rx.adminNote}</Text> : null}

                  {Array.isArray(rx.verifiedItems) && rx.verifiedItems.length > 0 && (
                    <View style={styles.medBox}>
                      <Text style={styles.medBoxTitle}>Medicines for H1 Permission:</Text>
                      {rx.verifiedItems.map((m, i) => (
                        <Text key={i} style={styles.medLine}>
                          • {m.medicineName} ({m.quantity || 1} units){m.dosage ? ` — ${m.dosage}` : ''}
                        </Text>
                      ))}
                    </View>
                  )}

                  {rxImg ? (
                    <TouchableOpacity onPress={() => setImageModalSrc(rxImg)} style={styles.rxImgBtn}>
                      <Ionicons name="image-outline" size={16} color="#0284c7" />
                      <Text style={styles.rxImgText}>View Prescription Image</Text>
                    </TouchableOpacity>
                  ) : null}

                  {docStatus === 'Pending' && (
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => {
                        setSelectedRx(rx);
                        setDecisionNotes('');
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Review & Approve / Reject</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Decision Modal */}
      <Modal visible={Boolean(selectedRx)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Doctor H1 Drug Permission</Text>
            <Text style={styles.modalSub}>Enter clinical notes or rejection reason:</Text>
            <TextInput
              style={[styles.input, { height: 85, textAlignVertical: 'top' }]}
              multiline
              placeholder="Clinical endorsement notes..."
              value={decisionNotes}
              onChangeText={setDecisionNotes}
            />
            <View style={styles.btnRow}>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, backgroundColor: '#dc2626', marginTop: 0 }]}
                onPress={() => submitDecision('Rejected')}
                disabled={submitting}
              >
                <Text style={styles.primaryBtnText}>Reject</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, backgroundColor: '#059669', marginTop: 0 }]}
                onPress={() => submitDecision('Approved')}
                disabled={submitting}
              >
                <Text style={styles.primaryBtnText}>Approve</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelectedRx(null)}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Image Preview Modal */}
      <Modal visible={Boolean(imageModalSrc)} transparent animationType="fade">
        <View style={styles.imgOverlay}>
          <TouchableOpacity style={styles.closeImgBtn} onPress={() => setImageModalSrc(null)}>
            <Ionicons name="close-circle" size={34} color="#fff" />
          </TouchableOpacity>
          {imageModalSrc && (
            <Image source={{ uri: imageModalSrc }} style={{ width: '100%', height: '78%' }} resizeMode="contain" />
          )}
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
  headerSub: { fontSize: 12, color: '#0284c7', fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  deniedTitle: { fontSize: 18, fontWeight: '800', color: '#1e293b', marginTop: 12 },
  deniedSub: { fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 6 },
  tabsRow: { flexDirection: 'row', padding: 12, gap: 6 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: '#e2e8f0', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#0284c7' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  tabTextActive: { color: '#fff' },
  listContent: { padding: 12, gap: 12, paddingBottom: 40 },
  emptyCard: { backgroundColor: '#fff', borderRadius: 14, padding: 30, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  emptyText: { marginTop: 10, color: '#64748b', fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  orderId: { fontSize: 15, fontWeight: '900', color: '#0f172a' },
  statusPill: { backgroundColor: '#fef3c7', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 11, fontWeight: '800', color: '#92400e' },
  patientName: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  phoneText: { fontSize: 13, color: '#0284c7', fontWeight: '700' },
  noteText: { fontSize: 12, color: '#475569', marginTop: 6, fontStyle: 'italic' },
  medBox: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  medBoxTitle: { fontSize: 12, fontWeight: '800', color: '#0f172a', marginBottom: 4 },
  medLine: { fontSize: 12, color: '#334155', marginTop: 2 },
  rxImgBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  rxImgText: { fontSize: 13, fontWeight: '700', color: '#0284c7' },
  primaryBtn: { backgroundColor: '#0284c7', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 12 },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  modalBox: { backgroundColor: '#fff', borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  modalSub: { fontSize: 13, color: '#475569', marginTop: 6, marginBottom: 10 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 14 },
  btnRow: { flexDirection: 'row', gap: 10 },
  cancelBtn: { paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  cancelBtnText: { fontWeight: '700', color: '#64748b' },
  imgOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: 16 },
  closeImgBtn: { position: 'absolute', top: 44, right: 20, zIndex: 10 }
});
