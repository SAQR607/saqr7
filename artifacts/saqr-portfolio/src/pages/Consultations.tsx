import ComingSoon from "@/components/ComingSoon";

export default function Consultations() {
  return (
    <ComingSoon
      title={{ en: "Consultation & Booking", ar: "الاستشارات والحجز" }}
      note={{
        en: "Consultation types, availability, and online booking are coming with the platform release.",
        ar: "ستتوفر أنواع الاستشارات والأوقات المتاحة والحجز الإلكتروني مع إطلاق المنصة.",
      }}
    />
  );
}
