export type Service = {
  slug: string;
  icon: string;
  en: ServiceCopy;
  ar: ServiceCopy;
};

export type ServiceCopy = {
  title: string;
  tagline: string;
  problem: string;
  solution: string;
  deliverables: string[];
  useCases: string[];
  value: string;
  approach: string[];
};

export const SERVICES: Service[] = [
  {
    slug: "custom-software",
    icon: "Layers",
    en: {
      title: "Custom software & web applications",
      tagline: "Websites and applications built around your business process — from first sketch to deployment.",
      problem: "Off-the-shelf tools force your team into someone else's workflow, and the gaps between them are filled with spreadsheets, manual copying and workarounds.",
      solution: "SAQR designs and builds a web application shaped around how your business actually works: the screens your team needs, the rules your data must follow, and the integrations your existing tools require.",
      deliverables: ["Requirements workshop and written scope", "Working web application (frontend + backend)", "Database design and data migration where needed", "Deployment to your production environment", "Handover documentation and training for your team"],
      useCases: ["Internal operations dashboards and admin panels", "Customer-facing portals and booking systems", "Replacing spreadsheet-based processes with a real system"],
      value: "One system your team opens every day instead of five tools and a spreadsheet — with your rules enforced by the software, not by memory.",
      approach: ["Understand the process and map the current workflow", "Prototype the core screens early and iterate with you", "Build in small, reviewable increments with tests", "Deploy, monitor and hand over with documentation"],
    },
    ar: {
      title: "برمجيات مخصصة وتطبيقات ويب",
      tagline: "مواقع وتطبيقات تُبنى حول سير عملك — من الفكرة الأولى حتى النشر.",
      problem: "الأدوات الجاهزة تُجبر فريقك على العمل بطريقة شخص آخر، والفجوات بينها تُملى بجداول البيانات والنسخ اليدوي والحلول المؤقتة.",
      solution: "تصمّم SAQR وتبني تطبيق ويب على شكل عملك الفعلي: الشاشات التي يحتاجها فريقك، والقواعد التي يجب أن يلتزم بها بياناتك، والتكاملات التي تتطلبها أدواتك الحالية.",
      deliverables: ["جلسة تحديد متطلبات ونطاق مكتوب", "تطبيق ويب عملي (واجهة أمامية وخلفية)", "تصميم قاعدة البيانات وترحيل البيانات عند الحاجة", "النشر في بيئة إنتاجك", "توثيق تسليم وتدريب لفريقك"],
      useCases: ["لوحات عمليات داخلية ولوحات إدارة", "بوابات عملاء وأنظمة حجز", "استبدال العمليات المعتمدة على الجداول بنظام حقيقي"],
      value: "نظام واحد يفتحه فريقك كل يوم بدل خمس أدوات وجدول بيانات — وقواعدك تُفرض بالبرمجيات لا بالذاكرة.",
      approach: ["فهم العملية ورسم سير العمل الحالي", "نموذج أولي للشاشات الأساسية مبكرًا والتطوير معك", "بناء تدريجي قابل للمراجعة مع اختبارات", "النشر والمتابعة والتسليم مع التوثيق"],
    },
  },
  {
    slug: "backend-api",
    icon: "Server",
    en: {
      title: "Backend engineering & APIs",
      tagline: "Scalable, maintainable backend services and APIs that other systems can rely on.",
      problem: "Your product needs a reliable core: data that stays consistent, integrations that don't break silently, and an API other parts of the business can build on.",
      solution: "SAQR designs and builds backend services with clear data models, validated inputs, documented endpoints and proper error handling — engineered to be changed safely as the business grows.",
      deliverables: ["API design and implementation (REST)", "Database schema and access layer", "Authentication and authorization", "Integration with third-party services", "API documentation for your developers"],
      useCases: ["Backend for a new product or platform", "API layer connecting existing systems", "Rebuilding a fragile monolith into maintainable services"],
      value: "A backend your team can extend without fear: consistent data, predictable behaviour, and errors that surface instead of corrupting silently.",
      approach: ["Model the domain and identify the invariants", "Design the API contract before writing endpoints", "Implement with validation, tests and audit trails", "Document, deploy and support the handover"],
    },
    ar: {
      title: "هندسة الأنظمة الخلفية وواجهات API",
      tagline: "خدمات خلفية وواجهات API قابلة للتوسع والصيانة تعتمد عليها أنظمة أخرى.",
      problem: "منتجك يحتاج نواة موثوقة: بيانات تبقى متسقة، وتكاملات لا تنكسر بصمت، وواجهة API تبني عليها بقية أجزاء عملك.",
      solution: "تصمّم SAQR وتبني خدمات خلفية بنماذج بيانات واضحة ومدخلات مُتحقق منها ونقاط موثقة ومعالجة أخطاء سليمة — مصممة لتتغير بأمان كلما نما عملك.",
      deliverables: ["تصميم وتنفيذ واجهات API", "مخطط قاعدة البيانات وطبقة الوصول", "المصادقة والصلاحيات", "التكامل مع خدمات خارجية", "توثيق واجهة API لمطوّريك"],
      useCases: ["الأنظمة الخلفية لمنتج أو منصة جديدة", "طبقة API تربط الأنظمة الحالية", "إعادة بناء نظام هش إلى خدمات قابلة للصيانة"],
      value: "نظام خلفي يوسّعه فريقك بثقة: بيانات متسقة وسلوك متوقع وأخطاء تظهر بدل أن تفسد بهدوء.",
      approach: ["نمذجة المجال وتحديد الثوابت", "تصميم عقد واجهة API قبل كتابة النقاط", "تنفيذ مع تحقق واختبارات وسجلات تدقيق", "التوثيق والنشر ودعم التسليم"],
    },
  },
  {
    slug: "automation",
    icon: "Workflow",
    en: {
      title: "Business process & workflow automation",
      tagline: "Connect the systems you run manually into reliable workflows that save time and reduce errors.",
      problem: "Your team spends hours copying data between tools, chasing updates by hand, and repeating the same steps every day — slow, error-prone, and impossible to scale.",
      solution: "SAQR maps your manual process, then automates it end to end: triggers, data movement, approvals and notifications, with logging so you can always see what ran and why.",
      deliverables: ["Process mapping and automation plan", "Workflow implementation (n8n and custom services)", "System integrations (CRM, email, databases, APIs)", "Run logs, alerts and error handling", "Team training and run documentation"],
      useCases: ["Lead handling from form to CRM to follow-up", "Order, invoice and document processing pipelines", "Internal approvals and status notifications"],
      value: "Hours returned to your team every week, and processes that run the same way every time — documented, logged and auditable.",
      approach: ["Walk through the manual process with your team", "Identify safe automation boundaries and exceptions", "Build the workflow with logging and rollback points", "Run in parallel with the manual process, then switch"],
    },
    ar: {
      title: "أتمتة العمليات وسير العمل",
      tagline: "ربط الأنظمة التي تديرها يدويًا في سير عمل موثوق يوفر الوقت ويقلل الأخطاء.",
      problem: "يقضي فريقك ساعات في نسخ البيانات بين الأدوات ومتابعة التحديثات يدويًا وتكرار الخطوات نفسها كل يوم — بطيء ومعرض للخطأ ومستحيل التوسع.",
      solution: "ترسم SAQR عمليتك اليدوية ثم تؤتمتها من البداية للنهاية: محفزات ونقل بيانات وموافقات وإشعارات، مع سجلات تُظهر دائمًا ما نُفّذ ولماذا.",
      deliverables: ["رسم العملية وخطة الأتمتة", "تنفيذ سير العمل (n8n وخدمات مخصصة)", "تكامل الأنظمة (CRM والبريد وقواعد البيانات وAPI)", "سجلات تشغيل وتنبيهات ومعالجة أخطاء", "تدريب الفريق وتوثيق التشغيل"],
      useCases: ["معالجة الطلبات من النموذج إلى CRM والمتابعة", "خطوط معالجة الطلبات والفواتير والمستندات", "الموافقات الداخلية وإشعارات الحالة"],
      value: "ساعات تعود لفريقك كل أسبوع، وعمليات تعمل بالطريقة نفسها كل مرة — موثقة ومسجلة وقابلة للتدقيق.",
      approach: ["مراجعة العملية اليدوية مع فريقك", "تحديد حدود أتمتة آمنة والاستثناءات", "بناء سير العمل مع سجلات ونقاط تراجع", "التشغيل بالتوازي مع العملية اليدوية ثم التبديل"],
    },
  },
  {
    slug: "ai-solutions",
    icon: "Sparkles",
    en: {
      title: "AI-powered business solutions",
      tagline: "AI assistants and agents embedded into your real operations — not demos.",
      problem: "AI demos look impressive, but your business needs something that answers from your documents, drafts in your voice, and fits the tools your team already uses.",
      solution: "SAQR builds practical AI features grounded in your own data: retrieval over your documents, copilots inside your workflows, and integrations with the systems you already run — with human review where it matters.",
      deliverables: ["Use-case assessment and feasibility note", "AI feature integrated into your existing system", "Knowledge-base / document retrieval setup", "Usage logging and quality checks", "Team guidance on limits and review points"],
      useCases: ["Internal assistant over company documents and policies", "Drafting and summarisation inside existing workflows", "Customer-response suggestion tools with human approval"],
      value: "AI that works on your documents and your processes, with clear limits — useful on day one, not a science project.",
      approach: ["Pick one concrete use case and define success", "Connect the model to your real data sources safely", "Add review and logging before wider rollout", "Measure quality with your team, then expand"],
    },
    ar: {
      title: "حلول ذكاء اصطناعي للأعمال",
      tagline: "مساعدات ووكلاء ذكاء اصطناعي مدمجون في عملياتك الحقيقية — لا عروض تجريبية.",
      problem: "عروض الذكاء الاصطناعي تبدو مبهرة، لكن عملك يحتاج شيئًا يجيب من مستنداتك ويكتب بأسلوبك ويناسب الأدوات التي يستخدمها فريقك فعلًا.",
      solution: "تبني SAQR مزايا ذكاء اصطناعي عملية تستند إلى بياناتك: استرجاع من مستنداتك، ومساعدات داخل سير عملك، وتكامل مع الأنظمة التي تشغّلها — مع مراجعة بشرية حيث يلزم.",
      deliverables: ["تقييم حالة الاستخدام وملاحظة جدوى", "ميزة ذكاء اصطناعي مدمجة في نظامك الحالي", "إعداد استرجاع المعرفة والمستندات", "سجلات استخدام وفحوصات جودة", "إرشادات للفريق حول الحدود ونقاط المراجعة"],
      useCases: ["مساعد داخلي فوق مستندات الشركة وسياساتها", "صياغة وتلخيص داخل سير العمل الحالي", "أدوات اقتراح ردود للعملاء بموافقة بشرية"],
      value: "ذكاء اصطناعي يعمل على مستنداتك وعملياتك بحدود واضحة — مفيد من اليوم الأول، لا مشروعًا تجريبيًا.",
      approach: ["اختيار حالة استخدام ملموسة وتعريف النجاح", "ربط النموذج بمصادر بياناتك بأمان", "إضافة المراجعة والسجلات قبل التوسع", "قياس الجودة مع فريقك ثم التوسع"],
    },
  },
  {
    slug: "integration",
    icon: "Network",
    en: {
      title: "System integration",
      tagline: "Connect your existing tools so data flows once, correctly, everywhere it is needed.",
      problem: "Each tool holds part of the truth and none of them agree: orders in one place, customers in another, and manual reconciliation holding it together.",
      solution: "SAQR integrates your existing systems — e-commerce, CRM, accounting, email, databases and third-party APIs — with reliable sync, conflict handling and monitoring.",
      deliverables: ["Integration architecture and data-flow design", "Connectors / sync services between your systems", "Conflict and error handling with alerts", "Monitoring and reconciliation reports", "Documentation for your team"],
      useCases: ["E-commerce ↔ accounting ↔ CRM synchronisation", "Connecting a new tool into an existing stack", "Unifying customer data across systems"],
      value: "One version of the truth: enter data once and it is correct everywhere, with problems detected automatically instead of at month-end.",
      approach: ["Inventory systems and map the data flows", "Decide source-of-truth rules per entity", "Build sync incrementally with reconciliation checks", "Monitor, alert and hand over runbooks"],
    },
    ar: {
      title: "تكامل الأنظمة",
      tagline: "ربط أدواتك الحالية لتسري البيانات مرة واحدة وبشكل صحيح أينما احتيجت.",
      problem: "كل أداة تحتفظ بجزء من الحقيقة ولا تتفق أيّ منها: الطلبات في مكان والعملاء في آخر والتسوية اليدوية هي الغراء.",
      solution: "تكامل SAQR أنظمتك الحالية — التجارة الإلكترونية وCRM والمحاسبة والبريد وقواعد البيانات وواجهات خارجية — بمزامنة موثوقة ومعالجة تعارضات ومراقبة.",
      deliverables: ["معمارية التكامل وتصميم تدفق البيانات", "موصلات وخدمات مزامنة بين أنظمتك", "معالجة التعارضات والأخطاء مع تنبيهات", "مراقبة وتقارير تسوية", "توثيق لفريقك"],
      useCases: ["مزامنة التجارة الإلكترونية والمحاسبة وCRM", "ربط أداة جديدة بمجموعة أنظمتك الحالية", "توحيد بيانات العملاء عبر الأنظمة"],
      value: "نسخة واحدة من الحقيقة: إدخال مرة واحدة فيكون صحيحًا في كل مكان، مع اكتشاف تلقائي للمشكلات بدل اكتشافها آخر الشهر.",
      approach: ["جرد الأنظمة ورسم تدفقات البيانات", "تحديد قواعد مصدر الحقيقة لكل كيان", "بناء المزامنة تدريجيًا مع فحوصات تسوية", "المراقبة والتنبيه وتسليم أدلة التشغيل"],
    },
  },
  {
    slug: "consulting-review",
    icon: "Shield",
    en: {
      title: "Technical consulting & code review",
      tagline: "Grounded technical decisions — stack, cost and execution plan — plus honest audits of existing systems.",
      problem: "You are about to commit money and time, and you need a clear-eyed technical opinion first: what to build, what it should cost, and whether the current system can carry you.",
      solution: "SAQR reviews your codebase, architecture or plans and gives you a written, prioritised assessment: risks, quick wins, and a realistic roadmap — no jargon, no sales pitch.",
      deliverables: ["Code / architecture review report", "Prioritised risk and improvement list", "Stack and vendor decision support", "Roadmap with realistic sequencing", "Working session to walk through findings"],
      useCases: ["Before rebuilding or extending a system", "Due diligence on an existing codebase", "Choosing a stack or automation approach"],
      value: "Decisions made with evidence: you know what is risky, what is fine, and what to do first — before spending on development.",
      approach: ["Agree the questions the review must answer", "Inspect code, architecture and operations", "Write findings with severity and effort estimates", "Walk through the report and agree next steps"],
    },
    ar: {
      title: "استشارة تقنية ومراجعة كود",
      tagline: "قرارات تقنية مدروسة — تقنية وتكلفة وخطة تنفيذ — وفحص صادق للأنظمة الحالية.",
      problem: "أنت على وشك إنفاق مال ووقت وتحتاج رأيًا تقنيًا واضحًا أولًا: ماذا تبني، وكم يكلف، وهل يستطيع النظام الحالي حملك.",
      solution: "تراجع SAQR كودك أو معماريتك أو خططك وتمنحك تقييمًا مكتوبًا بالأولويات: مخاطر ومكاسب سريعة وخارطة طريق واقعية — بلا مصطلحات وبلا بيع.",
      deliverables: ["تقرير مراجعة كود ومعمارية", "قائمة مخاطر وتحسينات بالأولوية", "دعم قرارات التقنية والموردين", "خارطة طريق بتسلسل واقعي", "جلسة عمل لمراجعة النتائج"],
      useCases: ["قبل إعادة بناء نظام أو توسيعه", "العناية الواجبة لكود موجود", "اختيار تقنية أو نهج أتمتة"],
      value: "قرارات مبنية على دليل: تعرف ما هو خطير وما هو سليم وما تفعله أولًا — قبل الإنفاق على التطوير.",
      approach: ["الاتفاق على الأسئلة التي يجب أن يجيبها الفحص", "فحص الكود والمعمارية والعمليات", "كتابة النتائج مع تقديرات الخطورة والجهد", "مراجعة التقرير معًا والاتفاق على الخطوات التالية"],
    },
  },
];
