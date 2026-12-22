import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import './FAQSection.css';
import { ChevronDown, HeartHandshake } from 'lucide-react';
import api from '../../services/api';


const FAQSection = () => {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const isHindi = i18n.language === 'hi';
    const [faqs, setFaqs] = useState([]);
    const [activeIndex, setActiveIndex] = useState(null);

    useEffect(() => {
        const fetchFaqs = async () => {
            try {
                const { data } = await api.get('/content/faqs');
                if (data && data.length > 0) {
                    // Map API fields to UI expected fields
                    const mappedFaqs = data.map(f => ({ 
                        q: i18n.language === 'hi' && f.question_hi ? f.question_hi : f.question, 
                        a: i18n.language === 'hi' && f.answer_hi ? f.answer_hi : f.answer 
                    }));
                    setFaqs(mappedFaqs);
                } else {
                    // Fallback to translations if DB is empty
                    const fallbackFaqs = t('faq.list', { returnObjects: true });
                    if (Array.isArray(fallbackFaqs)) setFaqs(fallbackFaqs);
                }
            } catch (error) {
                console.error("Failed to fetch FAQs", error);
                const fallbackFaqs = t('faq.list', { returnObjects: true });
                if (Array.isArray(fallbackFaqs)) setFaqs(fallbackFaqs);
            }
        };
        fetchFaqs();
    }, [t, i18n.language]);

    const toggleFAQ = (index) => {
        setActiveIndex(activeIndex === index ? null : index);
    };

    const allFaqs = [
        ...(Array.isArray(faqs) ? faqs : []),
        {
            q: isHindi ? 'क्या आप एक बार (One-Time) दान करना चाहते हैं?' : 'Do you want to donate one time?',
            a: isHindi
                ? 'यदि आप मासिक सदस्यता के बजाय केवल एक बार दान करना चाहते हैं, तो नीचे दिए गए बटन पर क्लिक करें।'
                : 'If you prefer to make a single one-time contribution instead of a monthly plan, click the button below.',
            isOneTimeCta: true
        }
    ];

    return (
        <section className="faq-section">
            <div className="faq-container">
                <h2 className="faq-title">{t('faq.title')}</h2>
                <div className="faq-list">
                    {allFaqs.map((faq, index) => (
                        <div
                            key={index}
                            className={`faq-item ${activeIndex === index ? 'active' : ''}`}
                        >
                            <button className="faq-question" onClick={() => toggleFAQ(index)}>
                                <span className="faq-q-text">{faq.q}</span>
                                <ChevronDown
                                    className={`faq-icon ${activeIndex === index ? 'open' : ''}`}
                                    size={24}
                                />
                            </button>
                            <div className={`faq-answer ${activeIndex === index ? 'open' : ''}`}>
                                <p className="faq-a-text">{faq.a}</p>
                                {faq.isOneTimeCta && (
                                    <div style={{ marginTop: '12px', marginBottom: '4px' }}>
                                        <button
                                            type="button"
                                            onClick={() => navigate('/donate-one-time')}
                                            style={{
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '8px',
                                                background: '#0f766e',
                                                color: '#ffffff',
                                                border: 'none',
                                                padding: '10px 18px',
                                                borderRadius: '10px',
                                                fontWeight: '700',
                                                fontSize: '14px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            <HeartHandshake size={16} />
                                            {isHindi ? 'एक बार दान करें (One-Time)' : 'Donate One-Time'}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};

export default FAQSection;
