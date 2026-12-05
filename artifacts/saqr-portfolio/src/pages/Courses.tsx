import ComingSoon from "@/components/ComingSoon";

export default function Courses() {
  return (
    <ComingSoon
      title={{ en: "Recorded Courses", ar: "المسجلة" }}
      note={{
        en: "The course catalog is being migrated to the new platform. Courses will be available for purchase at launch.",
        ar: "يجري نقل كتالوج الدورات إلى المنصة الجديدة. ستكون الدورات متاحة للشراء عند الإطلاق.",
      }}
    />
  );
}
