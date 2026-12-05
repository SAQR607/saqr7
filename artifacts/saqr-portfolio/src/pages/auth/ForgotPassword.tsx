import ComingSoon from "@/components/ComingSoon";

export default function ForgotPassword() {
  return (
    <ComingSoon
      title={{ en: "Password Recovery", ar: "استعادة كلمة المرور" }}
      note={{
        en: "Password recovery will be available once student accounts launch.",
        ar: "ستتوفر استعادة كلمة المرور عند إطلاق حسابات الطلاب.",
      }}
    />
  );
}
