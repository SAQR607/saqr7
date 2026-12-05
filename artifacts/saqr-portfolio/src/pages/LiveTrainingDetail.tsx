import ComingSoon from "@/components/ComingSoon";

export default function LiveTrainingDetail() {
  return (
    <ComingSoon
      title={{ en: "Training Program", ar: "برنامج التدريب" }}
      note={{
        en: "Program details will publish together with the live training catalog.",
        ar: "ستنشر تفاصيل البرامج مع كتالوج التدريب المباشر.",
      }}
    />
  );
}
