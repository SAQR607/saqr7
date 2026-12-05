import ComingSoon from "@/components/ComingSoon";

export default function Dashboard() {
  return (
    <ComingSoon
      title={{ en: "Student Dashboard", ar: "لوحة الطالب" }}
      note={{
        en: "The learning dashboard — courses, payments, bookings, and support — opens with the platform launch.",
        ar: "تفتح لوحة التعلم — الدورات والمدفوعات والحجز والدعم — مع إطلاق المنصة.",
      }}
    />
  );
}
