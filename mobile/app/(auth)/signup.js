import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView
} from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTranslation } from '../../src/context/LanguageContext';
import api from '../../src/services/api';
import { Link, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import OtpStatusModal from '../../src/components/OtpStatusModal';

export default function Signup() {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const [checkingMobile, setCheckingMobile] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpModal, setOtpModal] = useState({ visible: false, type: 'success', title: '', message: '' });

  const { login } = useAuth();
  const { locale, changeLanguage } = useTranslation();
  const router = useRouter();

  const toggleLanguage = () => {
    changeLanguage(locale === 'hi' ? 'en' : 'hi');
  };

  const handleMobileChange = async (val) => {
    const numericVal = val.replace(/\D/g, '');
    if (numericVal.length <= 10) {
      setMobile(numericVal);
      setIsClaiming(false);

      if (numericVal.length === 10) {
        setCheckingMobile(true);
        try {
          const { data } = await api.post('/auth/check-status', { identifier: numericVal });
          if (data.exists) {
            if (data.hasPassword) {
              Alert.alert('User Exists', 'This mobile number is already registered. Please login.');
            } else {
              setIsClaiming(true);
              if (data.name) setName(data.name);
            }
          }
        } catch (err) {
          console.error("Status check failed", err);
        } finally {
          setCheckingMobile(false);
        }
      }
    }
  };

  const handleSendOTP = async () => {
    if (!name || !mobile || !password) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }

    if (name.trim().length < 4) {
      Alert.alert('Error', 'Full name must be at least 4 characters');
      return;
    }

    setOtpLoading(true);
    try {
      const { data } = await api.post('/auth/send-register-otp', { mobile });
      if (data.success) {
        setOtpSent(true);
        setOtpModal({
          visible: true,
          type: 'success',
          title: locale === 'hi' ? 'OTP भेजा गया' : 'OTP Sent to WhatsApp',
          message: locale === 'hi'
            ? 'आपके WhatsApp नंबर पर OTP सफलतापूर्वक भेज दिया गया है। कृपया अपना WhatsApp जांचें।'
            : (data.message || 'OTP sent successfully. Please check your WhatsApp.')
        });
      }
    } catch (err) {
      console.error(err);
      setOtpModal({
        visible: true,
        type: 'error',
        title: locale === 'hi' ? 'OTP भेजने में विफल' : 'Failed to Send OTP',
        message: err.response?.data?.message || (locale === 'hi' ? 'WhatsApp पर OTP भेजने में समस्या आई।' : 'Failed to send OTP via WhatsApp')
      });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSignup = async () => {
    if (!otp || otp.length !== 6) {
      Alert.alert('Error', 'Please enter a valid 6-digit OTP');
      return;
    }

    setLoading(true);
    try {
      const { data } = await api.post('/auth/register', {
        name,
        mobile,
        password,
        otp
      });
      await login(data);
      Alert.alert(
        isClaiming ? 'Account Claimed!' : 'Success!',
        `Welcome ${name}! Your account has been created.`,
        [{ text: 'OK' }]
      );
    } catch (err) {
      console.error(err);
      Alert.alert('Signup Failed', err.response?.data?.message || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <TouchableOpacity onPress={toggleLanguage} style={styles.langToggle}>
            <Ionicons name="language" size={20} color="#00bfa5" />
            <Text style={styles.langText}>{locale === 'hi' ? 'English' : 'हिंदी'}</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{locale === 'hi' ? 'खाता बनाएं' : 'Create Account'}</Text>
          <Text style={styles.subtitle}>{locale === 'hi' ? 'द धर्मअर्थ मेडिकल फाउंडेशन से जुड़ें' : 'Join The Dharmarth Medical Foundation'}</Text>
        </View>

        <View style={styles.card}>
          {isClaiming && (
            <View style={styles.claimingAlert}>
              <Ionicons name="information-circle" size={20} color="#0d7a8c" />
              <Text style={styles.claimingText}>
                {locale === 'hi' ? 'खाता मिल गया! हमें आपके पिछले दान मिले हैं। अपना खाता सुरक्षित करने के लिए कृपया एक पासवर्ड बनाएं।' : 'Account Found! We found your previous donations. Please create a password to secure your account.'}
              </Text>
            </View>
          )}

          <View style={styles.form}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>{locale === 'hi' ? 'पूरा नाम' : 'Full Name'}</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="person-outline" size={20} color="#64748b" style={styles.inputIcon} />
                <TextInput
                  style={styles.flexInput}
                  placeholder={locale === 'hi' ? "अपना पूरा नाम दर्ज करें" : "Enter your full name"}
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                  editable={!isClaiming}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>{locale === 'hi' ? 'मोबाइल नंबर' : 'Mobile Number'}</Text>
              <View style={styles.inputContainer}>
                <Text style={styles.prefix}>+91</Text>
                <TextInput
                  style={styles.flexInput}
                  placeholder="00000 00000"
                  keyboardType="numeric"
                  maxLength={10}
                  value={mobile}
                  onChangeText={handleMobileChange}
                />
                {checkingMobile && <ActivityIndicator size="small" color="#00bfa5" style={{ marginLeft: 10, marginRight: 10 }} />}
              </View>
            </View>


            <View style={styles.inputGroup}>
              <Text style={styles.label}>{locale === 'hi' ? 'पासवर्ड' : 'Password'}</Text>
              <View style={styles.passwordContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#64748b" style={styles.inputIcon} />
                <TextInput
                  style={styles.passwordInput}
                  placeholder={locale === 'hi' ? "अपना पासवर्ड बनाएं" : "Create a password"}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeIcon}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={20}
                    color="#64748b"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {otpSent && (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>{locale === 'hi' ? '6-अंकीय OTP दर्ज करें' : 'Enter 6-digit OTP'}</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="keypad-outline" size={20} color="#64748b" style={styles.inputIcon} />
                  <TextInput
                    style={styles.flexInput}
                    placeholder={locale === 'hi' ? '6-अंकीय OTP दर्ज करें' : 'Enter 6-digit OTP'}
                    value={otp}
                    onChangeText={(val) => setOtp(val.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                </View>
              </View>
            )}

            {!otpSent ? (
              <TouchableOpacity
                style={[styles.signupButton, isClaiming && styles.claimButton]}
                onPress={handleSendOTP}
                disabled={otpLoading || checkingMobile}
              >
                {otpLoading ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text style={styles.signupButtonText}>
                    {locale === 'hi' ? 'OTP प्राप्त करें' : 'Get OTP'}
                  </Text>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.signupButton, isClaiming && styles.claimButton]}
                onPress={handleSignup}
                disabled={loading || checkingMobile}
              >
                {loading ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text style={styles.signupButtonText}>
                    {isClaiming
                      ? (locale === 'hi' ? 'सत्यापित करें और खाता सेट करें' : 'Verify & Setup Account')
                      : (locale === 'hi' ? 'सत्यापित करें और खाता बनाएं' : 'Verify & Create Account')
                    }
                  </Text>
                )}
              </TouchableOpacity>
            )}

            <View style={styles.footer}>
              <Text style={styles.footerText}>{locale === 'hi' ? 'क्या आपके पास पहले से खाता है?' : 'Already have an account?'}</Text>
              <Link href="/login" asChild>
                <TouchableOpacity>
                  <Text style={styles.linkText}>{locale === 'hi' ? 'लॉगिन करें' : 'Login'}</Text>
                </TouchableOpacity>
              </Link>
            </View>
          </View>
        </View>
      </ScrollView>
      <OtpStatusModal
        visible={otpModal.visible}
        type={otpModal.type}
        title={otpModal.title}
        message={otpModal.message}
        buttonText={locale === 'hi' ? 'ठीक है' : 'OK'}
        onClose={() => setOtpModal(prev => ({ ...prev, visible: false }))}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  scrollContent: {
    flexGrow: 1,
    padding: 24,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 40,
    position: 'relative',
    width: '100%',
  },
  langToggle: {
    position: 'absolute',
    top: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    zIndex: 10,
  },
  langText: {
    marginLeft: 6,
    fontSize: 14,
    color: '#00bfa5',
    fontWeight: '600'
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1e293b',
    marginBottom: 8,
    textAlign: 'center',
    marginTop: 36
  },
  subtitle: {
    fontSize: 16,
    color: '#64748b',
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  claimingAlert: {
    backgroundColor: 'rgba(13, 170, 188, 0.1)',
    padding: 12,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#00bfa5',
  },
  claimingText: {
    color: '#0d7a8c',
    fontSize: 13,
    marginLeft: 8,
    flex: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: '#1e293b',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  inputIcon: {
    marginLeft: 14,
  },
  prefix: {
    paddingLeft: 14,
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
  },
  flexInput: {
    flex: 1,
    padding: 12,
    fontSize: 16,
    color: '#1e293b',
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  passwordInput: {
    flex: 1,
    padding: 12,
    fontSize: 16,
    color: '#1e293b',
  },
  eyeIcon: {
    padding: 12,
  },
  signupButton: {
    backgroundColor: '#00bfa5',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginTop: 32,
    shadowColor: '#00bfa5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  signupButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 24,
  },
  footerText: {
    color: '#64748b',
    fontSize: 14,
  },
  linkText: {
    color: '#00bfa5',
    fontSize: 14,
    fontWeight: '700',
  },
});
