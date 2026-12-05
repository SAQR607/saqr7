export const siteConfig = {
  whatsapp: "https://wa.me/201015671326",
  linkedin: "https://www.linkedin.com/in/ibrahim-ahmed-saqr7",
  email: "ibrahimsaqr607@gmail.com",
  name: { ar: "صقر", en: "SAQR" },
  realName: { ar: "إبراهيم أحمد", en: "Ibrahim Ahmed" },

  // Base URL of the backend API (Express server or Vercel functions).
  // Empty = same origin. No secrets live in this file — ever.
  apiBase: import.meta.env.VITE_API_BASE_URL ?? "",
};
