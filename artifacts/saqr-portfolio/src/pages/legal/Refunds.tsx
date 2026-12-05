import ComingSoon from "@/components/ComingSoon";

export default function Refunds() {
  return (
    <ComingSoon
      title={{ en: "Refund Policy", ar: "سياسة الاسترداد" }}
      note={{
        en: "The refund policy will be published before any payment goes live.",
        ar: "ستنشر سياسة الاسترداد قبل تفعيل أي مدفوعات.",
      }}
    />
  );
}
