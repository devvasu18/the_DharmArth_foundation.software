const PDFDocument = require('pdfkit');
const axios = require('axios');
const path = require('path');
const fs = require('fs');

class DoctorPrescriptionPdfService {
    async fetchImageBuffer(url) {
        if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
        try {
            const response = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: 6000
            });
            return Buffer.from(response.data);
        } catch (err) {
            console.warn('[DoctorRxPDF] Failed to load signature image:', err.message);
            return null;
        }
    }

    formatDate(dateVal) {
        const d = dateVal ? new Date(dateVal) : new Date();
        if (Number.isNaN(d.getTime())) return new Date().toLocaleDateString('en-IN');
        return d.toLocaleDateString('en-IN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            timeZone: 'Asia/Kolkata'
        });
    }

    /**
     * Generates an official Doctor Prescription PDF and pipes it to Express response.
     */
    async generatePrescriptionPdf({
        refId,
        patientName,
        patientAge,
        patientMobile,
        diagnosis,
        consultationDate,
        doctorName,
        doctorRegId,
        signatureUrl,
        notes,
        items = [],
        courseDays
    }, res) {
        const signatureBuffer = await this.fetchImageBuffer(signatureUrl);

        return new Promise((resolve, reject) => {
            try {
                const doc = new PDFDocument({ margin: 32, size: 'A4' });
                doc.pipe(res);

                const nirmalaRegularPath = path.join(__dirname, '../assets/fonts/Nirmala.ttf');
                const nirmalaBoldPath = path.join(__dirname, '../assets/fonts/NirmalaB.ttf');
                const unicodeFont = fs.existsSync(nirmalaRegularPath) ? 'Nirmala' : 'Helvetica';
                const unicodeFontBold = fs.existsSync(nirmalaBoldPath) ? 'Nirmala-Bold' : 'Helvetica-Bold';
                if (unicodeFont === 'Nirmala') doc.registerFont('Nirmala', nirmalaRegularPath);
                if (unicodeFontBold === 'Nirmala-Bold') doc.registerFont('Nirmala-Bold', nirmalaBoldPath);

                const left = 32;
                const right = 563;
                const width = right - left; // 531
                const logoPath = path.join(__dirname, '../../public/LOGO.png');
                const hasLogo = fs.existsSync(logoPath);

                // --- 1. HEADER BANNER (Dharmarth Teal Brand Tone) ---
                doc.save();
                doc.rect(left, 28, width, 74).fill('#0f766e');
                doc.restore();

                if (hasLogo) {
                    try {
                        doc.save();
                        doc.roundedRect(left + 12, 37, 56, 56, 8).fill('#ffffff');
                        doc.restore();
                        doc.image(logoPath, left + 15, 40, { fit: [50, 50], align: 'center', valign: 'center' });
                    } catch (logoErr) {
                        console.warn('[DoctorRxPDF] Could not embed logo:', logoErr.message);
                    }
                }

                const titleX = hasLogo ? left + 80 : left + 16;
                doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14.5)
                    .text('THE DHARMARTH MEDICAL FOUNDATION', titleX, 40, { width: width - (hasLogo ? 225 : 170) });
                doc.fillColor('#ccfbf1').font('Helvetica').fontSize(8.5)
                    .text('Bagadiya Mandir Road, Nayabazar, Sujangarh, Churu (Raj.)', titleX, 60)
                    .text('Phone: 8306305569  |  Web: www.thedharmarth.com', titleX, 73);

                // Right badge on header
                doc.save();
                doc.roundedRect(right - 135, 44, 120, 40, 6).fill('#115e59');
                doc.restore();
                doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10.5)
                    .text(`Ref: #${String(refId || '').slice(-6).toUpperCase()}`, right - 130, 58, { width: 110, align: 'center' });

                // --- 2. DOCTOR & DATE STRIP ---
                let y = 114;
                doc.save();
                doc.rect(left, y, width, 28).fill('#f0fdfa');
                doc.restore();
                doc.lineWidth(0.8).strokeColor('#99f6e4').rect(left, y, width, 28).stroke();

                const cleanDocName = String(doctorName || 'Medical Officer').replace(/^Dr\.?\s*/i, '');
                const docHeaderLabel = doctorRegId ? `Dr. ${cleanDocName}  (Reg. No: ${doctorRegId})` : `Dr. ${cleanDocName}`;
                doc.fillColor('#0f766e').font(unicodeFontBold).fontSize(10.5)
                    .text(docHeaderLabel, left + 12, y + 8, { width: 350 });
                doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9.5)
                    .text(`Date: ${this.formatDate(consultationDate)}`, right - 160, y + 8, { width: 148, align: 'right' });

                // --- 3. PATIENT DETAILS BOX ---
                y += 38;
                const boxH = diagnosis ? 76 : 56;
                doc.lineWidth(0.8).strokeColor('#cbd5e1').rect(left, y, width, boxH).stroke();

                doc.fillColor('#0f172a').font(unicodeFontBold).fontSize(10)
                    .text('Patient Name:', left + 12, y + 10)
                    .font(unicodeFont).text(String(patientName || 'N/A'), left + 95, y + 10, { width: 210 });

                doc.font(unicodeFontBold).text('Age:', left + 315, y + 10)
                    .font(unicodeFont).text(String(patientAge || 'N/A'), left + 348, y + 10, { width: 65 });

                doc.font(unicodeFontBold).text('Mobile:', left + 12, y + 31)
                    .font(unicodeFont).text(String(patientMobile || 'N/A'), left + 95, y + 31, { width: 160 });

                if (courseDays) {
                    doc.font(unicodeFontBold).text('Course:', left + 315, y + 31)
                        .font(unicodeFont).text(`${courseDays} Days`, left + 365, y + 31, { width: 100 });
                }

                if (diagnosis) {
                    doc.font(unicodeFontBold).text('Diagnosis:', left + 12, y + 52)
                        .font(unicodeFont).text(String(diagnosis), left + 95, y + 52, { width: width - 110 });
                }

                // --- 4. PRESCRIPTION MEDICINES TABLE ---
                y += boxH + 18;
                doc.fillColor('#0d9488').font('Helvetica-Bold').fontSize(16).text('Rx', left, y);
                doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text('Prescribed Medicines & Dosage', left + 26, y + 3);
                y += 24;

                const cols = [
                    { label: 'S.No', w: 36, align: 'center' },
                    { label: 'Medicine Name', w: 235, align: 'left' },
                    { label: 'Dosage / Frequency', w: 170, align: 'left' },
                    { label: 'Qty', w: 90, align: 'center' }
                ];

                doc.save();
                doc.rect(left, y, width, 22).fill('#ccfbf1');
                doc.restore();
                doc.lineWidth(0.7).strokeColor('#cbd5e1').rect(left, y, width, 22).stroke();

                let cx = left;
                doc.fillColor('#115e59').font('Helvetica-Bold').fontSize(9);
                for (const col of cols) {
                    doc.text(col.label, cx + 6, y + 6, { width: col.w - 12, align: col.align });
                    cx += col.w;
                }
                y += 22;

                const validItems = Array.isArray(items) ? items : [];
                if (validItems.length === 0) {
                    doc.rect(left, y, width, 26).stroke();
                    doc.fillColor('#64748b').font(unicodeFont).fontSize(9.5)
                        .text('No medicines listed.', left + 10, y + 7, { width: width - 20, align: 'center' });
                    y += 26;
                } else {
                    validItems.forEach((item, idx) => {
                        if (y > 700) {
                            doc.addPage();
                            y = 40;
                        }
                        const medName = item.medicineName || item.name || 'Medicine';
                        const dosageParts = [
                            item.dosage,
                            item.frequency,
                            item.time,
                            item.foodRelation,
                            item.intakeMethod
                        ].filter(Boolean);
                        const dosageText = dosageParts.length > 0 ? dosageParts.join(' • ') : 'As directed by physician';
                        const qtyText = `${item.quantity || 1}`;

                        const rowH = Math.max(24, Math.ceil(medName.length / 38) * 14 + 10);
                        doc.lineWidth(0.5).strokeColor('#e2e8f0').rect(left, y, width, rowH).stroke();

                        let rx = left;
                        doc.fillColor('#0f172a').font(unicodeFont).fontSize(9.5)
                            .text(`${idx + 1}`, rx + 4, y + 7, { width: cols[0].w - 8, align: 'center' });
                        rx += cols[0].w;

                        doc.font(unicodeFontBold)
                            .text(medName, rx + 6, y + 7, { width: cols[1].w - 12, align: 'left' });
                        rx += cols[1].w;

                        doc.font(unicodeFont).fillColor('#334155')
                            .text(dosageText, rx + 6, y + 7, { width: cols[2].w - 12, align: 'left' });
                        rx += cols[2].w;

                        doc.font(unicodeFontBold).fillColor('#0f172a')
                            .text(qtyText, rx + 4, y + 7, { width: cols[3].w - 8, align: 'center' });

                        y += rowH;
                    });
                }

                // --- 5. CLINICAL NOTES ---
                if (notes && String(notes).trim()) {
                    y += 16;
                    if (y > 690) { doc.addPage(); y = 40; }
                    doc.fillColor('#0f172a').font(unicodeFontBold).fontSize(10)
                        .text('Clinical Notes / Advice:', left, y);
                    y += 16;
                    doc.save();
                    doc.roundedRect(left, y, width, 48, 4).fill('#f8fafc');
                    doc.restore();
                    doc.lineWidth(0.6).strokeColor('#cbd5e1').roundedRect(left, y, width, 48, 4).stroke();
                    doc.fillColor('#334155').font(unicodeFont).fontSize(9.5)
                        .text(String(notes).trim(), left + 10, y + 8, { width: width - 20 });
                    y += 58;
                } else {
                    y += 24;
                }

                // --- 6. SIGNATURE & FOOTER ---
                const sigTop = Math.max(y + 18, 675);
                if (sigTop > 760) {
                    doc.addPage();
                }
                const finalSigY = sigTop > 760 ? 60 : sigTop;

                const sigBoxX = right - 185;
                if (signatureBuffer) {
                    try {
                        doc.image(signatureBuffer, sigBoxX + 20, finalSigY, { fit: [140, 48], align: 'center' });
                    } catch (imgErr) {
                        console.warn('[DoctorRxPDF] Could not embed signature image:', imgErr.message);
                    }
                }
                doc.moveTo(sigBoxX, finalSigY + 52).lineTo(right, finalSigY + 52).lineWidth(0.8).strokeColor('#64748b').stroke();
                doc.fillColor('#0f172a').font(unicodeFontBold).fontSize(9.5)
                    .text(`Dr. ${cleanDocName}`, sigBoxX, finalSigY + 57, { width: 185, align: 'center' });
                if (doctorRegId) {
                    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8)
                        .text(`Reg. No: ${doctorRegId}`, sigBoxX, finalSigY + 70, { width: 185, align: 'center' });
                    doc.fillColor('#64748b').font('Helvetica').fontSize(7.5)
                        .text('Authorized Digital Signature', sigBoxX, finalSigY + 81, { width: 185, align: 'center' });
                } else {
                    doc.fillColor('#64748b').font('Helvetica').fontSize(8)
                        .text('Authorized Digital Signature', sigBoxX, finalSigY + 71, { width: 185, align: 'center' });
                }

                doc.fillColor('#64748b').font('Helvetica').fontSize(8)
                    .text('Digitally endorsed via The Dharmarth ', left, finalSigY + 58, { width: 320 })
                    .text('Valid for pharmacy dispensing at The Dharmarth Medical Foundation.', left, finalSigY + 70, { width: 320 });

                doc.end();
                doc.on('end', resolve);
                doc.on('error', reject);
            } catch (err) {
                reject(err);
            }
        });
    }
}

module.exports = new DoctorPrescriptionPdfService();
