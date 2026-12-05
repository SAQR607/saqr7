import ComingSoon from "@/components/ComingSoon";

export default function CourseDetail() {
  return (
    <ComingSoon
      title={{ en: "Course Details", ar: "تفاصيل الدورة" }}
      note={{
        en: "Individual course pages will publish together with the course catalog.",
        ar: "ستنشر صفحات الدورات الفردية مع كتالوج الدورات.",
      }}
    />
  );
}
