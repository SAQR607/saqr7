import ComingSoon from "@/components/ComingSoon";

export default function Login() {
  return (
    <ComingSoon
      title={{ en: "Student Login", ar: "تسجيل الدخول" }}
      note={{
        en: "Student accounts open with the platform launch. Registration will be available here.",
        ar: "ستفتح حسابات الطلاب مع إطلاق المنصة وسيكون التسجيل متاحاً هنا.",
      }}
    />
  );
}
