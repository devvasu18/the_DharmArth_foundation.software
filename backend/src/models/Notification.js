const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
    type: {
        type: String,
        required: true,
        enum: [
            'DONATION', 
            'SYSTEM', 
            'USER', 
            'COMMISSION_EARNED', 
            'SUBSCRIPTION_STOPPED', 
            'SUBSCRIPTION_CANCELLED',
            'PAYOUT', 
            'EVENT', 
            'PRESCRIPTION_UPLOADED', 
            'PRESCRIPTION_VERIFIED',
            'ORDER_CONFIRMED',
            'ORDER_PACKED',
            'ORDER_ASSIGNED_TO_BUS',
            'PARTNER_INCOMING_PARCEL',
            'ORDER_IN_TRANSIT',
            'PARTNER_BUS_IN_TRANSIT',
            'BUS_SCHEDULE_UPDATE',
            'READY_FOR_DIRECT_BUS_PICKUP',
            'ORDER_REACHED_DESTINATION',
            'PARTNER_COLLECT_FROM_BUS',
            'APPROVAL_REQUIRED', 
            'ORDER_PAID',
            'ORDER_ARRIVED_AT_PARTNER_SHOP',
            'ORDER_DELIVERED',
            'RESTOCK_ALERT'
        ]
    },
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false
    },
    message: {
        type: String,
        required: true
    },
    referenceId: {
        type: mongoose.Schema.Types.ObjectId,
        refPath: 'onModel'
    },
    onModel: {
        type: String,
        required: false,
        enum: ['Donation', 'User', 'PayoutRequest', 'Subscription', 'Event', 'Prescription', 'Order']
    },
    isRead: {
        type: Boolean,
        default: false
    }
}, {
    timestamps: true
});

const Notification = mongoose.model('Notification', notificationSchema);
module.exports = Notification;
