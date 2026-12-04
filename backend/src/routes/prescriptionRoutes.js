const express = require('express');
const router = express.Router();
const { 
    uploadPrescription, 
    getMyPrescriptions, 
    getAllPrescriptions, 
    verifyPrescription, 
    approveAndCreateOrder,
    approveProvisionBill,
    getPublicPrescription,
    reSubmitPrescription,
    getGuestHistory,
    createAdminOrder,
    adminLookupUser
} = require('../controllers/prescriptionController');
const { protect, optionalProtect, checkPermission } = require('../middlewares/authMiddleware');
const { upload } = require('../config/cloudinary');

const { body, validationResult } = require('express-validator');

const validate = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
    }
    next();
};

const uploadPrescriptionFiles = typeof upload.array === 'function'
    ? upload.array('prescription', 3)
    : upload.single('prescription');

router.post('/', optionalProtect, uploadPrescriptionFiles, uploadPrescription);
router.post('/:id/re-submit', optionalProtect, reSubmitPrescription);
router.get('/my', protect, getMyPrescriptions);
router.get('/', protect, checkPermission('Prescription Management', 'view'), getAllPrescriptions);
router.patch('/:id/verify', 
    protect, 
    checkPermission('Prescription Management', 'edit'), 
    [
        body('status').isIn(['Verified', 'Rejected', 'Doctor Approval Pending']),
        body('adminNote').optional().isString(),
        body('verifiedItems').if(body('status').equals('Verified')).isArray({ min: 1 }),
        body('verifiedItems').if(body('status').equals('Doctor Approval Pending')).optional().isArray(),
    ],
    validate,
    verifyPrescription
);
router.post('/admin-create', protect, checkPermission('Prescription Management', 'edit'), createAdminOrder);
router.get('/user-lookup/:mobile', protect, checkPermission('Prescription Management', 'view'), adminLookupUser);
router.get('/:id/public', getPublicPrescription);
router.get('/guest-history/:mobile', getGuestHistory);
router.post('/:id/approve', optionalProtect, approveAndCreateOrder);
router.post('/:id/approve-provision', approveProvisionBill);

module.exports = router;
