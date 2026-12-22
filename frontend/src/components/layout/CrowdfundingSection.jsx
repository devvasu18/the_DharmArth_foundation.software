import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../services/api';
import DOMPurify from 'dompurify';
import './CrowdfundingSection.css';

const optimizeCloudinaryUrl = (url) => {
    if (!url || typeof url !== 'string') return url;
    if (url.includes('res.cloudinary.com') && url.includes('/image/upload/') && !url.includes('/image/upload/w_')) {
        return url.replace('/image/upload/', '/image/upload/w_900,q_auto,f_auto/');
    }
    return url;
};

const CrowdfundingSection = () => {
    const { t, i18n } = useTranslation();
    const [sections, setSections] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchSections = async () => {
            try {
                const { data } = await api.get('/content/crowdfunding');
                setSections(data);
            } catch (error) {
                console.error("Failed to fetch crowdfunding sections", error);
            } finally {
                setLoading(false);
            }
        };
        fetchSections();
    }, []);

    if (loading) return <div style={{ padding: '4rem 0', textAlign: 'center' }}>Loading...</div>;
    if (sections.length === 0) return null;

    return (
        <section className="crowdfunding-section">
            <div className="container">
                {sections.map((section, index) => (
                    <div key={section._id} className={`crowd-row ${index % 2 !== 0 ? 'reverse' : ''}`}>
                        <div className="crowd-content">
                            <h2 className="crowd-title">
                                {i18n.language === 'hi' && section.title_hi ? section.title_hi : section.title}
                            </h2>
                            <div 
                                className="crowd-text"
                                dangerouslySetInnerHTML={{ 
                                    __html: DOMPurify.sanitize(i18n.language === 'hi' && section.text_hi ? section.text_hi : section.text) 
                                }}
                            />
                        </div>
                        <div className="crowd-image-wrapper">
                            <img 
                                src={optimizeCloudinaryUrl(section.imageUrl)} 
                                alt={section.title} 
                                className="crowd-image" 
                                loading="lazy"
                                decoding="async"
                            />
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
};

export default CrowdfundingSection;
