export const siteConfig = {
  whatsapp: "https://wa.me/201015671326",
  // Public contact details shown in footer/contact for merchant verification.
  phoneInternational: "+201015671325",
  phoneDisplayAr: "01015671325",
  phoneDisplayEn: "+20 101 567 1325",
  address: { ar: "محافظة الغربية، مصر", en: "Gharbia Governorate, Egypt" },
  linkedin: "https://www.linkedin.com/in/ibrahim-ahmed-saqr7",
  email: "ibrahimsaqr607@gmail.com",
  name: { ar: "صقر", en: "SAQR" },
  realName: { ar: "إبراهيم أحمد", en: "Ibrahim Ahmed" },

  // Base URL of the backend API (Express server or Vercel functions).
  // Empty = same origin. No secrets live in this file — ever.
  apiBase: import.meta.env.VITE_API_BASE_URL ?? "",
};
