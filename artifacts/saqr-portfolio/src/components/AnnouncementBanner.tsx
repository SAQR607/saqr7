import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/i18n";
import { api } from "@/lib/api";

/**
 * Site-wide announcement banner (M9): shows the active announcement the
 * owner set with `/announce` in Telegram. Dismissal is remembered per
 * announcement id in localStorage — a NEW announcement shows again.
 */

type Announcement = { id: string; bodyAr: string; bodyEn: string };

const STORAGE_KEY = "saqr_announcement_dismissed";

export default function AnnouncementBanner() {
  const { lang } = useLanguage();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);

  useEffect(() => {
    api<{ announcement: Announcement | null }>("/api/announcements")
      .then((d) => {
        if (!d.announcement) return;
        if (window.localStorage.getItem(STORAGE_KEY) === d.announcement.id) return;
        setAnnouncement(d.announcement);
      })
      .catch(() => undefined); // banner is optional — never blocks the page
  }, []);

  if (!announcement) return null;

  const text = lang === "ar" ? announcement.bodyAr || announcement.bodyEn : announcement.bodyEn || announcement.bodyAr;

  return (
    <div
      role="status"
      className="w-full bg-primary text-primary-foreground text-sm"
      data-testid="announcement-banner"
    >
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center gap-3">
        <p className="flex-1 leading-6">{text}</p>
        <button
          type="button"
          aria-label={lang === "ar" ? "إغلاق الإعلان" : "Dismiss announcement"}
          className="shrink-0 rounded-md p-1 hover:bg-primary-foreground/20"
          onClick={() => {
            try {
              window.localStorage.setItem(STORAGE_KEY, announcement.id);
            } catch {
              // private mode: dismissal just won't persist
            }
            setAnnouncement(null);
          }}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
