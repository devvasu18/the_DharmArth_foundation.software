const express = require('express');
const router = express.Router();
const Prescription = require('../models/Prescription');
const Order = require('../models/Order');
const User = require('../models/User');
const { protect, requirePortalRole } = require('../middlewares/authMiddleware');
const requireDoctor = requirePortalRole(['doctor']);

/**
 * @desc    Get list of active doctors for assignment dropdown
 * @route   GET /api/doctor/list
 * @access  Private (Staff / Admin)
 */
router.get('/list', protect, async (req, res) => {
    try {
        const User = require('../models/User');
        const users = await User.find({
            isDeleted: { $ne: true },
            isSuspended: { $ne: true }
        })
            .populate('roles', 'name')
            .select('name mobile email roles');

        const doctors = (users || []).filter(u =>
            Array.isArray(u.roles) && u.roles.some(r => String(r?.name || '').toLowerCase().includes('doctor'))
        );

        res.json(doctors);
    } catch (error) {
        console.error('Error fetching doctors list:', error);
        res.status(500).json({ message: 'Failed to load doctors list' });
    }
});

/**
 * @desc    Get all pending doctor consultations (Schedule H/H1 or requested permission)
 * @route   GET /api/doctor/consultations
 * @access  Private (Doctor / SuperAdmin)
 */
router.get('/consultations', protect, requireDoctor, async (req, res) => {
    try {
        const statusFilter = req.query.status || 'Pending';
        const query = {
            'doctorConsultation.required': true
        };
        if (statusFilter !== 'All') {
            query['doctorConsultation.status'] = statusFilter;
        }

        // Strict data isolation: non-SuperAdmin doctors see only their own consultations
        // (plus unassigned Pending consultations so they can pick them up)
        if (!req.user.isSuperAdmin) {
            if (statusFilter === 'Pending') {
                query.$or = [
                    { 'doctorConsultation.doctorId': req.user._id },
                    { 'doctorConsultation.doctorId': null },
                    { 'doctorConsultation.doctorId': { $exists: false } }
                ];
            } else {
                query['doctorConsultation.doctorId'] = req.user._id;
            }
        }

        const prescriptions = await Prescription.find(query)
            .populate('user', 'name mobile')
            .sort({ createdAt: -1 });

        res.json(prescriptions);
    } catch (error) {
        console.error('Error fetching doctor consultations:', error);
        res.status(500).json({ message: 'Failed to fetch doctor consultations' });
    }
});

/**
 * @desc    Submit doctor decision (Approve / Reject) with endorsement notes
 * @route   POST /api/doctor/consultations/:id/decision
 * @access  Private (Doctor / Admin)
 */
router.post('/consultations/:id/decision', protect, requireDoctor, async (req, res) => {
    try {
        const {
            decision,
            notes,
            endorsedMedicines,
            patientName,
            patientAge,
            patientMobile,
            diagnosis,
            consultationDate
        } = req.body; // decision: 'Approved' | 'Rejected'
        if (!['Approved', 'Rejected'].includes(decision)) {
            return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
        }

        const prescription = await Prescription.findById(req.params.id).populate('user', 'name mobile');
        if (!prescription) {
            return res.status(404).json({ message: 'Prescription record not found' });
        }

        const assignedDocId = prescription.doctorConsultation?.doctorId;
        if (assignedDocId && !req.user.isSuperAdmin && String(assignedDocId) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Access denied: This consultation is assigned to another doctor' });
        }

        const doctorRecord = await User.findById(req.user._id).select('name doctorSignature doctorRegId');
        const resolvedDoctorName = doctorRecord?.name || req.user.name || 'Medical Officer';
        const resolvedDoctorRegId = doctorRecord?.doctorRegId || '';
        const resolvedSignatureUrl = doctorRecord?.doctorSignature || '';
        const resolvedPatientName = (patientName || '').trim() || prescription.recipientDetails?.patientName || prescription.guestName || prescription.user?.name || 'Patient';
        const resolvedPatientMobile = (patientMobile || '').trim() || prescription.recipientDetails?.patientPhone || prescription.guestMobile || prescription.user?.mobile || '';
        const resolvedPatientAge = (patientAge || '').trim();
        const resolvedDiagnosis = (diagnosis || '').trim();
        const resolvedDate = consultationDate ? new Date(consultationDate) : new Date();

        prescription.doctorConsultation.status = decision;
        prescription.doctorConsultation.doctorId = req.user._id;
        prescription.doctorConsultation.notes = notes || '';
        prescription.doctorConsultation.decidedAt = new Date();
        prescription.doctorConsultation.patientName = resolvedPatientName;
        prescription.doctorConsultation.patientAge = resolvedPatientAge;
        prescription.doctorConsultation.patientMobile = resolvedPatientMobile;
        prescription.doctorConsultation.diagnosis = resolvedDiagnosis;
        prescription.doctorConsultation.consultationDate = resolvedDate;
        prescription.doctorConsultation.doctorName = resolvedDoctorName;
        prescription.doctorConsultation.doctorRegId = resolvedDoctorRegId;
        prescription.doctorConsultation.signatureUrl = resolvedSignatureUrl;

        if (decision === 'Approved') {
            prescription.status = 'Verified';
            prescription.verificationLog.push({
                status: 'Verified',
                updatedBy: req.user._id,
                note: `Approved by Dr. ${req.user.name}. Consultation notes: ${notes || 'None'}`
            });
        } else {
            prescription.status = 'Rejected';
            prescription.rejectionReason = notes || 'Declined during doctor consultation';
            prescription.verificationLog.push({
                status: 'Rejected',
                updatedBy: req.user._id,
                note: `Declined by Dr. ${req.user.name}. Reason: ${notes}`
            });
        }

        await prescription.save();

        // If approved, notify customer with verified checkout link!
        if (decision === 'Approved') {
            try {
                const populatedPrescription = await Prescription.findById(prescription._id).populate('user');
                if (populatedPrescription && populatedPrescription.user) {
                    const notificationService = require('../services/notificationService');
                    await notificationService.notifyPrescriptionVerifiedUser(
                        populatedPrescription,
                        populatedPrescription.user,
                        req.app.get('io')
                    );
                }
            } catch (notifErr) {
                console.error("Failed to notify user on doctor approval:", notifErr);
            }
        }

        // Also update any linked Order if already created
        const linkedOrder = await Order.findOne({ prescription: prescription._id });
        if (linkedOrder) {
            linkedOrder.doctorConsultation.status = decision;
            linkedOrder.doctorConsultation.doctorId = req.user._id;
            linkedOrder.doctorConsultation.decisionNotes = notes || '';
            linkedOrder.doctorConsultation.consultedAt = new Date();
            linkedOrder.doctorConsultation.patientName = resolvedPatientName;
            linkedOrder.doctorConsultation.patientAge = resolvedPatientAge;
            linkedOrder.doctorConsultation.patientMobile = resolvedPatientMobile;
            linkedOrder.doctorConsultation.diagnosis = resolvedDiagnosis;
            linkedOrder.doctorConsultation.consultationDate = resolvedDate;
            linkedOrder.doctorConsultation.doctorName = resolvedDoctorName;
            linkedOrder.doctorConsultation.doctorRegId = resolvedDoctorRegId;
            linkedOrder.doctorConsultation.signatureUrl = resolvedSignatureUrl;
            if (decision === 'Approved') {
                linkedOrder.status = 'Ready for Packing';
            } else {
                linkedOrder.status = 'Cancelled';
            }
            await linkedOrder.save();
        }

        res.json({ message: `Consultation marked as ${decision}`, prescription });
    } catch (error) {
        console.error('Error recording doctor decision:', error);
        res.status(500).json({ message: 'Failed to record decision' });
    }
});

/**
 * @desc    Download Doctor Consultation Prescription PDF (by Prescription ID)
 * @route   GET /api/doctor/consultations/:id/pdf
 * @access  Private (Doctor / Admin / Owner)
 */
router.get('/consultations/:id/pdf', protect, async (req, res) => {
    try {
        const prescription = await Prescription.findById(req.params.id)
            .populate('user', 'name mobile')
            .populate('doctorConsultation.doctorId', 'name doctorSignature doctorRegId');

        if (!prescription) {
            return res.status(404).json({ message: 'Prescription record not found' });
        }

        const docMeta = prescription.doctorConsultation || {};
        if (docMeta.status !== 'Approved') {
            return res.status(400).json({ message: 'Doctor prescription PDF is available only after doctor approval' });
        }

        const pdfService = require('../services/doctorPrescriptionPdfService');
        const doctorObj = docMeta.doctorId && typeof docMeta.doctorId === 'object' ? docMeta.doctorId : null;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Doctor_Prescription_${prescription._id.toString().slice(-6).toUpperCase()}.pdf`);

        await pdfService.generatePrescriptionPdf({
            refId: prescription._id,
            patientName: docMeta.patientName || prescription.recipientDetails?.patientName || prescription.guestName || prescription.user?.name,
            patientAge: docMeta.patientAge || '',
            patientMobile: docMeta.patientMobile || prescription.recipientDetails?.patientPhone || prescription.guestMobile || prescription.user?.mobile,
            diagnosis: docMeta.diagnosis || '',
            consultationDate: docMeta.consultationDate || docMeta.decidedAt || prescription.updatedAt,
            doctorName: docMeta.doctorName || doctorObj?.name || 'Medical Officer',
            doctorRegId: docMeta.doctorRegId || doctorObj?.doctorRegId || '',
            signatureUrl: docMeta.signatureUrl || doctorObj?.doctorSignature || '',
            notes: docMeta.notes || '',
            items: prescription.verifiedItems || [],
            courseDays: prescription.courseDays
        }, res);
    } catch (error) {
        console.error('Error generating doctor prescription PDF:', error);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Failed to generate prescription PDF' });
        }
    }
});

module.exports = router;
