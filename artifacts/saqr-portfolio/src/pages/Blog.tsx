import ComingSoon from "@/components/ComingSoon";

export default function Blog() {
  return (
    <ComingSoon
      title={{ en: "Blog & Articles", ar: "المقالات" }}
      note={{
        en: "Articles and technical writing will be published here.",
        ar: "ستنشر هنا المقالات والكتابات التقنية.",
      }}
    />
  );
}
