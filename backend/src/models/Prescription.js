const mongoose = require('mongoose');

const prescriptionSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false
    },
    guestName: String,
    guestMobile: String,
    image: {
        type: String,
        required: false // Cloudinary URL (Optional for admin orders)
    },
    images: [{
        type: String
    }],
    status: {
        type: String,
        enum: ['Pending', 'Under Review', 'Doctor Approval Pending', 'Verified', 'Rejected', 'Ordered'],
        default: 'Pending'
    },
    recipientDetails: {
        type: { type: String, enum: ['Self', 'Other'], default: 'Self' },
        patientName: String,
        patientPhone: String,
        relation: String
    },
    courseDays: {
        type: Number,
        default: 15
    },
    needAllMedicines: {
        type: String,
        enum: ['ALL', 'PARTIAL'],
        default: 'ALL'
    },
    deliveryMode: {
        type: String,
        enum: ['Home Delivery', 'Bus / Partner Shop Pickup'],
        default: 'Bus / Partner Shop Pickup'
    },
    pickupPreference: {
        type: String,
        enum: ['Partner Shop', 'Direct Bus'],
        default: 'Partner Shop'
    },
    orderSource: {
        type: String,
        enum: ['Website', 'Created by Medical/Admin', 'Phone Call Intake'],
        default: 'Website'
    },
    notes: String,
    faqAnswers: [{
        question: String,
        answer: String
    }],
    verifiedItems: [{
        medicineName: String,
        dosage: String,
        frequency: String,
        time: String,
        foodRelation: String,
        intakeMethod: String,
        duration: String,
        quantity: Number,
        price: Number,
        isAvailable: { type: Boolean, default: true },
        fulfillmentStatus: { 
            type: String, 
            enum: ['In Stock', 'Shortlisted'], 
            default: 'In Stock' 
        },
        estimatedArrivalDays: Number,
        alternativeSuggested: String,
        margPID: String,
        margPack: Number,
        margPackName: String,
        strips: Number,
        looseTabs: Number,
        mrpPerStrip: Number,
        discountPercent: Number,
        sgstPercent: Number,
        cgstPercent: Number,
        margBatch: String,
        margExpiry: String,
        margBillNo: String
    }],
    userApproved: { type: Boolean, default: false },
    approvalRequired: { type: Boolean, default: false },
    doctorConsultation: {
        required: { type: Boolean, default: false },
        doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        status: { type: String, enum: ['Not Required', 'Pending', 'Approved', 'Rejected'], default: 'Not Required' },
        notes: String,
        decidedAt: Date,
        patientName: String,
        patientAge: String,
        patientMobile: String,
        diagnosis: String,
        consultationDate: Date,
        doctorName: String,
        doctorRegId: String,
        signatureUrl: String
    },
    rejectionReason: String,
    adminNote: String,
    verificationLog: [{
        status: String,
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        updatedAt: { type: Date, default: Date.now },
        note: String
    }],
    pendingShippingAddress: {
        street: String,
        city: String,
        state: String,
        zip: String,
        phone: String,
        altPhone: String,
        villageName: String,
        stoppageName: String
    },
    rghsTid: {
        isRghsTid: { type: Boolean, default: false },
        tidNumber: { type: String, default: '' }
    }
}, {
    timestamps: true
});

// Indexes for performance
prescriptionSchema.index({ user: 1 });
prescriptionSchema.index({ status: 1 });
prescriptionSchema.index({ createdAt: -1 });

const Prescription = mongoose.model('Prescription', prescriptionSchema);
module.exports = Prescription;
