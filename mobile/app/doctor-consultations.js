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
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { API_BASE_URL } from '../src/services/api';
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
  const [downloadingPdfId, setDownloadingPdfId] = useState(null);
  const [imageModalSrc, setImageModalSrc] = useState(null);
  const [doctorProfile, setDoctorProfile] = useState(null);
  const [rxForm, setRxForm] = useState({
    patientName: '',
    patientAge: '',
    patientMobile: '',
    diagnosis: '',
    consultationDate: new Date().toISOString().split('T')[0]
  });

  useEffect(() => {
    if (authorized) {
      api.get('/users/profile')
        .then((res) => setDoctorProfile(res.data))
        .catch(() => {});
    }
  }, [authorized]);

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

  const openRxModal = (rx) => {
    const autoName =
      rx.doctorConsultation?.patientName ||
      rx.recipientDetails?.patientName ||
      rx.guestName ||
      rx.user?.name ||
      '';
    const autoPhone =
      rx.doctorConsultation?.patientMobile ||
      rx.recipientDetails?.patientPhone ||
      rx.guestMobile ||
      rx.user?.mobile ||
      '';
    const autoDate = rx.doctorConsultation?.consultationDate
      ? new Date(rx.doctorConsultation.consultationDate).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];

    setRxForm({
      patientName: autoName,
      patientAge: rx.doctorConsultation?.patientAge || rx.recipientDetails?.age || '',
      patientMobile: autoPhone,
      diagnosis: rx.doctorConsultation?.diagnosis || '',
      consultationDate: autoDate
    });
    setDecisionNotes(rx.doctorConsultation?.notes || '');
    setSelectedRx(rx);
  };

  const handleDownloadRxPdf = async (prescriptionId) => {
    if (!prescriptionId) return;
    setDownloadingPdfId(prescriptionId);
    try {
      const storedUser = await AsyncStorage.getItem('user');
      const token = storedUser ? JSON.parse(storedUser)?.token : user?.token;
      if (!token) {
        Alert.alert('Session Expired', 'Please log in again to download the PDF.');
        return;
      }

      const url = `${API_BASE_URL}/api/doctor/consultations/${prescriptionId}/pdf`;
      const localUri = `${FileSystem.cacheDirectory}rx_${String(prescriptionId).slice(-6)}.pdf`;
      const downloadRes = await FileSystem.downloadAsync(url, localUri, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (downloadRes.status !== 200) {
        throw new Error(`Server returned status ${downloadRes.status}`);
      }

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloadRes.uri, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf'
        });
      } else {
        Alert.alert('Downloaded', 'Prescription PDF saved, but sharing is unavailable on this device.');
      }
    } catch (e) {
      Alert.alert('Error', e.message || 'Failed to download Prescription PDF');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const submitDecision = async (decision) => {
    if (!selectedRx) return;
    if (decision === 'Rejected' && !decisionNotes.trim()) {
      Alert.alert('Reason Required', 'Please enter a clinical reason for rejection.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post(`/doctor/consultations/${selectedRx._id}/decision`, {
        decision,
        notes: decisionNotes.trim(),
        patientName: rxForm.patientName,
        patientAge: rxForm.patientAge,
        patientMobile: rxForm.patientMobile,
        diagnosis: rxForm.diagnosis,
        consultationDate: rxForm.consultationDate
      });
      Alert.alert('Recorded', `Prescription marked as ${decision}.`);
      if (decision === 'Approved' && res.data?.prescription) {
        setSelectedRx(res.data.prescription);
      } else {
        setSelectedRx(null);
        setDecisionNotes('');
      }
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
                          • {m.medicineName} ({m.quantity || 1} units){(m.dosage || m.frequency) ? ` — ${m.dosage || m.frequency}` : ''}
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

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <TouchableOpacity
                      style={[
                        styles.primaryBtn,
                        { flex: 1, marginTop: 0 },
                        docStatus !== 'Pending' && { backgroundColor: '#475569' }
                      ]}
                      onPress={() => openRxModal(rx)}
                    >
                      <Text style={styles.primaryBtnText}>
                        {docStatus === 'Pending' ? 'Review & Approve / Reject' : 'View Rx Details'}
                      </Text>
                    </TouchableOpacity>

                    {docStatus === 'Approved' && (
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#4f46e5', paddingHorizontal: 14, marginTop: 0 }]}
                        onPress={() => handleDownloadRxPdf(rx._id)}
                        disabled={downloadingPdfId === rx._id}
                      >
                        {downloadingPdfId === rx._id ? (
                          <ActivityIndicator size="small" color="#fff" />
                        ) : (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                            <Ionicons name="document-text-outline" size={15} color="#fff" />
                            <Text style={styles.primaryBtnText}>Rx PDF</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Decision & Prescription PDF Modal */}
      <Modal visible={Boolean(selectedRx)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { maxHeight: '90%' }]}>
            <ScrollView showsVerticalScrollIndicator={false}>
              {(() => {
                const docStatus = selectedRx?.doctorConsultation?.status || 'Pending';
                const isDecided = docStatus === 'Approved' || docStatus === 'Rejected';
                const sigUrl = selectedRx?.doctorConsultation?.signatureUrl || doctorProfile?.doctorSignature;

                return (
                  <>
                    <Text style={styles.modalTitle}>
                      Prescription PDF Details {isDecided ? '(Finalized)' : '(Call Patient & Fill)'}
                    </Text>

                    {rxForm.patientMobile ? (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`tel:${rxForm.patientMobile}`)}
                        style={styles.callBanner}
                      >
                        <Ionicons name="call" size={16} color="#0284c7" />
                        <Text style={styles.callBannerText}>Call Patient: {rxForm.patientMobile}</Text>
                      </TouchableOpacity>
                    ) : null}

                    <View style={styles.rxFormCard}>
                      <Text style={styles.fieldLabel}>Patient Name *</Text>
                      <TextInput
                        style={[styles.input, isDecided && styles.inputReadOnly]}
                        editable={!isDecided}
                        placeholder="Ask patient name"
                        value={rxForm.patientName}
                        onChangeText={(val) => setRxForm((p) => ({ ...p, patientName: val }))}
                      />

                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Age</Text>
                          <TextInput
                            style={[styles.input, isDecided && styles.inputReadOnly]}
                            editable={!isDecided}
                            placeholder="e.g. 34 Yrs"
                            value={rxForm.patientAge}
                            onChangeText={(val) => setRxForm((p) => ({ ...p, patientAge: val }))}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.fieldLabel}>Date (Auto-filled)</Text>
                          <TextInput
                            style={[styles.input, styles.inputReadOnly]}
                            editable={!isDecided}
                            value={rxForm.consultationDate}
                            onChangeText={(val) => setRxForm((p) => ({ ...p, consultationDate: val }))}
                          />
                        </View>
                      </View>

                      <Text style={styles.fieldLabel}>Mobile No. (Auto-filled)</Text>
                      <TextInput
                        style={[styles.input, styles.inputReadOnly]}
                        editable={!isDecided}
                        value={rxForm.patientMobile}
                        onChangeText={(val) => setRxForm((p) => ({ ...p, patientMobile: val }))}
                      />

                      <Text style={styles.fieldLabel}>Diagnosis (Optional)</Text>
                      <TextInput
                        style={[styles.input, isDecided && styles.inputReadOnly, { marginBottom: 8 }]}
                        editable={!isDecided}
                        placeholder="Optional clinical diagnosis / chief complaint"
                        value={rxForm.diagnosis}
                        onChangeText={(val) => setRxForm((p) => ({ ...p, diagnosis: val }))}
                      />

                      <View style={styles.sigRow}>
                        <Text style={styles.fieldLabel}>Doctor Signature (Auto):</Text>
                        {sigUrl ? (
                          <Image source={{ uri: sigUrl }} style={styles.sigImg} resizeMode="contain" />
                        ) : (
                          <Text style={{ fontSize: 11, color: '#b45309', fontWeight: '600' }}>
                            Not uploaded yet
                          </Text>
                        )}
                      </View>
                    </View>

                    <Text style={styles.modalSub}>Doctor's Evaluation & Recommendation:</Text>
                    <TextInput
                      style={[
                        styles.input,
                        { height: 80, textAlignVertical: 'top' },
                        isDecided && styles.inputReadOnly
                      ]}
                      multiline
                      editable={!isDecided}
                      placeholder={isDecided ? 'No clinical notes recorded.' : 'Clinical endorsement notes or rejection reason...'}
                      value={decisionNotes}
                      onChangeText={setDecisionNotes}
                    />

                    {isDecided ? (
                      <View style={{ gap: 10 }}>
                        <View
                          style={[
                            styles.decidedBanner,
                            { backgroundColor: docStatus === 'Approved' ? '#dcfce7' : '#fee2e2' }
                          ]}
                        >
                          <Ionicons
                            name={docStatus === 'Approved' ? 'checkmark-circle' : 'close-circle'}
                            size={18}
                            color={docStatus === 'Approved' ? '#166534' : '#991b1b'}
                          />
                          <Text
                            style={{
                              fontWeight: '800',
                              fontSize: 13,
                              color: docStatus === 'Approved' ? '#166534' : '#991b1b',
                              flex: 1
                            }}
                          >
                            Consultation {docStatus}
                            {selectedRx?.doctorConsultation?.decidedAt
                              ? ` on ${new Date(selectedRx.doctorConsultation.decidedAt).toLocaleDateString()}`
                              : ''}
                          </Text>
                        </View>

                        {docStatus === 'Approved' && (
                          <TouchableOpacity
                            style={[styles.primaryBtn, { backgroundColor: '#4f46e5', marginTop: 0 }]}
                            onPress={() => handleDownloadRxPdf(selectedRx._id)}
                            disabled={downloadingPdfId === selectedRx._id}
                          >
                            {downloadingPdfId === selectedRx._id ? (
                              <ActivityIndicator size="small" color="#fff" />
                            ) : (
                              <Text style={styles.primaryBtnText}>Download Rx PDF</Text>
                            )}
                          </TouchableOpacity>
                        )}
                      </View>
                    ) : (
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          style={[styles.primaryBtn, { flex: 1, backgroundColor: '#dc2626', marginTop: 0 }]}
                          onPress={() => submitDecision('Rejected')}
                          disabled={submitting}
                        >
                          <Text style={styles.primaryBtnText}>NO (Reject)</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.primaryBtn, { flex: 1, backgroundColor: '#059669', marginTop: 0 }]}
                          onPress={() => submitDecision('Approved')}
                          disabled={submitting}
                        >
                          <Text style={styles.primaryBtnText}>YES (Approve)</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelectedRx(null)}>
                      <Text style={styles.cancelBtnText}>{isDecided ? 'Close' : 'Cancel'}</Text>
                    </TouchableOpacity>
                  </>
                );
              })()}
            </ScrollView>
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
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, fontSize: 14, marginBottom: 10, backgroundColor: '#fff', color: '#0f172a' },
  inputReadOnly: { backgroundColor: '#f1f5f9', color: '#334155' },
  rxFormCard: { backgroundColor: '#f5f3ff', borderWidth: 1, borderColor: '#ddd6fe', borderRadius: 12, padding: 12, marginTop: 10, marginBottom: 10 },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: '#475569', marginBottom: 4 },
  callBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#e0f2fe', padding: 10, borderRadius: 10, marginTop: 8 },
  callBannerText: { fontSize: 13, fontWeight: '800', color: '#0369a1' },
  sigRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: '#ddd6fe' },
  sigImg: { width: 100, height: 32, backgroundColor: '#fff', borderRadius: 6, borderWidth: 1, borderColor: '#cbd5e1' },
  decidedBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10 },
  btnRow: { flexDirection: 'row', gap: 10 },
  cancelBtn: { paddingVertical: 11, alignItems: 'center', marginTop: 10 },
  cancelBtnText: { fontWeight: '700', color: '#64748b' },
  imgOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', padding: 16 },
  closeImgBtn: { position: 'absolute', top: 44, right: 20, zIndex: 10 }
});
