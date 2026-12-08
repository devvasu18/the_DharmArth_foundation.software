export const hasUserRole = (user, ...keywords) => {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const roles = Array.isArray(user.roles) ? user.roles : [];
  return roles.some((r) => {
    const name = (typeof r === 'string' ? r : r?.name || '').toLowerCase();
    return Boolean(name) && keywords.some((kw) => name.includes(kw.toLowerCase()));
  });
};

export const isDeliveryRole = (user) => hasUserRole(user, 'delivery', 'dispatch');
export const isPartnerRole = (user) =>
  Boolean(user?.isSuperAdmin) || (hasUserRole(user, 'partner') && !hasUserRole(user, 'delivery', 'dispatch'));
export const isPackerRole = (user) => hasUserRole(user, 'pack');
export const isDoctorRole = (user) => hasUserRole(user, 'doctor');
