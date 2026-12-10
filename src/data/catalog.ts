import type { LucideIcon } from "lucide-react";
import {
  Apple,
  Anvil,
  Baby,
  Beef,
  Bike,
  Blinds,
  Bolt,
  Bus,
  BusFront,
  BrickWall,
  CarTaxiFront,
  Brush,
  Bug,
  Cake,
  Camera,
  Car,
  Cctv,
  ChefHat,
  Cog,
  Construction,
  Container,
  Cpu,
  Croissant,
  Forklift,
  HardHat,
  ShoppingBasket,
  Shovel,
  DoorClosed,
  Cylinder,
  Disc,
  Droplets,
  Fence,
  Flame,
  Flower2,
  Frame,
  Gauge,
  Fuel,
  Gem,
  GlassWater,
  GraduationCap,
  Grid3x3,
  Hammer,
  HeartPulse,
  Home,
  KeyRound,
  Layers,
  Mountain,
  Music,
  Package,
  PaintRoller,
  Palette,
  Printer,
  SatelliteDish,
  Scissors,
  Shield,
  ShieldCheck,
  Smartphone,
  Snowflake,
  Sofa,
  Sparkles,
  SprayCan,
  Sun,
  Tractor,
  Truck,
  UserRound,
  Users,
  WashingMachine,
  Wheat,
  Zap,
} from "lucide-react";
import { norm } from "@/lib/format";

export type Trade = {
  id: string;
  name: string;
  group: string;
  hint: string;
  unit: string;
  base: number;
  density: number;
  who: "m" | "f" | "mix";
  icon: LucideIcon;
  skills: string[];
};

export type City = {
  id: string;
  name: string;
  areas: string[];
};

export type Maker = {
  id: string;
  name: string;
  tradeId: string;
  cityId: string;
  area: string;
  years: number;
  rating: number;
  reviews: number;
  jobs: number;
  price: number;
  available: boolean;
  verified: boolean;
  reply: string;
  skills: string[];
  bio: string;
  lat: number;
  lng: number;
  phone: string;
  demo?: boolean;
};

export const CITIES: City[] = [
  { id: "baghdad", name: "بغداد", areas: ["الكرادة", "المنصور", "الأعظمية", "الكاظمية", "مدينة الصدر", "الدورة", "السيدية", "العامرية", "الغزالية", "الشعلة", "الحرية", "الحارثية", "اليرموك", "الجادرية", "زيونة", "بغداد الجديدة", "الزعفرانية", "أبو غريب", "الشعب", "البياع", "حي الجامعة", "حي الجهاد", "المشتل", "الكريعات", "الصالحية", "المحمودية", "اليوسفية", "اللطيفية"] },
  { id: "basra", name: "البصرة", areas: ["العشار", "الزبير", "المعقل", "الجزائر", "أبي الخصيب", "الأصمعي", "الجمهورية", "التنومة", "شط العرب", "الفاو", "القرنة"] },
  { id: "nineveh", name: "نينوى", areas: ["الموصل الجديدة", "الزهراء", "الحدباء", "الدواسة", "النبي يونس", "تلعفر", "الحمدانية", "تلكيف", "سنجار", "بعشيقة"] },
  { id: "erbil", name: "أربيل", areas: ["عينكاوة", "الإسكان", "شارع 60", "القلعة", "الإيطالية", "دريم سيتي", "كويسنجق", "شقلاوة", "سوران", "خبات"] },
  { id: "sulaymaniyah", name: "السليمانية", areas: ["سالم", "بكرا جو", "رابرين", "جوبازا", "كاني سبي", "رانية", "دوكان", "جمجمال", "كلار"] },
  { id: "duhok", name: "دهوك", areas: ["مالطا", "ماسيكي", "زاخو", "سميل", "العمادية", "عقرة", "دهوك الجديدة"] },
  { id: "kirkuk", name: "كركوك", areas: ["رحيم آوا", "الشورجة", "تسعين", "الواسطي", "العروبة", "الحويجة", "دبس", "داقوق"] },
  { id: "najaf", name: "النجف", areas: ["حي الأمير", "المهندسين", "الكوفة", "حي العدالة", "المشراق", "الحنانة", "العباسية", "المناذرة"] },
  { id: "karbala", name: "كربلاء", areas: ["حي الحسين", "الحر", "المعلمين", "حي الموظفين", "الهندية", "عين التمر", "الحسينية"] },
  { id: "babylon", name: "بابل", areas: ["الحلة", "المحاويل", "الإسكان", "الهاشمية", "المسيب", "القاسم", "الكفل", "الإسكندرية"] },
  { id: "anbar", name: "الأنبار", areas: ["الرمادي", "الفلوجة", "الحبانية", "القائم", "حديثة", "هيت", "عنه", "الكرمة"] },
  { id: "diyala", name: "ديالى", areas: ["بعقوبة", "الخالص", "المقدادية", "خانقين", "بلدروز", "مندلي", "جلولاء", "كفري"] },
  { id: "wasit", name: "واسط", areas: ["الكوت", "الحي", "النعمانية", "الصويرة", "العزيزية", "بدرة", "الزبيدية"] },
  { id: "saladin", name: "صلاح الدين", areas: ["تكريت", "سامراء", "بلد", "الدور", "الشرقاط", "بيجي", "طوزخورماتو", "الدجيل"] },
  { id: "dhiqar", name: "ذي قار", areas: ["الناصرية", "الشطرة", "الرفاعي", "سوق الشيوخ", "الجبايش", "الإصلاح", "الغراف"] },
  { id: "maysan", name: "ميسان", areas: ["العمارة", "المجر الكبير", "الكحلاء", "علي الغربي", "الميمونة", "قلعة صالح", "المشرح"] },
  { id: "muthanna", name: "المثنى", areas: ["السماوة", "الرميثة", "الخضر", "السلمان", "الوركاء"] },
  { id: "qadisiyyah", name: "القادسية", areas: ["الديوانية", "الشامية", "عفك", "الحمزة", "الشافعية", "السنية"] },
  { id: "halabja", name: "حلبجة", areas: ["حلبجة", "خورمال", "بيارة", "سيروان", "طويقة"] },
];

export const TRADES: Trade[] = [
  { id: "masonry", name: "بناء وبلوك", group: "بناء وتشطيب", hint: "طابوق، بلوك، لياسة وهدم", unit: "متر", base: 15000, density: 3, who: "m", icon: BrickWall, skills: ["طابوق", "بلوك", "لياسة", "هدم"] },
  { id: "general-worker", name: "العامل العام", group: "بناء وتشطيب", hint: "عمالة عامة للبناء والتحميل والتنظيف والترتيب: يومية، ساعات، أو قطعية", unit: "يوم", base: 25000, density: 4, who: "m", icon: HardHat, skills: ["يومية", "ساعات", "قطعية", "تحميل وتفريغ"] },
  { id: "gypsum", name: "جبس بورد", group: "بناء وتشطيب", hint: "أسقف ثانوية وقواطع", unit: "متر", base: 12000, density: 4, who: "m", icon: Layers, skills: ["أسقف", "قواطع", "ديكور جبس", "إضاءة مخفية"] },
  { id: "tiles", name: "سيراميك وبلاط", group: "بناء وتشطيب", hint: "أرضيات وجدران وحمامات", unit: "متر", base: 10000, density: 4, who: "m", icon: Grid3x3, skills: ["أرضيات", "جدران", "حمامات", "درج"] },
  { id: "marble", name: "رخام وحجر", group: "بناء وتشطيب", hint: "تركيب وقطع وتلميع", unit: "متر", base: 25000, density: 2, who: "m", icon: Gem, skills: ["تركيب", "درج رخام", "تلميع", "مغاسل"] },
  { id: "paint", name: "دهان وصبغ", group: "بناء وتشطيب", hint: "داخلي وخارجي وصبغ أبواب", unit: "متر", base: 6000, density: 4, who: "m", icon: PaintRoller, skills: ["داخلي", "خارجي", "معجون", "أبواب"] },
  { id: "decor", name: "ديكور", group: "بناء وتشطيب", hint: "تشطيب وتفاصيل داخلية", unit: "زيارة", base: 25000, density: 2, who: "mix", icon: Palette, skills: ["مخطط", "ألوان", "إضاءة", "تشطيب"] },
  { id: "roof", name: "عزل أسطح", group: "بناء وتشطيب", hint: "عزل ماء وحرارة", unit: "متر", base: 8000, density: 2, who: "m", icon: Home, skills: ["عزل ماء", "عزل حرارة", "مزاريب", "صيانة"] },
  { id: "blacksmith", name: "حدادة", group: "حديد ولحام", hint: "أبواب، حماية، سلالم ومظلات", unit: "زيارة", base: 25000, density: 4, who: "m", icon: Anvil, skills: ["أبواب", "حماية", "سلالم", "مظلات"] },
  { id: "doors", name: "أبواب وشبابيك", group: "حديد ولحام", hint: "حديد وأمان ومفصلات", unit: "قطعة", base: 75000, density: 3, who: "m", icon: DoorClosed, skills: ["أبواب أمان", "شبابيك", "مفصلات", "أقفال"] },
  { id: "weld", name: "لحام", group: "حديد ولحام", hint: "لحام موقع وخزانات", unit: "زيارة", base: 20000, density: 3, who: "m", icon: Flame, skills: ["لحام كهرباء", "أركون", "خزانات", "إصلاح"] },
  { id: "aluminum", name: "ألمنيوم وزجاج", group: "حديد ولحام", hint: "شبابيك، واجهات ومطابخ", unit: "متر", base: 35000, density: 4, who: "m", icon: Frame, skills: ["شبابيك", "واجهات", "مطابخ", "مرايا"] },
  { id: "rail", name: "درابزين", group: "حديد ولحام", hint: "درج، بلكون وحدائق", unit: "متر", base: 18000, density: 2, who: "m", icon: Fence, skills: ["درج", "بلكون", "ستانلس", "حماية"] },
  { id: "electric", name: "كهرباء منازل", group: "كهرباء وماء", hint: "تأسيس، أعطال ولوحات", unit: "زيارة", base: 20000, density: 4, who: "m", icon: Zap, skills: ["أعطال", "تأسيس", "لوحات", "إنارة"] },
  { id: "plumb", name: "سباكة", group: "كهرباء وماء", hint: "تسريب، مجاري وتأسيس", unit: "زيارة", base: 20000, density: 4, who: "m", icon: Droplets, skills: ["تسريب", "مجاري", "تأسيس", "حنفيات"] },
  { id: "ac", name: "تكييف وتبريد", group: "كهرباء وماء", hint: "تركيب، تعبئة وصيانة", unit: "زيارة", base: 25000, density: 4, who: "m", icon: Snowflake, skills: ["سبلت", "تعبئة غاز", "غسل", "مركزي"] },
  { id: "pumps", name: "سخانات ومضخات", group: "كهرباء وماء", hint: "ماء، ضغط وسخانات", unit: "زيارة", base: 15000, density: 2, who: "m", icon: Gauge, skills: ["مضخة ماء", "سخان", "ضغط", "خزان"] },
  { id: "generator", name: "مولدات", group: "كهرباء وماء", hint: "صيانة وتشغيل مولدات", unit: "زيارة", base: 30000, density: 4, who: "m", icon: Cog, skills: ["صيانة", "زيت وفلاتر", "لوحة تحويل", "أعطال"] },
  { id: "solar", name: "طاقة شمسية", group: "كهرباء وماء", hint: "منظومات وألواح وبطاريات", unit: "زيارة", base: 50000, density: 4, who: "m", icon: Sun, skills: ["ألواح", "انفيرتر", "بطاريات", "صيانة"] },
  { id: "cctv", name: "كاميرات مراقبة", group: "كهرباء وماء", hint: "تركيب وربط بالجوال", unit: "نقطة", base: 40000, density: 3, who: "m", icon: Cctv, skills: ["تركيب", "تسجيل", "جوال", "صيانة"] },
  { id: "mechanic", name: "ميكانيك سيارات", group: "سيارات ومكائن", hint: "فحص، زيت وعطل المحرك", unit: "زيارة", base: 25000, density: 4, who: "m", icon: Car, skills: ["فحص", "زيت", "فرامل", "محرك"] },
  { id: "autoelec", name: "كهرباء سيارات", group: "سيارات ومكائن", hint: "سلف، دينمو وكمبيوتر", unit: "زيارة", base: 20000, density: 3, who: "m", icon: Bolt, skills: ["سلف", "دينمو", "كمبيوتر", "بطارية"] },
  { id: "diag", name: "كشف الأعطال", group: "سيارات ومكائن", hint: "جهاز الكشف: كمبيوتر السيارة، حساسات وكهرباء", unit: "زيارة", base: 25000, density: 4, who: "m", icon: Cpu, skills: ["كمبيوتر السيارة", "حساسات", "كهرباء", "برمجة"] },
  { id: "autobody", name: "سمكرة وصبغ", group: "سيارات ومكائن", hint: "سمكرة، صبغ وتلميع", unit: "قطعة", base: 50000, density: 2, who: "m", icon: SprayCan, skills: ["سمكرة", "صبغ", "تلميع", "بودي"] },
  { id: "bike", name: "دراجات", group: "سيارات ومكائن", hint: "ستوتة ودراجات نارية", unit: "زيارة", base: 10000, density: 2, who: "m", icon: Bike, skills: ["ستوتة", "زيت", "فرامل", "إطار"] },
  { id: "puncture", name: "بنجرجي", group: "سيارات ومكائن", hint: "بنشر، ترقيع وتبديل إطار عند البيت أو على الطريق", unit: "إطار", base: 10000, density: 4, who: "m", icon: Disc, skills: ["بنشر", "ترقيع", "تبديل إطار", "ميزان"] },
  { id: "farm", name: "مكائن زراعية", group: "سيارات ومكائن", hint: "ساحبات ومضخات ري", unit: "زيارة", base: 40000, density: 2, who: "m", icon: Tractor, skills: ["ساحبة", "مضخة ري", "زيت", "أعطال"] },
  { id: "excavator", name: "سائق حفارة", group: "معدات ثقيلة", hint: "بوكلاين للحفر والهدم والخنادق", unit: "ساعة", base: 75000, density: 2, who: "m", icon: Construction, skills: ["بوكلاين", "حفر", "هدم", "خنادق"] },
  { id: "loader", name: "سائق شفل", group: "معدات ثقيلة", hint: "تحميل تراب وحصى ورفع مواد", unit: "ساعة", base: 60000, density: 2, who: "m", icon: Shovel, skills: ["تحميل", "ترابة", "حصى", "رفع"] },
  { id: "bulldozer", name: "سائق بلدوزر", group: "معدات ثقيلة", hint: "دفع تراب وتسوية وفتح طرق", unit: "ساعة", base: 80000, density: 2, who: "m", icon: HardHat, skills: ["دفع تراب", "تسوية", "فتح طريق", "ردم"] },
  { id: "crane", name: "سائق كرين", group: "معدات ثقيلة", hint: "رفع حديد وكونكريت ومعدات", unit: "ساعة", base: 100000, density: 2, who: "m", icon: Container, skills: ["رفع حديد", "كونكريت", "طابق", "موقع"] },
  { id: "grader", name: "سائق كريدر", group: "معدات ثقيلة", hint: "تسوية شوارع وترابية", unit: "ساعة", base: 70000, density: 2, who: "m", icon: Construction, skills: ["تسوية", "شارع", "ترابية", "ميل"] },
  { id: "dumptruck", name: "سائق قلاب", group: "معدات ثقيلة", hint: "نقل تراب وحصى ورمل", unit: "نقلة", base: 40000, density: 3, who: "m", icon: Truck, skills: ["تراب", "حصى", "رمل", "أنقاض"] },
  { id: "roller", name: "سائق حادلة", group: "معدات ثقيلة", hint: "حدل شوارع وطبقة تحتية", unit: "ساعة", base: 50000, density: 2, who: "m", icon: Gauge, skills: ["حدل", "أسفلت", "طبقة", "تسوية"] },
  { id: "forklift", name: "سائق رافعة شوكية", group: "معدات ثقيلة", hint: "مخازن ومعامل وتحميل بضاعة", unit: "ساعة", base: 25000, density: 2, who: "m", icon: Forklift, skills: ["مخزن", "معمل", "بالتات", "تحميل"] },
  { id: "mixer", name: "سائق باكر", group: "معدات ثقيلة", hint: "خلاطة كونكريت للموقع", unit: "نقلة", base: 45000, density: 2, who: "m", icon: Container, skills: ["كونكريت", "صب", "موقع", "كمية"] },
  { id: "pump", name: "سائق بوم", group: "معدات ثقيلة", hint: "مضخة كونكريت للطوابق", unit: "ساعة", base: 120000, density: 2, who: "m", icon: Construction, skills: ["صب", "طابق", "مضخة", "ذراع"] },
  { id: "truck-flat", name: "سائق شاحنة مسطحة", group: "سائقو شاحنات", hint: "نقل بضاعة عامة داخل المدينة وبين المحافظات", unit: "نقلة", base: 80000, density: 3, who: "m", icon: Truck, skills: ["بضاعة", "داخل المدينة", "بين المحافظات", "تحميل"] },
  { id: "truck-trailer", name: "سائق تريلة", group: "سائقو شاحنات", hint: "نقل أحمال كبيرة ومسافات طويلة", unit: "نقلة", base: 150000, density: 2, who: "m", icon: Container, skills: ["حمل ثقيل", "مسافة طويلة", "مقطورة", "موقع"] },
  { id: "truck-fridge", name: "سائق براد", group: "سائقو شاحنات", hint: "نقل مواد مبردة وغذائية", unit: "نقلة", base: 120000, density: 2, who: "m", icon: Snowflake, skills: ["تبريد", "أغذية", "أدوية", "مسافة"] },
  { id: "truck-water", name: "سائق تنكر ماء", group: "سائقو شاحنات", hint: "توصيل ماء للبيوت والمشاريع", unit: "نقلة", base: 35000, density: 3, who: "m", icon: Droplets, skills: ["ماء شرب", "ماء خام", "خزان", "مشروع"] },
  { id: "truck-fuel", name: "سائق صهريج وقود", group: "سائقو شاحنات", hint: "نقل وقود للمولدات والمحطات", unit: "نقلة", base: 100000, density: 2, who: "m", icon: Flame, skills: ["كاز", "بنزين", "مولدة", "محطة"] },
  { id: "truck-container", name: "سائق حاوية", group: "سائقو شاحنات", hint: "نقل حاويات من الموانئ والمخازن", unit: "نقلة", base: 130000, density: 2, who: "m", icon: Container, skills: ["حاوية", "ميناء", "مخزن", "تحميل"] },
  { id: "truck-cars", name: "سائق نقل سيارات", group: "سائقو شاحنات", hint: "نقل سيارات على سطحة أو ناقلة", unit: "نقلة", base: 100000, density: 2, who: "m", icon: Car, skills: ["سطحة", "سيارة", "بين المحافظات", "معرض"] },
  { id: "truck-pickup", name: "سائق بيكب", group: "سائقو شاحنات", hint: "نقل خفيف وسريع داخل القضاء", unit: "نقلة", base: 25000, density: 3, who: "m", icon: Package, skills: ["حمل خفيف", "مستعجل", "داخل القضاء", "أدوات"] },
  { id: "kia-cargo", name: "كيا حمل", group: "سائقو شاحنات", hint: "نقل بضائع وأثاث وأغراض بكيا حمل حسب المسافة والكروة", unit: "مشوار", base: 12000, density: 4, who: "m", icon: Truck, skills: ["كيا حمل", "نقل بضاعة", "داخل المدينة", "بين المحافظات"] },
  { id: "bus-coach", name: "سائق حافلة", group: "سائقو حافلات وسيارات", hint: "حافلة كبيرة بين المحافظات والرحلات", unit: "رحلة", base: 150000, density: 2, who: "m", icon: Bus, skills: ["بين المحافظات", "رحلة", "مجموعة", "سياحة"] },
  { id: "bus-coaster", name: "سائق كوستر", group: "سائقو حافلات وسيارات", hint: "نقل جماعي داخل المدينة والمناسبات", unit: "رحلة", base: 40000, density: 3, who: "m", icon: BusFront, skills: ["كوستر", "موظفين", "مناسبة", "داخل المدينة"] },
  { id: "bus-school", name: "سائق نقل مدارس", group: "سائقو حافلات وسيارات", hint: "توصيل طلاب ذهاباً وإياباً حسب المسافة والكروة", unit: "مشوار", base: 25000, density: 2, who: "m", icon: GraduationCap, skills: ["طلاب", "صباحاً", "إياب", "خط ثابت"] },
  { id: "car-taxi", name: "سائق تكسي", group: "سائقو حافلات وسيارات", hint: "مشاوير داخل المدينة", unit: "مشوار", base: 5000, density: 4, who: "m", icon: CarTaxiFront, skills: ["داخل المدينة", "مستعجل", "مطار", "خط"] },
  { id: "car-kia", name: "سائق كيا", group: "سائقو حافلات وسيارات", hint: "توصيل ركاب بكيا داخل القضاء", unit: "مشوار", base: 7000, density: 4, who: "m", icon: Car, skills: ["كيا", "خط", "مستعجل", "داخل القضاء"] },
  { id: "car-private", name: "سائق سيارة خاصة", group: "سائقو حافلات وسيارات", hint: "سائق مع سيارة خاصة حسب المسافة والكروة", unit: "مشوار", base: 10000, density: 3, who: "m", icon: Car, skills: ["داخل المدينة", "مشوار خاص", "شركات", "مرافق"] },
  { id: "car-wedding", name: "سائق مناسبات", group: "سائقو حافلات وسيارات", hint: "توصيل عرس وخطوبة وضيوف", unit: "مناسبة", base: 50000, density: 2, who: "m", icon: Users, skills: ["عرس", "خطوبة", "ضيوف", "موكب"] },
  { id: "car-airport", name: "سائق توصيل مطار", group: "سائقو حافلات وسيارات", hint: "توصيل من المطار وإليه", unit: "مشوار", base: 25000, density: 2, who: "m", icon: CarTaxiFront, skills: ["مطار", "استقبال", "توديع", "حقائب"] },
  { id: "carpentry", name: "نجارة", group: "البيت والخدمات", hint: "أبواب، مطابخ وأثاث", unit: "زيارة", base: 20000, density: 4, who: "m", icon: Hammer, skills: ["أبواب خشب", "مطابخ", "أثاث", "تصليح"] },
  { id: "upholstery", name: "تنجيد", group: "البيت والخدمات", hint: "كنب، كراسي ومراتب", unit: "قطعة", base: 25000, density: 2, who: "m", icon: Sofa, skills: ["كنب", "كراسي", "إسفنج", "قماش"] },
  { id: "curtains", name: "ستائر", group: "البيت والخدمات", hint: "خياطة وتركيب ستائر", unit: "متر", base: 15000, density: 2, who: "f", icon: Blinds, skills: ["قياس", "خياطة", "تركيب", "غسيل"] },
  { id: "cleaning", name: "تنظيف منازل", group: "البيت والخدمات", hint: "بيوت، شقق بعد الصبغ", unit: "زيارة", base: 30000, density: 4, who: "f", icon: Sparkles, skills: ["بيوت", "بعد الصبغ", "كنب", "مطبخ"] },
  { id: "moving", name: "نقل عفش", group: "البيت والخدمات", hint: "نقل داخل المدينة وبين المحافظات", unit: "نقلة", base: 75000, density: 4, who: "m", icon: Truck, skills: ["تغليف", "فك وتركيب", "داخل المدينة", "بين المحافظات"] },
  { id: "garden", name: "حدائق", group: "البيت والخدمات", hint: "قص، زرع وري", unit: "زيارة", base: 20000, density: 2, who: "m", icon: Flower2, skills: ["قص ثيل", "زرع", "ري", "تقليم"] },
  { id: "pests", name: "مكافحة حشرات", group: "البيت والخدمات", hint: "رش مضمون للمتابعة", unit: "زيارة", base: 25000, density: 2, who: "m", icon: Bug, skills: ["صرصر", "بق", "قوارض", "متابعة"] },
  { id: "appliances", name: "أجهزة منزلية", group: "البيت والخدمات", hint: "غسالات، ثلاجات وطباخات", unit: "زيارة", base: 20000, density: 3, who: "m", icon: WashingMachine, skills: ["غسالة", "ثلاجة", "طباخ", "مجفف"] },
  { id: "delivery", name: "توصيل طلبات", group: "البيت والخدمات", hint: "توصيل داخل القضاء", unit: "طلب", base: 5000, density: 3, who: "m", icon: Package, skills: ["داخل المنطقة", "مستعجل", "متاجر", "أوراق"] },
  { id: "amanah", name: "توصيل أمانة", group: "البيت والخدمات", hint: "تسليم يد بيد. لا تُفتح ولا تُترك عند الباب", unit: "أمانة", base: 10000, density: 3, who: "m", icon: ShieldCheck, skills: ["مستندات", "مختومة", "جهاز", "يد بيد"] },
  { id: "locks", name: "مفاتيح وأقفال", group: "البيت والخدمات", hint: "فتح باب وبدل قفل", unit: "زيارة", base: 15000, density: 2, who: "m", icon: KeyRound, skills: ["فتح باب", "بدل قفل", "نسخ مفتاح", "خزانة"] },
  { id: "guard", name: "حراسة", group: "البيت والخدمات", hint: "حراسة محل أو بيت", unit: "يوم", base: 25000, density: 2, who: "m", icon: Shield, skills: ["ليل", "محل", "مناسبة", "بيت"] },
  { id: "tailor", name: "خياطة", group: "أناقة وطعام", hint: "تعديل وخياطة حسب القياس", unit: "قطعة", base: 15000, density: 3, who: "mix", icon: Scissors, skills: ["نسائي", "رجالي", "تعديل", "قياس"] },
  { id: "barber", name: "حلاقة", group: "أناقة وطعام", hint: "حلاقة رجالية بالبيت أو المحل", unit: "زيارة", base: 8000, density: 3, who: "m", icon: UserRound, skills: ["حلاقة", "ذقن", "أطفال", "منزل"] },
  { id: "beauty", name: "تجميل", group: "أناقة وطعام", hint: "مكياج، شعر ومناسبات", unit: "جلسة", base: 20000, density: 3, who: "f", icon: Brush, skills: ["مكياج", "شعر", "عروس", "حواجب"] },
  { id: "cooking", name: "طبخ منزلي", group: "أناقة وطعام", hint: "وجبات بيت وعزائم", unit: "وجبة", base: 40000, density: 3, who: "f", icon: ChefHat, skills: ["عزائم", "يومي", "دولمة", "مندي"] },
  { id: "sweets", name: "حلويات", group: "أناقة وطعام", hint: "كليجة، كيك ومناسبات", unit: "طلب", base: 30000, density: 2, who: "f", icon: Cake, skills: ["كليجة", "كيك", "بقلاوة", "مناسبات"] },
  { id: "photo", name: "تصوير", group: "أناقة وطعام", hint: "أعراس، تخرج ومحلات", unit: "مناسبة", base: 75000, density: 2, who: "mix", icon: Camera, skills: ["عرس", "تخرج", "منتجات", "ريلز"] },
  { id: "dj", name: "حفلات", group: "أناقة وطعام", hint: "صوت وإضاءة مناسبات", unit: "حفلة", base: 100000, density: 2, who: "m", icon: Music, skills: ["صوت", "إضاءة", "DJ", "خطوبة"] },
  { id: "tutor", name: "دروس خصوصية", group: "رعاية وتعليم", hint: "منهجي للابتدائي والإعدادي", unit: "ساعة", base: 15000, density: 4, who: "mix", icon: GraduationCap, skills: ["رياضيات", "عربي", "إنجليزي", "فيزياء"] },
  { id: "care", name: "رعاية منزلية", group: "رعاية وتعليم", hint: "مرافقة كبار السن بالبيت", unit: "زيارة", base: 25000, density: 2, who: "f", icon: HeartPulse, skills: ["كبار سن", "مرافقة", "دواء", "قياس ضغط"] },
  { id: "childcare", name: "رعاية أطفال", group: "رعاية وتعليم", hint: "جليسة بالساعة أو اليوم", unit: "ساعة", base: 8000, density: 2, who: "f", icon: Baby, skills: ["رضيع", "واجبات", "ليل", "أكثر من طفل"] },
  { id: "phones", name: "صيانة جوالات", group: "تقنية", hint: "شاشة، بطارية وسوفتوير", unit: "جهاز", base: 10000, density: 4, who: "m", icon: Smartphone, skills: ["شاشة", "بطارية", "سوفتوير", "ماء"] },
  { id: "satellite", name: "ستلايت وشاشات", hint: "ستلايت، تلفزيون ورسيفر", group: "تقنية", unit: "زيارة", base: 15000, density: 3, who: "m", icon: SatelliteDish, skills: ["ستلايت", "تلفزيون", "رسيفر", "تعليق"] },
  { id: "print", name: "طباعة وتصميم", group: "تقنية", hint: "كروت، فلكس وختم", unit: "طلب", base: 5000, density: 2, who: "mix", icon: Printer, skills: ["كروت", "فلكس", "ختم", "دعوات"] },
  { id: "photoshop", name: "فوتوشوب وصور", group: "تقنية", hint: "تصميم فوتوشوب وصور احترافية", unit: "طلب", base: 25000, density: 3, who: "mix", icon: Palette, skills: ["فوتوشوب", "صور احترافية", "تعديل صور", "بوسترات"] },
  { id: "butcher", name: "لحوم وقصاب", group: "أكل وتموين", hint: "غنم، بقر، مكعبات ومفروم طازج", unit: "كيلو", base: 15000, density: 4, who: "m", icon: Beef, skills: ["غنم", "بقر", "مكعبات", "مفروم"] },
  { id: "grill", name: "مشاوي", group: "أكل وتموين", hint: "تكة، كباب، دجاج وسمك جاهز", unit: "وجبة", base: 20000, density: 3, who: "m", icon: Flame, skills: ["تكة", "كباب", "دجاج", "سمك"] },
  { id: "bakery", name: "أفران الخبز", group: "أكل وتموين", hint: "صمون، تنور، رقاق وخبز حجر", unit: "طلب", base: 5000, density: 4, who: "m", icon: Wheat, skills: ["صمون", "تنور", "رقاق", "خبز حجر"] },
  { id: "pastry", name: "معجنات", group: "أكل وتموين", hint: "فطائر، بيتزا، سمبوسة وكليجة", unit: "طلب", base: 10000, density: 3, who: "mix", icon: Croissant, skills: ["فطائر", "بيتزا", "سمبوسة", "كليجة"] },
  { id: "grocery", name: "بقالة", group: "أكل وتموين", hint: "مواد غذائية، ألبان ومعلبات للبيت", unit: "طلب", base: 8000, density: 4, who: "mix", icon: ShoppingBasket, skills: ["مواد غذائية", "ألبان", "معلبات", "توصيل"] },
  { id: "fruit", name: "فواكه وخضار", group: "أكل وتموين", hint: "فواكه، خضار، تمر وجملة", unit: "كيلو", base: 5000, density: 4, who: "mix", icon: Apple, skills: ["فواكه", "خضار", "تمر", "جملة"] },
  { id: "arwa", name: "ماء أرو", group: "أكل وتموين", hint: "قوارير ماء أرو حسب العدد والحجم", unit: "قارورة", base: 1000, density: 4, who: "mix", icon: GlassWater, skills: ["نصف لتر", "لتر ونصف", "كارتون", "توصيل"] },
  { id: "gas", name: "توصيل غاز", group: "توصيل ومواد", hint: "أسطوانة غاز للبيت والمحل", unit: "أسطوانة", base: 8000, density: 4, who: "m", icon: Fuel, skills: ["أسطوانة صغيرة", "أسطوانة كبيرة", "تبديل فارغ", "توصيل"] },
  { id: "kerosene", name: "توصيل نفط أبيض", group: "توصيل ومواد", hint: "نفط أبيض للمدفأة والمولدة", unit: "تنكة", base: 10000, density: 3, who: "m", icon: Cylinder, skills: ["تنكة", "برميل", "مدفأة", "مولدة"] },
  { id: "heavy-mats", name: "توصيل مواد البناء الثقيلة", group: "مواد بناء ثقيلة", hint: "رمل وحصى وإسمنت يوصلها الكابتن للموقع", unit: "نقلة", base: 35000, density: 3, who: "m", icon: Truck, skills: ["رمل", "حصى", "إسمنت", "موقع"] },
  { id: "sand-cart", name: "عربة رمل", group: "مواد بناء ثقيلة", hint: "عربة رمل حسب العدد", unit: "عربة", base: 25000, density: 3, who: "m", icon: Mountain, skills: ["عربة", "رمل ناعم", "رمل خشن", "موقع"] },
  { id: "gravel-cart", name: "عربة حصى", group: "مواد بناء ثقيلة", hint: "عربة حصى حسب العدد", unit: "عربة", base: 25000, density: 3, who: "m", icon: Shovel, skills: ["عربة", "حصى ناعم", "حصى خشن", "موقع"] },
  { id: "cement-bag", name: "كيس إسمنت", group: "مواد بناء ثقيلة", hint: "أكياس إسمنت حسب العدد", unit: "كيس", base: 8000, density: 3, who: "m", icon: BrickWall, skills: ["كيس", "مقاوم", "عادي", "موقع"] },
];

const HARDSHIP: Record<string, number> = {
  "معدات ثقيلة": 5,
  "سائقو شاحنات": 5,
  "بناء وتشطيب": 4,
  "حديد ولحام": 4,
  "سيارات ومكائن": 4,
  "سائقو حافلات وسيارات": 3,
  "كهرباء وماء": 3,
  "البيت والخدمات": 3,
  "أناقة وطعام": 2,
  "أكل وتموين": 2,
  "توصيل ومواد": 3,
  "مواد بناء ثقيلة": 4,
  "رعاية وتعليم": 2,
  "تقنية": 2,
};

const VEHICLE_GROUPS = new Set(["معدات ثقيلة", "سائقو شاحنات", "سائقو حافلات وسيارات"]);

export function needsVehicle(tradeId: string) {
  return VEHICLE_GROUPS.has(TRADES.find((item) => item.id === tradeId)?.group ?? "");
}

export function tradeHardship(tradeId: string) {
  const group = TRADES.find((item) => item.id === tradeId)?.group;
  return HARDSHIP[group ?? ""] ?? 3;
}

export const POPULAR_IDS = [
  "general-worker",
  "blacksmith",
  "plumb",
  "electric",
  "ac",
  "generator",
  "solar",
  "paint",
  "carpentry",
  "moving",
  "mechanic",
  "excavator",
  "cleaning",
  "aluminum",
] as const;

const CENTER: Record<string, [number, number]> = {
  baghdad: [33.3152, 44.3661],
  basra: [30.5085, 47.7804],
  nineveh: [36.335, 43.1189],
  erbil: [36.1911, 44.0092],
  sulaymaniyah: [35.557, 45.4356],
  duhok: [36.8671, 42.9885],
  kirkuk: [35.4681, 44.3922],
  najaf: [32.0, 44.3333],
  karbala: [32.616, 44.0249],
  babylon: [32.4833, 44.4333],
  anbar: [33.4206, 43.3078],
  diyala: [33.7486, 44.6436],
  wasit: [32.5128, 45.8182],
  saladin: [34.5983, 43.678],
  dhiqar: [31.0439, 46.2573],
  maysan: [31.835, 47.1448],
  muthanna: [31.3167, 45.2833],
  qadisiyyah: [31.9892, 44.9247],
  halabja: [35.1778, 45.9861],
};

export function cityPoint(id: string) {
  const pair = CENTER[id] ?? CENTER.baghdad!;
  return { lat: pair[0], lng: pair[1] };
}

const AREA_POINTS: Record<string, [number, number]> = {
  "المحمودية": [33.0636, 44.3556],
  "اليوسفية": [33.078, 44.248],
  "اللطيفية": [32.968, 44.355],
  "أبو غريب": [33.305, 44.185],
  "الدورة": [33.246, 44.394],
  "الزعفرانية": [33.247, 44.468],
};

export function areaPoint(cityId: string, area: string) {
  const fixed = AREA_POINTS[area];
  if (fixed) return { lat: fixed[0], lng: fixed[1] };
  const city = cityById(cityId);
  const index = city?.areas.indexOf(area) ?? 0;
  return pin(cityId, Math.max(0, index), 11);
}

function pin(cityId: string, areaIndex: number, seed: number) {
  const { lat, lng } = cityPoint(cityId);
  const km = 1.4 + (seed % 8) * 0.7;
  const angle = ((areaIndex * 53 + seed) % 360) * (Math.PI / 180);
  const dLat = (km / 111) * Math.cos(angle);
  const dLng = (km / (111 * Math.cos((lat * Math.PI) / 180))) * Math.sin(angle);
  return {
    lat: Math.round((lat + dLat) * 1e5) / 1e5,
    lng: Math.round((lng + dLng) * 1e5) / 1e5,
  };
}

export const MAKERS: Maker[] = [];

const tradeMap = new Map(TRADES.map((trade) => [trade.id, trade]));
const cityMap = new Map(CITIES.map((city) => [city.id, city]));
const makerMap = new Map(MAKERS.map((maker) => [maker.id, maker]));
const makersByTrade = new Map<string, Maker[]>();
const makersByCity = new Map<string, Maker[]>();
for (const maker of MAKERS) {
  const byTrade = makersByTrade.get(maker.tradeId);
  if (byTrade) byTrade.push(maker);
  else makersByTrade.set(maker.tradeId, [maker]);
  const byCity = makersByCity.get(maker.cityId);
  if (byCity) byCity.push(maker);
  else makersByCity.set(maker.cityId, [maker]);
}
const tradeGroupsCache = (() => {
  const names: string[] = [];
  for (const trade of TRADES) if (!names.includes(trade.group)) names.push(trade.group);
  return names.map((name) => ({ name, trades: TRADES.filter((trade) => trade.group === name) }));
})();
const tradeSearch = TRADES.map((trade) => ({
  trade,
  blob: norm(`${trade.name} ${trade.group} ${trade.hint} ${trade.skills.join(" ")}`),
}));
const makerSearch = MAKERS.map((maker) => {
  const trade = tradeMap.get(maker.tradeId);
  const city = cityMap.get(maker.cityId);
  return {
    maker,
    blob: norm([maker.name, maker.area, maker.bio, maker.skills.join(" "), trade?.name, trade?.group, trade?.hint, city?.name].filter(Boolean).join(" ")),
  };
});

export function tradeById(id: string) {
  return tradeMap.get(id);
}

export function tradeOf(value: string) {
  if (!value) return undefined;
  return tradeMap.get(value) ?? TRADES.find((trade) => trade.name === value);
}

export function tradeFromDossier(address: string) {
  const text = address.replace(/\s+/g, " ").trim();
  if (!text) return "";
  const head = text.split("·")[0]?.trim() ?? "";
  const direct = tradeOf(head)?.id;
  if (direct) return direct;
  return TRADES.find((trade) => trade.name && text.includes(trade.name))?.id ?? "";
}

export function sameTrade(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  const left = tradeOf(a);
  const right = tradeOf(b);
  return Boolean(left && right && left.id === right.id);
}

export function cityById(id: string) {
  return cityMap.get(id);
}

export function popularTrades() {
  return POPULAR_IDS.map((id) => tradeMap.get(id)).filter((trade): trade is Trade => Boolean(trade));
}

export function tradeGroups() {
  return tradeGroupsCache;
}

function realMakers(list: Maker[]) {
  return list.filter((maker) => !maker.demo);
}

export function makerCount(tradeId: string) {
  return realMakers(makersByTrade.get(tradeId) ?? []).length;
}

export function makersOf(tradeId: string) {
  return realMakers(makersByTrade.get(tradeId) ?? []);
}

export function makerById(id: string) {
  return makerMap.get(id);
}

export function inCity(cityId: string) {
  return realMakers(makersByCity.get(cityId) ?? []).sort(
    (a, b) => Number(b.available) - Number(a.available) || b.rating - a.rating,
  );
}

export function searchTrades(q: string) {
  const n = norm(q);
  if (n.length < 2) return [];
  return tradeSearch.filter((row) => row.blob.includes(n)).map((row) => row.trade);
}

export function searchMakers(q: string) {
  const n = norm(q);
  if (n.length < 2) return [];
  return realMakers(makerSearch.filter((row) => row.blob.includes(n)).map((row) => row.maker));
}
