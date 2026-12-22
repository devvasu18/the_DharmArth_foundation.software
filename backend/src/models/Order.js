const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    prescription: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Prescription'
    },
    items: [{
        medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine' },
        name: String,
        quantity: Number,
        price: Number,
        dosage: String,
        frequency: String,
        time: String,
        foodRelation: String,
        intakeMethod: String,
        fulfillmentStatus: { 
            type: String, 
            enum: ['Packed', 'Shortlisted', 'Received', 'Cancelled'], 
            default: 'Packed' 
        },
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
    totalAmount: {
        type: Number,
        required: true
    },
    financials: {
        subtotal: Number,
        gst: Number,
        platformFee: Number,
        deliveryCharge: Number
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
    rghsTid: {
        isRghsTid: { type: Boolean, default: false },
        tidNumber: { type: String, default: '' }
    },
    deliveryMode: {
        type: String,
        enum: ['Home Delivery', 'Bus / Partner Shop Pickup'],
        default: 'Bus / Partner Shop Pickup'
    },
    busPickupType: {
        type: String,
        enum: ['Partner Shop', 'Direct Bus', 'Home Delivery'],
        default: 'Partner Shop'
    },
    advancePaymentDetails: {
        isAdvanceOrder: { type: Boolean, default: false },
        tokenPercentage: { type: Number, default: 50 },
        advanceAmountPaid: { type: Number, default: 0 },
        originalEstimatedTotal: Number,
        revisedTotalOnArrival: Number,
        balanceDue: { type: Number, default: 0 },
        restockedAt: Date,
        restockedNotifiedAt: Date,
        refundStatus: { type: String, enum: ['None', 'Eligible', 'Processed'], default: 'None' }
    },
    doctorConsultation: {
        required: { type: Boolean, default: false },
        doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        status: { type: String, enum: ['Not Required', 'Pending', 'Approved', 'Rejected'], default: 'Not Required' },
        decisionNotes: String,
        consultedAt: Date,
        patientName: String,
        patientAge: String,
        patientMobile: String,
        diagnosis: String,
        consultationDate: Date,
        doctorName: String,
        doctorRegId: String,
        signatureUrl: String
    },
    status: {
        type: String,
        enum: [
            'Awaiting Approval',
            'Payment Pending',
            'Doctor Consultation Pending',
            'Advance Paid',
            'Processing',
            'Ready for Packing',
            'Ready for Dispatch',
            'Dispatched',
            'Assigned to Bus',
            'In Transit',
            'Reached Destination',
            'Arrived at Partner Shop',
            'Ready for Direct Bus Pickup',
            'Out for Delivery',
            'Delivered',
            'Cancelled'
        ],
        default: 'Payment Pending'
    },
    shippingAddress: {
        street: String,
        city: String,
        state: String,
        zip: String,
        phone: String,
        altPhone: String,
        villageName: String,
        stoppageName: String
    },
    partnerShop: {
        partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        shopName: String,
        location: String,
        partnerMobile: String,
        receivedFromBusAt: Date,
        pickupOtp: String,
        handedOverAt: Date,
        codCollected: { type: Boolean, default: false },
        codAmount: { type: Number, default: 0 },
        amountToCollectFromCustomer: { type: Number, default: 0 },
        amountAdminToCollectFromPartner: { type: Number, default: 0 },
        partnerCommission: { type: Number, default: 0 },
        adminSettlementStatus: {
            type: String,
            enum: ['Not Applicable', 'Pending', 'Settled'],
            default: 'Not Applicable'
        },
        settledToAdminAt: Date,
        settlementNote: String
    },
    paymentDetails: {
        method: { type: String, enum: ['COD', 'Online', 'Wallet', 'PARTNER_COD'], default: 'Online' },
        transactionId: String,
        status: { type: String, enum: ['Pending', 'Partially Paid', 'Completed', 'Failed', 'Refunded'], default: 'Pending' }
    },
    orderType: {
        type: String,
        enum: ['Medicine', 'Donation', 'Event'],
        default: 'Medicine'
    },
    orderSource: {
        type: String,
        enum: ['Website', 'Created by Medical/Admin', 'Phone Call Intake'],
        default: 'Website'
    },
    statusHistory: [{
        status: String,
        updatedAt: { type: Date, default: Date.now },
        note: String,
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        updatedByName: String
    }],
    packingDetails: {
        startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        startedByName: String,
        startedAt: Date,
        packedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        packedByName: String,
        packedAt: Date,
        dispatchedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        dispatchedByName: String,
        dispatchedAt: Date
    },
    dispatchDetails: {
        busId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bus' },
        busNumber: String,
        busName: String,
        vehicleName: String,
        driverName: String,
        conductorNumber: String,
        routeName: String,
        busImage: String,
        pickupStoppage: String,
        pickupLocation: String,
        scheduledDepartureTime: String,
        estimatedArrivalTime: String,
        actualDepartureTime: Date,
        dispatchedAt: Date,
        delayMinutes: { type: Number, default: 0 },
        scheduleNote: String,
        scheduleUpdatedAt: Date,
        autoStatusDelayMinutes: { type: Number, default: 15 },
        approachingNotifiedAt: Date,
        reachedNotifiedAt: Date,
        directPickupOtp: String
    },
    margOrderDetails: {
        margOrderNo: String,
        margCustomerId: String,
        margStatus: String,
        billNo: String,
        billDate: Date,
        billAmount: Number,
        pushedAt: Date,
        lastSyncedAt: Date,
        stockDeducted: { type: Boolean, default: false },
        error: String
    },
    delhiveryDetails: {
        waybill: String,
        uploadWbn: String,
        pickupLocation: String,
        environment: { type: String, enum: ['staging', 'production'], default: 'staging' },
        shippingCharge: Number,
        courierStatus: String,
        courierStatusLocation: String,
        courierStatusInstructions: String,
        courierStatusUpdatedAt: Date,
        manifestedAt: Date,
        trackingHistory: [{
            status: String,
            statusType: String,
            location: String,
            instructions: String,
            scanDateTime: Date
        }]
    }
}, {
    timestamps: true
});

// Indexes for performance
orderSchema.index({ user: 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ prescription: 1 });
orderSchema.index({ 'margOrderDetails.margOrderNo': 1 });
orderSchema.index({ 'delhiveryDetails.waybill': 1 });
orderSchema.index({ createdAt: -1 });

const Order = mongoose.model('Order', orderSchema);
module.exports = Order;
